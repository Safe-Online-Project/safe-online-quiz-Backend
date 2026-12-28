const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const { pool } = require('../db');
const platformRoutes = require('../routes/platform');

test('only platform administrators can access platform school management', async (t) => {
  const originalExecute = pool.execute;
  pool.execute = async (sql, values) => {
    if (sql.includes('FROM users u') && sql.includes('platform_admins')) {
      const isPlatformAdmin = values[2] === 'platform-admin';
      return [[{
        id: values[2],
        name: isPlatformAdmin ? 'Platform Administrator' : 'School Administrator',
        email: 'admin@example.test',
        status: 'active',
        role: 'admin',
        school_id: 'school-1',
        school_name: 'School',
        session_version: 0,
        is_platform_admin: Number(isPlatformAdmin)
      }]];
    }
    if (sql.includes('FROM schools s')) return [[]];
    throw new Error(`Unexpected query in platform route permission test: ${sql}`);
  };
  t.after(() => { pool.execute = originalExecute; });

  const app = express();
  app.use((req, res, next) => {
    const id = req.get('X-Test-Account') || '';
    req.session = { account: { id, schoolId: 'school-1', sessionVersion: 0 } };
    next();
  });
  app.use('/api/platform', platformRoutes);
  app.use((error, req, res, next) => res.status(error.status || 500).json({ error: error.message }));

  const server = app.listen(0);
  t.after(() => new Promise((resolve) => server.close(resolve)));
  await new Promise((resolve) => server.once('listening', resolve));
  const url = `http://127.0.0.1:${server.address().port}/api/platform/schools`;

  const platformResponse = await fetch(url, { headers: { 'X-Test-Account': 'platform-admin' } });
  assert.equal(platformResponse.status, 200);
  assert.deepEqual(await platformResponse.json(), { schools: [] });

  const schoolAdminResponse = await fetch(url, { headers: { 'X-Test-Account': 'school-admin' } });
  assert.equal(schoolAdminResponse.status, 403);
  assert.match((await schoolAdminResponse.json()).error, /permission/i);
});

test('platform administrators can regenerate setup links only for admins without a password', async (t) => {
  const originalExecute = pool.execute;
  const originalGetConnection = pool.getConnection;
  let targetUser = { id: 'school-admin-1', status: 'pending_setup', password_hash: null };
  let setupTokenInsertCount = 0;
  pool.execute = async (sql, values) => {
    if (sql.includes('FROM users u') && sql.includes('platform_admins')) {
      return [[{
        id: values[2],
        name: 'Platform Administrator',
        email: 'platform@example.test',
        status: 'active',
        role: 'admin',
        school_id: 'school-1',
        school_name: 'School',
        session_version: 0,
        is_platform_admin: 1
      }]];
    }
    throw new Error(`Unexpected query in platform setup-link test: ${sql}`);
  };
  pool.getConnection = async () => ({
    beginTransaction: async () => {},
    commit: async () => {},
    rollback: async () => {},
    release: () => {},
    execute: async (sql) => {
      if (sql.includes('JOIN school_memberships sm')) return [[targetUser]];
      if (sql.includes('UPDATE account_setup_tokens')) return [[]];
      if (sql.includes('INSERT INTO account_setup_tokens')) {
        setupTokenInsertCount += 1;
        return [[]];
      }
      throw new Error(`Unexpected connection query in platform setup-link test: ${sql}`);
    }
  });
  t.after(() => {
    pool.execute = originalExecute;
    pool.getConnection = originalGetConnection;
  });

  const app = express();
  app.use(express.json());
  app.use((req, res, next) => {
    req.session = { account: { id: 'platform-admin', schoolId: 'school-1', sessionVersion: 0 } };
    next();
  });
  app.use('/api/platform', platformRoutes);
  app.use((error, req, res, next) => res.status(error.status || 500).json({ error: error.message }));

  const server = app.listen(0);
  t.after(() => new Promise((resolve) => server.close(resolve)));
  await new Promise((resolve) => server.once('listening', resolve));
  const url = `http://127.0.0.1:${server.address().port}/api/platform/schools/school-1/admins/school-admin-1/setup-link`;

  const pendingResponse = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
  assert.equal(pendingResponse.status, 200);
  assert.match((await pendingResponse.json()).setupUrl, /\/auth\/set-new-password\.html\?setup=/);
  assert.equal(setupTokenInsertCount, 1);

  targetUser = { id: 'school-admin-1', status: 'active', password_hash: 'existing-password-hash' };
  const activeResponse = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
  assert.equal(activeResponse.status, 409);
  assert.match((await activeResponse.json()).error, /already has a password/i);
  assert.equal(setupTokenInsertCount, 1);
});
