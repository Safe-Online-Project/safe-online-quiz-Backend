const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const { pool } = require('../db');
const classRoutes = require('../routes/classes');

function createApp(accountId, role) {
  const app = express();
  app.use(express.json());
  app.use((req, res, next) => {
    req.session = { account: { id: accountId, schoolId: 'school-1', sessionVersion: 0 } };
    next();
  });
  app.use('/api/classes', classRoutes);
  app.use((error, req, res, next) => res.status(error.status || 500).json({ error: error.message }));
  return app;
}

async function listen(app, t) {
  const server = app.listen(0);
  t.after(() => new Promise((resolve) => server.close(resolve)));
  await new Promise((resolve) => server.once('listening', resolve));
  return `http://127.0.0.1:${server.address().port}`;
}

function accountRow(id, role) {
  return {
    id,
    name: role === 'admin' ? 'School Admin' : 'Teacher',
    email: `${role}@example.test`,
    status: 'active',
    role,
    school_id: 'school-1',
    school_name: 'School',
    session_version: 0,
    is_platform_admin: 0
  };
}

test('creates a class without requiring a subject or teacher', async (t) => {
  const originalExecute = pool.execute;
  const originalGetConnection = pool.getConnection;
  let insertedClass;
  pool.execute = async (sql, values) => {
    if (sql.includes('FROM users u') && sql.includes('platform_admins')) return [[accountRow('admin-1', 'admin')]];
    throw new Error(`Unexpected query in class creation test: ${sql}`);
  };
  pool.getConnection = async () => ({
    beginTransaction: async () => {},
    commit: async () => {},
    rollback: async () => {},
    release: () => {},
    execute: async (sql, values) => {
      assert.match(sql, /INSERT INTO classes/);
      insertedClass = values;
      return [{ affectedRows: 1 }];
    }
  });
  t.after(() => {
    pool.execute = originalExecute;
    pool.getConnection = originalGetConnection;
  });

  const baseUrl = await listen(createApp('admin-1', 'admin'), t);
  const response = await fetch(`${baseUrl}/api/classes`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Grade 8A', academicYear: '2026-27' })
  });

  assert.equal(response.status, 201);
  const { class: created } = await response.json();
  assert.equal(created.name, 'Grade 8A');
  assert.equal(created.subject, '');
  assert.deepEqual(created.subjects, []);
  assert.equal(created.teachers, '');
  assert.equal(insertedClass[3], null);
});

test('a teacher can see a subjectless class they created', async (t) => {
  const originalExecute = pool.execute;
  const originalQuery = pool.query;
  pool.execute = async (sql, values) => {
    if (sql.includes('FROM users u') && sql.includes('platform_admins')) return [[accountRow('teacher-1', 'teacher')]];
    if (sql.includes('SELECT c.id, c.name, c.subject')) {
      assert.match(sql, /c\.created_by = \?/);
      assert.deepEqual(values, ['school-1', 'teacher-1', 'teacher-1']);
      return [[{
        id: 'class-1',
        name: 'Grade 8A',
        subject: null,
        academic_year: '2026-27',
        status: 'active',
        student_count: 0
      }]];
    }
    throw new Error(`Unexpected query in teacher class visibility test: ${sql}`);
  };
  pool.query = async () => [[]];
  t.after(() => {
    pool.execute = originalExecute;
    pool.query = originalQuery;
  });

  const baseUrl = await listen(createApp('teacher-1', 'teacher'), t);
  const response = await fetch(`${baseUrl}/api/classes`);

  assert.equal(response.status, 200);
  const { classes } = await response.json();
  assert.equal(classes.length, 1);
  assert.equal(classes[0].subject, '');
  assert.deepEqual(classes[0].subjects, []);
  assert.equal(classes[0].teachers, '');
});

