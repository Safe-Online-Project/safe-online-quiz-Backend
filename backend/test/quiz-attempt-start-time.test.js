const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const { pool } = require('../db');
const quizRoutes = require('../routes/quizzes');

test('stores new quiz attempt timestamps in UTC', async (t) => {
  const originalExecute = pool.execute;
  const originalGetConnection = pool.getConnection;
  let insertedAttemptSql = '';
  let insertedSessionSql = '';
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
    if (sql.includes('SELECT * FROM quizzes')) {
      return [[{
        id: 'quiz-1',
        school_id: 'school-1',
        class_id: 'class-1',
        status: 'available'
      }]];
    }
    if (sql.includes('FROM class_memberships')) return [[{ 1: 1 }]];
    if (sql.includes('INSERT INTO exam_security_settings')) return [{ affectedRows: 1 }];
    if (sql.includes('SELECT * FROM exam_security_settings')) return [[]];
    throw new Error(`Unexpected pool query in quiz-attempt-start-time test: ${sql}`);
  };
  const connection = {
    async beginTransaction() {},
    async commit() {},
    async rollback() {},
    release() {},
    async execute(sql) {
      if (sql.includes('SELECT id, status, start_at, end_at, duration_minutes, max_attempts')) {
        return [[{
          id: 'quiz-1',
          status: 'available',
          start_at: null,
          end_at: null,
          duration_minutes: 20,
          max_attempts: 1
        }]];
      }
      if (sql.includes('SELECT COUNT(*) AS count FROM quiz_questions')) return [[{ count: 1 }]];
      if (sql.includes('SELECT a.id, a.started_at, es.duration_minutes')) return [[]];
      if (sql.includes('FROM exam_sessions es') && sql.includes('exam_violations ev')) return [[]];
      if (sql.includes('SELECT COUNT(*) AS count FROM quiz_attempts')) return [[{ count: 0 }]];
      if (sql.includes('INSERT INTO quiz_attempts')) {
        insertedAttemptSql = sql;
        return [{ affectedRows: 1 }];
      }
      if (sql.includes('INSERT INTO exam_sessions')) {
        insertedSessionSql = sql;
        return [{ affectedRows: 1 }];
      }
      if (sql.includes('SELECT started_at FROM quiz_attempts')) {
        return [[{ started_at: new Date('2027-01-01T04:00:00.000Z') }]];
      }
      throw new Error(`Unexpected connection query in quiz-attempt-start-time test: ${sql}`);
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
  const response = await fetch(`http://127.0.0.1:${server.address().port}/api/quizzes/quiz-1/attempts`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{}'
  });

  assert.equal(response.status, 201);
  assert.match(insertedAttemptSql, /started_at\) VALUES \(\?, \?, \?, UTC_TIMESTAMP\(\)\)/);
  assert.match(insertedSessionSql, /SELECT \?, a\.id, a\.student_id, a\.quiz_id, a\.started_at, \?/);
});
