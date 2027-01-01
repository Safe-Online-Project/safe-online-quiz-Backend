const { pool } = require('../db');
const { calculateScore } = require('./scoring');
const { notifyQuizSubmission, notifyResultReady, notifyWithoutBlocking } = require('./notifications');

const OVERDUE_ATTEMPTS_QUERY = `
  SELECT a.id
    FROM quiz_attempts a
    JOIN quizzes q ON q.id = a.quiz_id
    LEFT JOIN exam_sessions es ON es.attempt_id = a.id
   WHERE a.status = 'in_progress'
     AND (es.id IS NULL OR es.status = 'in_progress')
     AND LEAST(
       DATE_ADD(a.started_at, INTERVAL COALESCE(es.duration_minutes, q.duration_minutes) MINUTE),
       COALESCE(q.end_at, '9999-12-31 23:59:59')
     ) <= UTC_TIMESTAMP()
   ORDER BY a.started_at
   LIMIT 100`;

function parseJson(value, fallback = {}) {
  if (typeof value !== 'string') return value ?? fallback;
  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
}

function hasEssayResponse(questions, responses) {
  return questions.some((question) =>
    question.question_type === 'essay' &&
    typeof responses[question.id] === 'string' &&
    responses[question.id].trim().length > 0
  );
}

async function expireOverdueAttempts(database = pool) {
  const [candidates] = await database.execute(OVERDUE_ATTEMPTS_QUERY);
  let expiredCount = 0;

  for (const candidate of candidates) {
    const connection = await database.getConnection();
    try {
      await connection.beginTransaction();
      const [attemptRows] = await connection.execute(
        `SELECT a.id, a.quiz_id, a.student_id, a.status, q.school_id, q.title AS quiz_title, u.name AS student_name
           FROM quiz_attempts a
           JOIN quizzes q ON q.id = a.quiz_id
           JOIN users u ON u.id = a.student_id
          WHERE a.id = ? AND a.status = 'in_progress'
          FOR UPDATE`,
        [candidate.id]
      );
      const attempt = attemptRows[0];
      if (!attempt) {
        await connection.commit();
        continue;
      }

      const [sessionRows] = await connection.execute(
        `SELECT id, status
           FROM exam_sessions
          WHERE attempt_id = ?
          FOR UPDATE`,
        [attempt.id]
      );
      const session = sessionRows[0];
      if (session && session.status !== 'in_progress') {
        await connection.commit();
        continue;
      }

      const [questionRows] = await connection.execute(
        'SELECT id, question_type, question_data, points FROM quiz_questions WHERE quiz_id = ? ORDER BY position',
        [attempt.quiz_id]
      );
      const [answerRows] = await connection.execute(
        'SELECT question_id, response FROM attempt_answers WHERE attempt_id = ?',
        [attempt.id]
      );
      const questions = questionRows.map((question) => ({
        ...question,
        question_data: parseJson(question.question_data)
      }));
      const responses = Object.fromEntries(answerRows.map((answer) => [
        answer.question_id,
        parseJson(answer.response, null)
      ]));
      const { score, maximum } = calculateScore(questions, responses);
      const manualReviewNeeded = hasEssayResponse(questions, responses);

      const [attemptUpdate] = await connection.execute(
        `UPDATE quiz_attempts
            SET status = 'expired', submitted_at = UTC_TIMESTAMP(), score = ?, max_score = ?, manual_review_needed = ?
          WHERE id = ? AND status = 'in_progress'`,
        [score, maximum, manualReviewNeeded ? 1 : 0, attempt.id]
      );
      if (!attemptUpdate.affectedRows) {
        await connection.commit();
        continue;
      }
      if (session) {
        await connection.execute(
          `UPDATE exam_sessions
              SET status = 'expired', submitted_at = UTC_TIMESTAMP(), updated_at = UTC_TIMESTAMP()
            WHERE id = ? AND status = 'in_progress'`,
          [session.id]
        );
      }
      await connection.commit();
      await notifyWithoutBlocking('expired exam submission', async () => {
        await notifyQuizSubmission(database, {
          attemptId: attempt.id,
          schoolId: attempt.school_id,
          studentName: attempt.student_name,
          quizTitle: attempt.quiz_title
        });
        if (!manualReviewNeeded) {
          await notifyResultReady(database, {
            schoolId: attempt.school_id,
            studentId: attempt.student_id,
            attemptId: attempt.id,
            quizTitle: attempt.quiz_title
          });
        }
      });
      expiredCount += 1;
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  }

  return expiredCount;
}

module.exports = { expireOverdueAttempts };
