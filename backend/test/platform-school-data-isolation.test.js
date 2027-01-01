const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const { pool } = require('../db');
const announcementRoutes = require('../routes/announcements');
const classRoutes = require('../routes/classes');
const examRoutes = require('../routes/exams');
const quizRoutes = require('../routes/quizzes');

test('platform administrators cannot access school data APIs with a school membership', async (t) => {
  const originalExecute = pool.execute;
  let accountLookups = 0;
  pool.execute = async (sql) => {
    if (sql.includes('FROM users u') && sql.includes('platform_admins')) {
      accountLookups += 1;
      return [[{
        id: 'platform-owner-1',
        name: 'Platform Owner',
        email: 'owner@example.test',
        status: 'active',
        role: 'admin',
        school_id: 'school-1',
        school_name: 'School',
        is_platform_admin: 1
      }]];
    }
    throw new Error(`Unexpected data query for platform owner: ${sql}`);
  };
  t.after(() => { pool.execute = originalExecute; });

  const app = express();
  app.use((req, res, next) => {
    req.session = { account: { id: 'platform-owner-1', schoolId: 'school-1' } };
    next();
  });
  app.use('/api/classes', classRoutes);
  app.use('/api/quizzes', quizRoutes);
  app.use('/api/exams', examRoutes);
  app.use('/api/announcements', announcementRoutes);
  app.use((error, req, res, next) => {
    res.status(error.status || 500).json({ error: error.message });
  });

  const server = app.listen(0);
  t.after(() => new Promise((resolve) => server.close(resolve)));
  await new Promise((resolve) => server.once('listening', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const paths = [
    '/api/classes',
    '/api/classes/members',
    '/api/quizzes',
    '/api/quizzes/results',
    '/api/exams/quizzes/quiz-1/settings',
    '/api/announcements'
  ];

  for (const path of paths) {
    const response = await fetch(`${baseUrl}${path}`);
    assert.equal(response.status, 403, `${path} should reject platform owners`);
    assert.deepEqual(await response.json(), {
      error: 'You do not have permission to perform this action.'
    });
  }
  assert.equal(accountLookups, paths.length);
});
