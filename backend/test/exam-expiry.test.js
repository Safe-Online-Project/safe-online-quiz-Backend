const test = require('node:test');
const assert = require('node:assert/strict');
const { resolveExamDurationMinutes } = require('../domain/exam-duration');
const { expireOverdueAttempts } = require('../domain/exam-expiry');

test('uses quiz duration unless an attempt or security override supplies a duration', () => {
  assert.equal(resolveExamDurationMinutes(null, null, 5), 5);
  assert.equal(resolveExamDurationMinutes(null, 48, 5), 48);
  assert.equal(resolveExamDurationMinutes(5, 48, 20), 5);
  assert.throws(() => resolveExamDurationMinutes(null, null, 0), /positive whole number/);
});

test('expires an overdue attempt once and scores its saved answers', async () => {
  const executed = [];
  const notificationTypes = [];
  let committed = false;
  let released = false;
  const database = {
    async execute(sql, values) {
      if (sql.includes('LEAST(')) return [[{ id: 'attempt-1' }]];
      if (sql.includes('SELECT DISTINCT cst.teacher_id')) return [[{ user_id: 'teacher-1' }]];
      if (sql.includes('INSERT IGNORE INTO user_notifications')) {
        notificationTypes.push(...values.filter((_, index) => index % 7 === 3));
        return [{ affectedRows: 1 }];
      }
      throw new Error(`Unexpected database query in exam-expiry test: ${sql}`);
    },
    async getConnection() {
      return {
        async beginTransaction() {},
        async commit() { committed = true; },
        async rollback() {},
        release() { released = true; },
        async execute(sql, values) {
          if (sql.includes('SELECT a.id, a.quiz_id, a.student_id, a.status')) {
            return [[{
              id: 'attempt-1',
              quiz_id: 'quiz-1',
              student_id: 'student-1',
              status: 'in_progress',
              school_id: 'school-1',
              quiz_title: 'Quiz',
              student_name: 'Student'
            }]];
          }
          if (sql.includes('SELECT id, status') && sql.includes('exam_sessions')) {
            return [[{ id: 'session-1', status: 'in_progress' }]];
          }
          if (sql.includes('SELECT id, question_type, question_data, points')) {
            return [[
              { id: 'question-1', question_type: 'true_false', question_data: { correctValue: 'true' }, points: 2 },
              { id: 'question-2', question_type: 'essay', question_data: {}, points: 3 }
            ]];
          }
          if (sql.includes('SELECT question_id, response FROM attempt_answers')) {
            return [[
              { question_id: 'question-1', response: 'true' },
              { question_id: 'question-2', response: '"Please review"' }
            ]];
          }
          if (sql.includes('UPDATE quiz_attempts')) {
            executed.push({ sql, values });
            return [{ affectedRows: 1 }];
          }
          if (sql.includes('UPDATE exam_sessions')) {
            executed.push({ sql, values });
            return [{ affectedRows: 1 }];
          }
          throw new Error(`Unexpected query in exam-expiry test: ${sql}`);
        }
      };
    }
  };

  assert.equal(await expireOverdueAttempts(database), 1);
  assert.equal(committed, true);
  assert.equal(released, true);
  assert.equal(executed.length, 2);
  assert.deepEqual(notificationTypes, ['submission']);
  assert.deepEqual(executed[0].values, [2, 5, 1, 'attempt-1']);
  assert.deepEqual(executed[1].values, ['session-1']);
  assert.match(executed[0].sql, /status = 'expired'/);
  assert.match(executed[1].sql, /status = 'expired'/);
});

test('does not process attempts that are not overdue', async () => {
  let connectionRequested = false;
  const database = {
    async execute() { return [[]]; },
    async getConnection() { connectionRequested = true; }
  };

  assert.equal(await expireOverdueAttempts(database), 0);
  assert.equal(connectionRequested, false);
});
