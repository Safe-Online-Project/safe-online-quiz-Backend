const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const { pool } = require('../db');
const quizRoutes = require('../routes/quizzes');

test('quiz listing includes summed question points for student displays', async (t) => {
  const originalExecute = pool.execute;
  let quizListQuery = '';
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
    if (sql.includes('COUNT(DISTINCT qq.id)')) {
      quizListQuery = sql;
      return [[{
        id: 'quiz-1',
        title: 'English quiz',
        duration_minutes: 20,
        question_count: 2,
        total_marks: '7.50'
      }]];
    }
    throw new Error(`Unexpected query in quiz-total-marks test: ${sql}`);
  };
  t.after(() => { pool.execute = originalExecute; });

  const app = express();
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
  const response = await fetch(`http://127.0.0.1:${server.address().port}/api/quizzes`);

  assert.equal(response.status, 200);
  assert.match(quizListQuery, /SUM\(qq\.points\)/);
  const { quizzes } = await response.json();
  assert.equal(quizzes[0].total_marks, '7.50');
});
