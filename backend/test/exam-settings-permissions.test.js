const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const { pool } = require('../db');
const examRoutes = require('../routes/exams');

test('students without a student class membership cannot read exam settings', async (t) => {
  const originalExecute = pool.execute;
  let membershipQueryChecked = false;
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
        session_version: 0,
        is_platform_admin: 0
      }]];
    }
    if (sql.includes('FROM quizzes WHERE id = ? AND school_id = ?')) {
      return [[{
        id: 'quiz-1',
        school_id: 'school-1',
        class_subject_id: 'subject-1',
        class_id: 'class-1',
        status: 'available'
      }]];
    }
    if (sql.includes('FROM class_memberships')) {
      membershipQueryChecked = true;
      assert.match(sql, /member_role = 'student'/);
      return [[]];
    }
    throw new Error(`Unexpected query in exam settings permission test: ${sql}`);
  };
  t.after(() => { pool.execute = originalExecute; });

  const app = express();
  app.use((req, res, next) => {
    req.session = { account: { id: 'student-1', schoolId: 'school-1', sessionVersion: 0 } };
    next();
  });
  app.use('/api/exams', examRoutes);
  app.use((error, req, res, next) => res.status(error.status || 500).json({ error: error.message }));

  const server = app.listen(0);
  t.after(() => new Promise((resolve) => server.close(resolve)));
  await new Promise((resolve) => server.once('listening', resolve));
  const response = await fetch(`http://127.0.0.1:${server.address().port}/api/exams/quizzes/quiz-1/settings`);

  assert.equal(response.status, 403);
  assert.match((await response.json()).error, /access to this quiz/i);
  assert.equal(membershipQueryChecked, true);
});
