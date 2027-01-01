const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const { pool } = require('../db');
const authRoutes = require('../routes/auth');
const classRoutes = require('../routes/classes');

function createApp(router, mountPath, account) {
  const app = express();
  app.use(express.json());
  if (account) {
    app.use((req, res, next) => {
      req.session = { account };
      next();
    });
  }
  app.use(mountPath, router);
  app.use((error, req, res, next) => res.status(error.status || 500).json({ error: error.message }));
  return app;
}

async function listen(app, t) {
  const server = app.listen(0);
  t.after(() => new Promise((resolve) => server.close(resolve)));
  await new Promise((resolve) => server.once('listening', resolve));
  return `http://127.0.0.1:${server.address().port}`;
}

test('inactive classes cannot be joined with invitation codes', async (t) => {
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
        session_version: 0,
        is_platform_admin: 0
      }]];
    }
    throw new Error(`Unexpected query in inactive class invitation test: ${sql}`);
  };
  pool.getConnection = async () => ({
    beginTransaction: async () => {},
    commit: async () => {},
    rollback: async () => {},
    release: () => {},
    execute: async (sql) => {
      assert.match(sql, /c\.status = 'active'/);
      return [[]];
    }
  });
  t.after(() => {
    pool.execute = originalExecute;
    pool.getConnection = originalGetConnection;
  });

  const app = createApp(classRoutes, '/api/classes', {
    id: 'student-1',
    schoolId: 'school-1',
    sessionVersion: 0
  });
  const baseUrl = await listen(app, t);
  const response = await fetch(`${baseUrl}/api/classes/class-1/join`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code: 'SQ-2026-ABCD' })
  });

  assert.equal(response.status, 400);
  assert.match((await response.json()).error, /invalid or expired/i);
});

test('new invitation codes cannot be issued for inactive classes', async (t) => {
  const originalExecute = pool.execute;
  let checkedActiveClass = false;
  pool.execute = async (sql) => {
    if (sql.includes('FROM users u') && sql.includes('platform_admins')) {
      return [[{
        id: 'admin-1',
        name: 'Admin',
        email: 'admin@example.test',
        status: 'active',
        role: 'admin',
        school_id: 'school-1',
        school_name: 'School',
        session_version: 0,
        is_platform_admin: 0
      }]];
    }
    if (sql.includes('SELECT 1 FROM classes WHERE id = ? AND school_id = ?')) {
      return [[{ 1: 1 }]];
    }
    if (sql.includes('SELECT id FROM classes WHERE id = ? AND school_id = ? AND status = ?')) {
      checkedActiveClass = true;
      return [[]];
    }
    throw new Error(`Unexpected query in inactive class invitation test: ${sql}`);
  };
  t.after(() => { pool.execute = originalExecute; });

  const app = createApp(classRoutes, '/api/classes', {
    id: 'admin-1',
    schoolId: 'school-1',
    sessionVersion: 0
  });
  const baseUrl = await listen(app, t);
  const response = await fetch(`${baseUrl}/api/classes/class-1/invitation-codes`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({})
  });

  assert.equal(response.status, 404);
  assert.match((await response.json()).error, /active class/i);
  assert.equal(checkedActiveClass, true);
});

test('inactive classes cannot be registered through a class invitation code', async (t) => {
  const originalGetConnection = pool.getConnection;
  let checkedActiveClass = false;
  pool.getConnection = async () => ({
    beginTransaction: async () => {},
    commit: async () => {},
    rollback: async () => {},
    release: () => {},
    execute: async (sql) => {
      if (sql.includes('FROM class_invitation_codes codes')) {
        checkedActiveClass = true;
        assert.match(sql, /classes\.status = 'active'/);
        return [[]];
      }
      throw new Error(`Unexpected query in inactive class invitation test: ${sql}`);
    }
  });
  t.after(() => { pool.getConnection = originalGetConnection; });

  const app = createApp(authRoutes, '/api/auth');
  const baseUrl = await listen(app, t);
  const response = await fetch(`${baseUrl}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: 'Student',
      email: 'student@example.test',
      password: 'Student123',
      invitationCode: 'SQ-2026-ABCD'
    })
  });

  assert.equal(response.status, 400);
  assert.match((await response.json()).error, /invalid or expired/i);
  assert.equal(checkedActiveClass, true);
});
