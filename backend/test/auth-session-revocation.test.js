const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const bcrypt = require('bcryptjs');
const { pool } = require('../db');
const { requireAuth } = require('../middleware');
const authRoutes = require('../routes/auth');

test('rejects sessions created before a password change', async (t) => {
  const originalExecute = pool.execute;
  let destroyed = false;
  pool.execute = async (sql, parameters) => {
    assert.match(sql, /u\.session_version/);
    assert.deepEqual(parameters, ['school-1', 'school-1', 'user-1']);
    return [[{
      id: 'user-1',
      name: 'Student',
      email: 'student@example.test',
      status: 'active',
      role: 'student',
      school_id: 'school-1',
      school_name: 'School',
      session_version: 2,
      is_platform_admin: 0
    }]];
  };
  t.after(() => { pool.execute = originalExecute; });

  const app = express();
  app.use((req, res, next) => {
    req.session = {
      account: { id: 'user-1', schoolId: 'school-1', sessionVersion: 1 },
      destroy(callback) {
        destroyed = true;
        callback();
      }
    };
    next();
  });
  app.get('/protected', requireAuth, (req, res) => res.json({ ok: true }));
  app.use((error, req, res, next) => res.status(error.status || 500).json({ error: error.message }));

  const server = app.listen(0);
  t.after(() => new Promise((resolve) => server.close(resolve)));
  await new Promise((resolve) => server.once('listening', resolve));

  const response = await fetch(`http://127.0.0.1:${server.address().port}/protected`);
  assert.equal(response.status, 401);
  assert.match((await response.json()).error, /session has expired/i);
  assert.equal(destroyed, true);
});

test('password reset increments the account session version', async (t) => {
  const originalGetConnection = pool.getConnection;
  const executed = [];
  const connection = {
    beginTransaction: async () => {},
    commit: async () => {},
    rollback: async () => {},
    release: () => {},
    execute: async (sql) => {
      executed.push(sql);
      if (sql.includes('FROM password_reset_tokens t')) {
        return [[{ token_id: 'reset-token', user_id: 'user-1' }]];
      }
      return [{ affectedRows: 1 }];
    }
  };
  pool.getConnection = async () => connection;
  t.after(() => { pool.getConnection = originalGetConnection; });

  const app = express();
  app.use(express.json());
  app.use('/api/auth', authRoutes);
  app.use((error, req, res, next) => res.status(error.status || 500).json({ error: error.message }));

  const server = app.listen(0);
  t.after(() => new Promise((resolve) => server.close(resolve)));
  await new Promise((resolve) => server.once('listening', resolve));

  const response = await fetch(`http://127.0.0.1:${server.address().port}/api/auth/reset-password`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token: 'one-time-token', password: 'NewPassword123' })
  });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ok: true });
  assert.ok(executed.some((sql) => /UPDATE users SET password_hash = \?, session_version = session_version \+ 1/.test(sql)));
});

test('keeps the current session valid after changing its password', async (t) => {
  const originalExecute = pool.execute;
  const passwordHash = await bcrypt.hash('CurrentPass123', 4);
  let sessionVersion = 4;
  let databaseVersion = 4;
  pool.execute = async (sql) => {
    if (sql.includes('FROM users u') && sql.includes('platform_admins')) {
      return [[{
        id: 'user-1',
        name: 'Student',
        email: 'student@example.test',
        status: 'active',
        role: 'student',
        school_id: 'school-1',
        school_name: 'School',
        session_version: databaseVersion,
        is_platform_admin: 0
      }]];
    }
    if (sql.includes('SELECT password_hash, session_version')) {
      return [[{ password_hash: passwordHash, session_version: databaseVersion }]];
    }
    if (sql.includes('UPDATE users SET password_hash')) {
      databaseVersion += 1;
      return [{ affectedRows: 1 }];
    }
    if (sql.includes('SELECT session_version FROM users')) {
      return [[{ session_version: databaseVersion }]];
    }
    throw new Error(`Unexpected query in session revocation test: ${sql}`);
  };
  t.after(() => { pool.execute = originalExecute; });

  const app = express();
  app.use(express.json());
  app.use((req, res, next) => {
    req.session = {
      account: { id: 'user-1', schoolId: 'school-1', sessionVersion },
      save(callback) {
        sessionVersion = this.account.sessionVersion;
        callback();
      }
    };
    next();
  });
  app.use('/api/auth', authRoutes);
  app.get('/protected', requireAuth, (req, res) => res.json({ ok: true }));
  app.use((error, req, res, next) => res.status(error.status || 500).json({ error: error.message }));

  const server = app.listen(0);
  t.after(() => new Promise((resolve) => server.close(resolve)));
  await new Promise((resolve) => server.once('listening', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  const changeResponse = await fetch(`${baseUrl}/api/auth/change-password`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ currentPassword: 'CurrentPass123', newPassword: 'NewPassword123' })
  });
  assert.equal(changeResponse.status, 200);
  assert.deepEqual(await changeResponse.json(), { ok: true });

  const protectedResponse = await fetch(`${baseUrl}/protected`);
  assert.equal(protectedResponse.status, 200);
  assert.deepEqual(await protectedResponse.json(), { ok: true });
  assert.equal(sessionVersion, 5);
});
