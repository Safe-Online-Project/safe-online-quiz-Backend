const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const { pool } = require('../db');
const quizRoutes = require('../routes/quizzes');

test('returns a timezone-corrected elapsed duration for legacy attempts', async (t) => {
  const originalExecute = pool.execute;
  let resultsSql = '';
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
    if (sql.includes('FROM quiz_attempts a') && sql.includes('JOIN quizzes q')) {
      resultsSql = sql;
      return [[{
        id: 'attempt-1',
        quiz_id: 'quiz-1',
        student_id: 'student-1',
        status: 'submitted',
        started_at: new Date('2027-01-01T10:00:00Z'),
        submitted_at: new Date('2027-01-01T03:01:00Z'),
        duration_seconds: 60,
        score: 1,
        max_score: 1,
        exam_session_status: 'submitted',
        fullscreen_exit_submitted: 0,
        title: 'Quiz',
        subject: 'English',
        student_name: 'Student',
        student_email: 'student@example.test'
      }]];
    }
    throw new Error(`Unexpected pool query in quiz-results-duration test: ${sql}`);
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
  const response = await fetch(`http://127.0.0.1:${server.address().port}/api/quizzes/results`);

  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.results[0].duration_seconds, 60);
  assert.match(resultsSql, /CONVERT_TZ\(a\.started_at, @@session\.time_zone, '\+00:00'\)/);
});
