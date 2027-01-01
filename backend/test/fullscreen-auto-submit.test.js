const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const { pool } = require('../db');
const examRoutes = require('../routes/exams');
const quizRoutes = require('../routes/quizzes');

function installStudentAuthentication() {
  const originalExecute = pool.execute;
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
    if (sql.includes('INSERT INTO exam_security_settings')) return [{ affectedRows: 1 }];
    if (sql.includes('SELECT * FROM exam_security_settings')) return [[]];
    if (sql.includes('FROM class_memberships')) return [[{ 1: 1 }]];
    if (sql.includes('SELECT * FROM quizzes')) {
      return [[{
        id: 'quiz-1',
        school_id: 'school-1',
        class_id: 'class-1',
        status: 'available'
      }]];
    }
    throw new Error(`Unexpected pool query in fullscreen-auto-submit test: ${sql}`);
  };
  return () => { pool.execute = originalExecute; };
}

function createStudentApp(router, mountPath) {
  const app = express();
  app.use(express.json());
  app.use((req, res, next) => {
    req.session = { account: { id: 'student-1', schoolId: 'school-1' } };
    next();
  });
  app.use(mountPath, router);
  app.use((error, req, res, next) => {
    res.status(error.status || 500).json({ error: error.message });
  });
  return app;
}

async function listen(app, t) {
  const server = app.listen(0);
  t.after(() => new Promise((resolve) => server.close(resolve)));
  await new Promise((resolve) => server.once('listening', resolve));
  return `http://127.0.0.1:${server.address().port}`;
}

test('exiting required fullscreen auto-submits immediately even when violation auto-submit is disabled', async (t) => {
  const restoreAuthentication = installStudentAuthentication();
  t.after(restoreAuthentication);
  const originalGetConnection = pool.getConnection;
  const updates = [];
  const connection = {
    async beginTransaction() {},
    async commit() {},
    async rollback() {},
    release() {},
    async execute(sql, values) {
      if (sql.includes('SELECT a.id AS attempt_id')) {
        return [[{
          attempt_id: 'attempt-1',
          quiz_id: 'quiz-1',
          attempt_status: 'in_progress',
          started_at: new Date(Date.now() - 1000),
          duration_minutes: 10,
          end_at: null,
          school_id: 'school-1',
          session_id: 'session-1',
          session_status: 'in_progress',
          violation_count: 0
        }]];
      }
      if (sql.includes('INSERT INTO exam_security_settings')) return [{ affectedRows: 1 }];
      if (sql.includes('SELECT * FROM exam_security_settings')) return [[]];
      if (sql.includes('SELECT violation_type FROM exam_violations')) return [[]];
      if (sql.includes('INSERT INTO exam_violations')) {
        updates.push({ sql, values });
        return [{ affectedRows: 1 }];
      }
      if (sql.includes('SET violation_count =')) {
        updates.push({ sql, values });
        return [{ affectedRows: 1 }];
      }
      if (sql.includes('SELECT id, question_type, question_data, points')) {
        return [[{
          id: 'question-1',
          question_type: 'true_false',
          question_data: { correctValue: 'true' },
          points: 2
        }]];
      }
      if (sql.includes('SELECT question_id, response FROM attempt_answers')) {
        return [[{ question_id: 'question-1', response: 'true' }]];
      }
      if (sql.includes('UPDATE quiz_attempts')) {
        updates.push({ sql, values });
        return [{ affectedRows: 1 }];
      }
      if (sql.includes("SET status = 'auto_submitted'")) {
        updates.push({ sql, values });
        return [{ affectedRows: 1 }];
      }
      throw new Error(`Unexpected connection query in fullscreen event test: ${sql}`);
    }
  };
  pool.getConnection = async () => connection;
  t.after(() => { pool.getConnection = originalGetConnection; });

  const baseUrl = await listen(createStudentApp(examRoutes, '/api/exams'), t);
  const response = await fetch(`${baseUrl}/api/exams/attempts/attempt-1/events`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ type: 'fullscreen_exit' })
  });

  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.autoSubmitted, true);
  assert.equal(body.autoSubmitReason, 'fullscreen_exit');
  assert.deepEqual(body.result, {
    attemptId: 'attempt-1',
    status: 'submitted',
    score: 2,
    maximum: 2,
    manualReviewNeeded: false
  });
  assert.ok(updates.some((update) => update.sql.includes("SET status = 'auto_submitted'")));
});

test('blocks a new attempt after a fullscreen-triggered auto-submission', async (t) => {
  const restoreAuthentication = installStudentAuthentication();
  t.after(restoreAuthentication);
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
          start_at: new Date(Date.now() - 60000),
          end_at: new Date(Date.now() + 600000),
          duration_minutes: 10,
          max_attempts: 3
        }]];
      }
      if (sql.includes('SELECT COUNT(*) AS count FROM quiz_questions')) return [[{ count: 3 }]];
      if (sql.includes('SELECT a.id, a.started_at, es.duration_minutes')) return [[]];
      if (sql.includes('FROM exam_sessions es') && sql.includes('exam_violations ev')) return [[{ 1: 1 }]];
      throw new Error(`Unexpected connection query in retake test: ${sql}`);
    }
  };
  const originalGetConnection = pool.getConnection;
  pool.getConnection = async () => connection;
  t.after(() => { pool.getConnection = originalGetConnection; });

  const baseUrl = await listen(createStudentApp(quizRoutes, '/api/quizzes'), t);
  const response = await fetch(`${baseUrl}/api/quizzes/quiz-1/attempts`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{}'
  });

  assert.equal(response.status, 409);
  assert.match((await response.json()).error, /cannot retake/i);
});
