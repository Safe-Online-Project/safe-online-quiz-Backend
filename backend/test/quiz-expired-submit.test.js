const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const { pool } = require('../db');
const quizRoutes = require('../routes/quizzes');

test('returns the already-saved result when a timed-out attempt was expired by the server', async (t) => {
  const originalExecute = pool.execute;
  const originalGetConnection = pool.getConnection;
  pool.execute = async (sql) => {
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
    throw new Error(`Unexpected pool query in quiz-expired-submit test: ${sql}`);
  };
  const connection = {
    async beginTransaction() {},
    async commit() {},
    async rollback() {},
    release() {},
    async execute(sql) {
      if (sql.includes('SELECT a.id, a.quiz_id, a.student_id, a.status')) {
        return [[{
          id: 'attempt-1',
          quiz_id: 'quiz-1',
          status: 'expired',
          score: 2,
          max_score: 5,
          manual_review_needed: 1
        }]];
      }
      throw new Error(`Unexpected connection query in quiz-expired-submit test: ${sql}`);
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
    status: 'expired',
    score: 2,
    maximum: 5,
    manualReviewNeeded: true,
    percentage: 40
  });
});
