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

async function postEmailInvitationAcceptance(t, targetMembershipRole) {
  const originalExecute = pool.execute;
  const originalGetConnection = pool.getConnection;
  const statements = [];
  pool.execute = async (sql) => {
    if (sql.includes('FROM users u') && sql.includes('platform_admins')) {
      return [[{
        id: 'teacher-1',
        name: 'Teacher',
        email: 'teacher@example.test',
        status: 'active',
        role: 'teacher',
        school_id: 'school-source',
        school_name: 'Source school',
        session_version: 0,
        is_platform_admin: 0
      }]];
    }
    throw new Error(`Unexpected account query in email invitation test: ${sql}`);
  };
  pool.getConnection = async () => ({
    beginTransaction: async () => {},
    commit: async () => {},
    rollback: async () => {},
    release: () => {},
    execute: async (sql) => {
      if (sql.includes('SELECT i.id, i.class_id, i.invited_email')) {
        return [[{
          id: 'invitation-1',
          class_id: 'class-target',
          invited_email: 'teacher@example.test',
          school_id: 'school-target'
        }]];
      }
      if (sql.includes('SELECT id, email, role, status FROM users')) {
        return [[{
          id: 'teacher-1',
          email: 'teacher@example.test',
          role: 'teacher',
          status: 'active'
        }]];
      }
      if (sql.includes('SELECT role FROM school_memberships')) {
        return [targetMembershipRole ? [{ role: targetMembershipRole }] : []];
      }
      statements.push(sql);
      return [[]];
    }
  });
  t.after(() => {
    pool.execute = originalExecute;
    pool.getConnection = originalGetConnection;
  });

  const app = createApp(classRoutes, '/api/classes', {
    id: 'teacher-1',
    schoolId: 'school-source',
    sessionVersion: 0
  });
  const baseUrl = await listen(app, t);
  const response = await fetch(`${baseUrl}/api/classes/invitations/01234567890123456789/accept`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({})
  });
  return { response, statements };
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

test('email invitations use the target-school role rather than the global account role', async (t) => {
  const { response, statements } = await postEmailInvitationAcceptance(t, null);

  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ok: true, classId: 'class-target', schoolId: 'school-target' });
  assert.ok(statements.some((sql) => sql.includes("VALUES (?, ?, 'student', 'active')")));
  assert.ok(statements.some((sql) => sql.includes("VALUES (?, ?, 'student')")));
});

test('email invitations do not overwrite a non-student role in the target school', async (t) => {
  const { response } = await postEmailInvitationAcceptance(t, 'teacher');

  assert.equal(response.status, 403);
  assert.match((await response.json()).error, /student role in the invited school/i);
});

test('an email invitation can set a pending cross-school account up as a student', async (t) => {
  const originalGetConnection = pool.getConnection;
  const statements = [];
  pool.getConnection = async () => ({
    beginTransaction: async () => {},
    commit: async () => {},
    rollback: async () => {},
    release: () => {},
    execute: async (sql) => {
      if (sql.includes('SELECT i.id AS invitation_id')) {
        return [[{
          invitation_id: 'invitation-1',
          class_id: 'class-target',
          invited_email: 'teacher@example.test',
          school_id: 'school-target'
        }]];
      }
      if (sql.includes('SELECT id, role, status, password_hash, session_version FROM users')) {
        return [[{
          id: 'teacher-1',
          role: 'teacher',
          status: 'pending_setup',
          password_hash: null,
          session_version: 0
        }]];
      }
      if (sql.includes('SELECT role FROM school_memberships')) return [[]];
      statements.push(sql);
      return [[]];
    }
  });
  t.after(() => { pool.getConnection = originalGetConnection; });

  const app = express();
  app.use(express.json());
  app.use((req, res, next) => {
    req.session = {
      regenerate(callback) { callback(); },
      save(callback) { callback(); }
    };
    next();
  });
  app.use('/api/auth', authRoutes);
  app.use((error, req, res, next) => res.status(error.status || 500).json({ error: error.message }));
  const baseUrl = await listen(app, t);
  const response = await fetch(`${baseUrl}/api/auth/register-class-invitation`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      token: '01234567890123456789',
      name: 'Teacher as student',
      password: 'ValidPass123!'
    })
  });

  assert.equal(response.status, 201);
  assert.equal((await response.json()).user.role, 'student');
  assert.ok(statements.some((sql) => sql.includes("VALUES (?, ?, 'student', 'active')")));
});
