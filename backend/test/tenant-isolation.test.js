const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const { pool } = require('../db');
const quizRoutes = require('../routes/quizzes');

test('an administrator cannot read or update another school’s quiz', async (t) => {
  const originalExecute = pool.execute;
  const quizQueries = [];
  pool.execute = async (sql, parameters = []) => {
    if (sql.includes('FROM users u') && sql.includes('platform_admins')) {
      return [[{
        id: 'admin-a',
        name: 'School A Admin',
        email: 'admin-a@example.test',
        status: 'active',
        role: 'admin',
        school_id: 'school-a',
        school_name: 'School A',
        is_platform_admin: 0
      }]];
    }
    if (sql.includes('FROM quizzes WHERE id = ? AND school_id = ?')) {
      quizQueries.push({ sql, parameters });
      return [[]];
    }
    throw new Error(`Unexpected query in tenant-isolation test: ${sql}`);
  };
  t.after(() => { pool.execute = originalExecute; });

  const app = express();
  app.use(express.json());
  app.use((req, res, next) => {
    req.session = { account: { id: 'admin-a', schoolId: 'school-a' } };
    next();
  });
  app.use('/api/quizzes', quizRoutes);
  app.use((error, req, res, next) => {
    res.status(error.status || 500).json({ error: error.message });
  });

  const server = app.listen(0);
  t.after(() => new Promise((resolve) => server.close(resolve)));
  await new Promise((resolve) => server.once('listening', resolve));
  const address = server.address();
  const baseUrl = `http://127.0.0.1:${address.port}/api/quizzes/quiz-school-b`;

  const readResponse = await fetch(baseUrl);
  assert.equal(readResponse.status, 404);
  assert.deepEqual(await readResponse.json(), { error: 'Quiz not found.' });

  const updateResponse = await fetch(baseUrl, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({})
  });
  assert.equal(updateResponse.status, 404);
  assert.deepEqual(await updateResponse.json(), { error: 'Quiz not found.' });
  assert.equal(quizQueries.length, 2);
  for (const query of quizQueries) {
    assert.deepEqual(query.parameters, ['quiz-school-b', 'school-a']);
  }
});
