const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const { pool } = require('../db');
const quizRoutes = require('../routes/quizzes');

test('submits attempts with JSON string answers already decoded by MySQL', async (t) => {
  const originalExecute = pool.execute;
  const originalGetConnection = pool.getConnection;
  let updatedAttempt;
  let updatedSession;
  const notificationTypes = [];
  pool.execute = async (sql, values) => {
    if (sql.includes('FROM users u') && sql.includes('platform_admins')) {
      return [[{
        id: 'student-1',
        name: 'Student',
        email: 'student@example.test',
        status: 'active',
        role: 'student',
        school_id: 'school-1',
        school_name: 'School',
        is_platform_admin: 0
      }]];
    }
    if (sql.includes('SELECT DISTINCT cst.teacher_id')) return [[{ user_id: 'teacher-1' }]];
    if (sql.includes('INSERT IGNORE INTO user_notifications')) {
      notificationTypes.push(...values.filter((_, index) => index % 7 === 3));
      return [{ affectedRows: 1 }];
    }
    throw new Error(`Unexpected pool query in quiz-submit test: ${sql}`);
  };
  const connection = {
    async beginTransaction() {},
    async commit() {},
    async rollback() {},
    release() {},
    async execute(sql, values) {
      if (sql.includes('SELECT a.id, a.quiz_id, a.student_id, a.status, a.started_at')) {
        return [[{
          id: 'attempt-1',
          quiz_id: 'quiz-1',
          student_id: 'student-1',
          status: 'in_progress',
          started_at: new Date(Date.now() - 1000),
          duration_minutes: 60,
          end_at: null,
          quiz_title: 'Quiz',
          school_id: 'school-1',
          student_name: 'Student'
        }]];
      }
      if (sql.includes('INSERT INTO exam_security_settings')) return [{ affectedRows: 1 }];
      if (sql.includes('SELECT * FROM exam_security_settings')) return [[]];
      if (sql.includes('SELECT id, question_type, prompt, question_data, points, position')) {
        return [[{
          id: 'question-1',
          question_type: 'short_answer',
          prompt: 'Answer',
          question_data: { acceptedAnswers: ['had'] },
          points: 2,
          position: 1
        }]];
      }
      if (sql.includes('SELECT question_id, response FROM attempt_answers')) {
        return [[{ question_id: 'question-1', response: 'had' }]];
      }
      if (sql.includes('UPDATE quiz_attempts')) {
        updatedAttempt = { sql, values };
        return [{ affectedRows: 1 }];
      }
      if (sql.includes('UPDATE exam_sessions')) {
        updatedSession = { sql, values };
        return [{ affectedRows: 1 }];
      }
      if (sql.includes('SELECT DISTINCT cst.teacher_id')) return [[{ user_id: 'teacher-1' }]];
      if (sql.includes('INSERT IGNORE INTO user_notifications')) {
        notificationTypes.push(...values.filter((_, index) => index % 7 === 3));
        return [{ affectedRows: 1 }];
      }
      throw new Error(`Unexpected connection query in quiz-submit test: ${sql}`);
    }
  };
  pool.getConnection = async () => connection;
  t.after(() => {
    pool.execute = originalExecute;
    pool.getConnection = originalGetConnection;
  });

  const app = express();
  app.use(express.json());
  app.use((req, res, next) => {
    req.session = { account: { id: 'student-1', schoolId: 'school-1' } };
    next();
  });
  app.use('/api/quizzes', quizRoutes);
  app.use((error, req, res, next) => {
    res.status(error.status || 500).json({ error: error.message });
  });

  const server = app.listen(0);
  t.after(() => new Promise((resolve) => server.close(resolve)));
  await new Promise((resolve) => server.once('listening', resolve));
  const response = await fetch(`http://127.0.0.1:${server.address().port}/api/quizzes/attempts/attempt-1/submit`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{}'
  });

  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    attemptId: 'attempt-1',
    status: 'submitted',
    score: 2,
    maximum: 2,
    manualReviewNeeded: false,
    percentage: 100
  });
  assert.ok(updatedAttempt);
  assert.ok(updatedSession);
  assert.deepEqual(updatedAttempt.values, ['submitted', 2, 2, 0, 'attempt-1']);
  assert.deepEqual(notificationTypes, ['submission', 'result_ready']);
});
