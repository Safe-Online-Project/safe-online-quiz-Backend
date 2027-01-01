const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const { pool } = require('../db');
const quizRoutes = require('../routes/quizzes');

test('allows an assigned teacher to autosave a draft quiz', async (t) => {
  const originalExecute = pool.execute;
  const originalGetConnection = pool.getConnection;
  let insertedQuiz;
  pool.execute = async (sql) => {
    if (sql.includes('FROM users u') && sql.includes('platform_admins')) {
      return [[{
        id: 'teacher-1',
        name: 'Teacher',
        email: 'teacher@example.test',
        status: 'active',
        role: 'teacher',
        school_id: 'school-1',
        school_name: 'School',
        is_platform_admin: 0
      }]];
    }
    if (sql.includes('FROM class_subjects cs') && sql.includes('JOIN classes c')) {
      return [[{
        id: 'subject-1',
        class_id: 'class-1',
        subject_name: 'English',
        school_id: 'school-1',
        class_status: 'active'
      }]];
    }
    if (sql.includes('FROM class_subject_teachers cst')) return [[{ 1: 1 }]];
    if (sql.includes('SELECT user_id') && sql.includes('school_memberships')) return [[]];
    throw new Error(`Unexpected pool query in quiz-draft-permissions test: ${sql}`);
  };
  const connection = {
    async beginTransaction() {},
    async commit() {},
    async rollback() {},
    release() {},
    async execute(sql, values) {
      if (sql.includes('INSERT INTO quizzes')) {
        insertedQuiz = values;
        return [{ affectedRows: 1 }];
      }
      throw new Error(`Unexpected connection query in quiz-draft-permissions test: ${sql}`);
    }
  };
  pool.getConnection = async () => connection;
  t.after(() => {
    pool.execute = originalExecute;
    pool.getConnection = originalGetConnection;
  });

  const app = express();
  app.use(express.json());
  app.use((req, res, next) => {
    req.session = { account: { id: 'teacher-1', schoolId: 'school-1' } };
    next();
  });
  app.use('/api/quizzes', quizRoutes);
  app.use((error, req, res, next) => {
    res.status(error.status || 500).json({ error: error.message });
  });

  const server = app.listen(0);
  t.after(() => new Promise((resolve) => server.close(resolve)));
  await new Promise((resolve) => server.once('listening', resolve));
  const response = await fetch(`http://127.0.0.1:${server.address().port}/api/quizzes`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      title: 'Draft quiz',
      classSubjectId: 'subject-1',
      durationMinutes: 2,
      passingScore: 50,
      maxAttempts: 1,
      status: 'draft',
      questions: []
    })
  });

  assert.equal(response.status, 201);
  assert.equal((await response.json()).class_subject_id, 'subject-1');
  assert.ok(insertedQuiz);
  assert.equal(insertedQuiz[2], 'teacher-1');
  assert.equal(insertedQuiz[11], 'draft');
});
