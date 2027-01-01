const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const nodemailer = require('nodemailer');
const { pool } = require('../db');
const classRoutes = require('../routes/classes');

test('returns a copyable invite link when the SMTP server accepts an invitation email', async (t) => {
  const originalExecute = pool.execute;
  const originalGetConnection = pool.getConnection;
  const originalCreateTransport = nodemailer.createTransport;
  const envKeys = ['APP_URL', 'NODE_ENV', 'SMTP_HOST', 'SMTP_PORT', 'SMTP_SECURE', 'SMTP_USER', 'SMTP_PASSWORD'];
  const originalEnv = Object.fromEntries(envKeys.map((key) => [key, process.env[key]]));
  let sentMessage;

  process.env.NODE_ENV = 'test';
  process.env.APP_URL = 'https://quiz.example.test';
  process.env.SMTP_HOST = 'smtp.example.test';
  process.env.SMTP_PORT = '587';
  process.env.SMTP_SECURE = 'false';
  process.env.SMTP_USER = 'sender@example.test';
  process.env.SMTP_PASSWORD = 'test-only-password';
  nodemailer.createTransport = () => ({
    async sendMail(message) {
      sentMessage = message;
      return { accepted: [message.to], rejected: [] };
    }
  });
  pool.execute = async (sql) => {
    if (sql.includes('FROM class_subjects cs') && sql.includes('class_subject_teachers')) return [[{ 1: 1 }]];
    if (sql.includes('FROM classes c JOIN schools s')) {
      return [[{
        id: 'class-1',
        name: 'Class 1',
        subject: 'English',
        school_name: 'School'
      }]];
    }
    throw new Error(`Unexpected pool query in class-email-invitations test: ${sql}`);
  };
  const connection = {
    async beginTransaction() {},
    async commit() {},
    async rollback() {},
    release() {},
    async execute() { return [{ affectedRows: 1 }]; }
  };
  pool.getConnection = async () => connection;
  t.after(() => {
    pool.execute = originalExecute;
    pool.getConnection = originalGetConnection;
    nodemailer.createTransport = originalCreateTransport;
    for (const key of envKeys) {
      if (originalEnv[key] === undefined) delete process.env[key];
      else process.env[key] = originalEnv[key];
    }
  });

  const app = express();
  app.use(express.json());
  app.use((req, res, next) => {
    req.session = { account: { id: 'teacher-1', schoolId: 'school-1' } };
    req.authenticatedUser = { id: 'teacher-1', role: 'teacher', schoolId: 'school-1' };
    next();
  });
  app.use('/api/classes', classRoutes);
  app.use((error, req, res, next) => {
    res.status(error.status || 500).json({ error: error.message });
  });

  const server = app.listen(0);
  t.after(() => new Promise((resolve) => server.close(resolve)));
  await new Promise((resolve) => server.once('listening', resolve));
  const response = await fetch(`http://127.0.0.1:${server.address().port}/api/classes/class-1/email-invitations`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ emails: ['student@example.test'] })
  });

  assert.equal(response.status, 201);
  const body = await response.json();
  assert.equal(body.invitations[0].status, 'sent');
  assert.match(body.invitations[0].inviteUrl, /^https:\/\/quiz\.example\.test\/join-class\.html\?token=/);
  assert.equal(sentMessage.to, 'student@example.test');
});