test('a teacher can assign their own subject to a class they created', async (t) => {
  const originalExecute = pool.execute;
  const originalGetConnection = pool.getConnection;
  let teacherAssignment;
  pool.execute = async (sql) => {
    if (sql.includes('FROM users u') && sql.includes('platform_admins')) return [[accountRow('teacher-1', 'teacher')]];
    if (sql.includes('FROM classes c')) return [[{ 1: 1 }]];
    if (sql.includes('SELECT id FROM classes WHERE id = ? AND school_id = ? AND status = ?')) return [[{ id: 'class-1' }]];
    if (sql.includes('JOIN school_memberships sm')) {
      return [[{ id: 'teacher-1', name: 'Teacher', email: 'teacher@example.test' }]];
    }
    throw new Error(`Unexpected query in teacher class subject test: ${sql}`);
  };
  pool.getConnection = async () => ({
    beginTransaction: async () => {},
    commit: async () => {},
    rollback: async () => {},
    release: () => {},
    execute: async (sql, values) => {
      if (sql.includes('INSERT INTO class_subject_teachers')) teacherAssignment = values[1];
      return [{ affectedRows: 1 }];
    }
  });
  t.after(() => {
    pool.execute = originalExecute;
    pool.getConnection = originalGetConnection;
  });

  const baseUrl = await listen(createApp('teacher-1', 'teacher'), t);
  const response = await fetch(`${baseUrl}/api/classes/class-1/subjects`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ subjectName: 'Khmer' })
  });

  assert.equal(response.status, 201);
  assert.equal(teacherAssignment, 'teacher-1');
  assert.equal((await response.json()).subject.teachers[0].id, 'teacher-1');
});

test('assigns different subjects and teachers to one class', async (t) => {
  const originalExecute = pool.execute;
  const originalGetConnection = pool.getConnection;
  const assignments = [];
  pool.execute = async (sql, values) => {
    if (sql.includes('FROM users u') && sql.includes('platform_admins')) return [[accountRow('admin-1', 'admin')]];
    if (sql.includes('SELECT 1 FROM classes WHERE id = ? AND school_id = ? LIMIT 1')) return [[{ 1: 1 }]];
    if (sql.includes("status = ? LIMIT 1")) return [[{ id: 'class-1' }]];
    if (sql.includes('JOIN school_memberships sm')) {
      return [[{ id: values[0], name: `Teacher ${values[0]}`, email: `${values[0]}@example.test` }]];
    }
    throw new Error(`Unexpected query in class subject assignment test: ${sql}`);
  };
  pool.getConnection = async () => ({
    beginTransaction: async () => {},
    commit: async () => {},
    rollback: async () => {},
    release: () => {},
    execute: async (sql, values) => {
      assignments.push({ sql, values });
      return [{ affectedRows: 1 }];
    }
  });
  t.after(() => {
    pool.execute = originalExecute;
    pool.getConnection = originalGetConnection;
  });

  const baseUrl = await listen(createApp('admin-1', 'admin'), t);
  for (const [subjectName, teacherId] of [
    ['Khmer', 'teacher-khmer'],
    ['English', 'teacher-english'],
    ['History', 'teacher-history']
  ]) {
    const response = await fetch(`${baseUrl}/api/classes/class-1/subjects`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ subjectName, teacherId })
    });
    assert.equal(response.status, 201);
    assert.equal((await response.json()).subject.subjectName, subjectName);
  }

  const createdSubjects = assignments.filter(({ sql }) => sql.includes('INSERT INTO class_subjects'));
  const assignedTeachers = assignments.filter(({ sql }) => sql.includes('INSERT INTO class_subject_teachers'));
  assert.deepEqual(createdSubjects.map(({ values }) => values[2]), ['Khmer', 'English', 'History']);
  assert.deepEqual(assignedTeachers.map(({ values }) => values[1]), ['teacher-khmer', 'teacher-english', 'teacher-history']);
});

test("an unassigned teacher cannot add a subject to another teacher's class", async (t) => {
  const originalExecute = pool.execute;
  const originalGetConnection = pool.getConnection;
  let wroteToDatabase = false;
  pool.execute = async (sql) => {
    if (sql.includes('FROM users u') && sql.includes('platform_admins')) return [[accountRow('teacher-1', 'teacher')]];
    if (sql.includes('FROM classes c')) return [[]];
    throw new Error(`Unexpected query in class subject authorization test: ${sql}`);
  };
  pool.getConnection = async () => {
    wroteToDatabase = true;
    throw new Error('An unauthorized teacher must not start a write transaction.');
  };
  t.after(() => {
    pool.execute = originalExecute;
    pool.getConnection = originalGetConnection;
  });

  const baseUrl = await listen(createApp('teacher-1', 'teacher'), t);
  const response = await fetch(`${baseUrl}/api/classes/class-1/subjects`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ subjectName: 'Khmer' })
  });

  assert.equal(response.status, 403);
  assert.equal(wroteToDatabase, false);
});
