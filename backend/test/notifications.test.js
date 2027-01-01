const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const { pool } = require('../db');
const { createNotifications, notifyWithoutBlocking } = require('../domain/notifications');
const notificationRoutes = require('../routes/notifications');

test('creates one notification per distinct recipient with a stable event key', async () => {
  let inserted;
  const database = {
    async execute(sql, values) {
      inserted = { sql, values };
      return [{ affectedRows: 2 }];
    }
  };

  const count = await createNotifications(database, {
    schoolId: 'school-1',
    userIds: ['student-1', 'student-1', 'student-2'],
    type: 'quiz_published',
    title: 'New quiz',
    body: 'A'.repeat(600),
    dedupeKey: 'quiz-published:quiz-1'
  });

  assert.equal(count, 2);
  assert.match(inserted.sql, /INSERT IGNORE INTO user_notifications/);
  assert.equal((inserted.sql.match(/\(\?, \?, \?, \?, \?, \?, \?\)/g) || []).length, 2);
  assert.deepEqual(inserted.values.filter((_, index) => index % 7 === 1), ['school-1', 'school-1']);
  assert.deepEqual(inserted.values.filter((_, index) => index % 7 === 2), ['student-1', 'student-2']);
  assert.deepEqual(inserted.values.filter((_, index) => index % 7 === 5), ['A'.repeat(500), 'A'.repeat(500)]);
  assert.deepEqual(inserted.values.filter((_, index) => index % 7 === 6), ['quiz-published:quiz-1', 'quiz-published:quiz-1']);
});

test('notification write failures are logged without propagating to the main operation', async (t) => {
  const originalError = console.error;
  const logged = [];
  console.error = (...args) => logged.push(args);
  t.after(() => { console.error = originalError; });

  await assert.doesNotReject(() => notifyWithoutBlocking('quiz submission', async () => {
    throw new Error('notification store unavailable');
  }));
  assert.equal(logged.length, 1);
  assert.match(logged[0][0], /Could not create quiz submission notification/);
});

test('notification reads and mark-read updates are scoped to the signed-in user and school', async (t) => {
  const originalExecute = pool.execute;
  const calls = [];
  pool.execute = async (sql, values) => {
    calls.push({ sql, values });
    if (sql.includes('FROM users u') && sql.includes('platform_admins')) {
      return [[{
        id: 'teacher-1',
        name: 'Teacher',
        email: 'teacher@example.test',
        status: 'active',
        session_version: 0,
        role: 'teacher',
        school_id: 'school-1',
        school_name: 'School',
        is_platform_admin: 0
      }]];
    }
    if (sql.includes('FROM user_notifications')) {
      return [[{
        id: 'notification-1',
        type: 'submission',
        title: 'A student submitted a quiz',
        body: 'Student submitted Quiz.',
        read_at: null,
        created_at: '2027-01-01 10:00:00'
      }]];
    }
    if (sql.includes('UPDATE user_notifications')) return [{ affectedRows: 1 }];
    throw new Error(`Unexpected query in notifications test: ${sql}`);
  };
  t.after(() => { pool.execute = originalExecute; });

  const app = express();
  app.use(express.json());
  app.use((req, res, next) => {
    req.session = { account: { id: 'teacher-1', schoolId: 'school-1', sessionVersion: 0 } };
    next();
  });
  app.use('/api/notifications', notificationRoutes);
  app.use((error, req, res, next) => res.status(error.status || 500).json({ error: error.message }));
  const server = app.listen(0);
  t.after(() => new Promise((resolve) => server.close(resolve)));
  await new Promise((resolve) => server.once('listening', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}/api/notifications`;

  const listResponse = await fetch(baseUrl);
  assert.equal(listResponse.status, 200);
  assert.equal((await listResponse.json()).notifications[0].id, 'notification-1');
  assert.deepEqual(calls.at(-1).values, ['teacher-1', 'school-1']);

  const readResponse = await fetch(`${baseUrl}/read`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{}'
  });
  assert.equal(readResponse.status, 200);
  assert.match(calls.at(-1).sql, /user_id = \? AND school_id = \? AND read_at IS NULL/);
  assert.deepEqual(calls.at(-1).values, ['teacher-1', 'school-1']);
});

test('creates a single reminder for an enrolled student with a quiz starting within 24 hours', async (t) => {
  const originalExecute = pool.execute;
  const calls = [];
  pool.execute = async (sql, values) => {
    calls.push({ sql, values });
    if (sql.includes('FROM users u') && sql.includes('platform_admins')) {
      return [[{
        id: 'student-1',
        name: 'Student',
        email: 'student@example.test',
        status: 'active',
        session_version: 0,
        role: 'student',
        school_id: 'school-1',
        school_name: 'School',
        is_platform_admin: 0
      }]];
    }
    if (sql.includes('SELECT q.id, q.title, q.start_at')) {
      return [[{ id: 'quiz-1', title: 'Math quiz', start_at: '2027-01-02 09:00:00' }]];
    }
    if (sql.includes('INSERT IGNORE INTO user_notifications')) return [{ affectedRows: 1 }];
    if (sql.includes('FROM user_notifications')) return [[]];
    throw new Error(`Unexpected query in upcoming reminder test: ${sql}`);
  };
  t.after(() => { pool.execute = originalExecute; });

  const app = express();
  app.use((req, res, next) => {
    req.session = { account: { id: 'student-1', schoolId: 'school-1', sessionVersion: 0 } };
    next();
  });
  app.use('/api/notifications', notificationRoutes);
  app.use((error, req, res, next) => res.status(error.status || 500).json({ error: error.message }));
  const server = app.listen(0);
  t.after(() => new Promise((resolve) => server.close(resolve)));
  await new Promise((resolve) => server.once('listening', resolve));

  const response = await fetch(`http://127.0.0.1:${server.address().port}/api/notifications`);

  assert.equal(response.status, 200);
  assert.deepEqual((await response.json()).notifications, []);
  const reminderQuery = calls.find((call) => call.sql.includes('SELECT q.id, q.title, q.start_at'));
  assert.match(reminderQuery.sql, /DATE_ADD\(UTC_TIMESTAMP\(\), INTERVAL 24 HOUR\)/);
  assert.match(reminderQuery.sql, /c\.status = 'active'/);
  const insert = calls.find((call) => call.sql.includes('INSERT IGNORE INTO user_notifications'));
  assert.deepEqual(insert.values.slice(1), [
    'school-1',
    'student-1',
    'exam_reminder',
    'A quiz opens soon',
    'Math quiz starts within the next 24 hours.',
    'exam-reminder:quiz-1:student-1'
  ]);
});
