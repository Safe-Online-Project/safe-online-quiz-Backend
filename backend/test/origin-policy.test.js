const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const { isAllowedOrigin } = require('../origin-policy');
const { csrfProtection } = require('../middleware');

test('allows only configured or same-origin requests', () => {
  const original = {
    nodeEnv: process.env.NODE_ENV,
    corsOrigins: process.env.CORS_ORIGINS
  };

  try {
    process.env.NODE_ENV = 'development';
    delete process.env.CORS_ORIGINS;
    assert.equal(isAllowedOrigin('http://127.0.0.1:5501', 'http://127.0.0.1:3000'), true);
    assert.equal(isAllowedOrigin('http://localhost:5501', 'http://127.0.0.1:3000'), true);

    process.env.CORS_ORIGINS = 'http://127.0.0.1:5501';
    assert.equal(isAllowedOrigin('http://127.0.0.1:5501', 'http://127.0.0.1:3000'), true);
    assert.equal(isAllowedOrigin('http://localhost:5501', 'http://127.0.0.1:3000'), false);

    process.env.NODE_ENV = 'production';
    delete process.env.CORS_ORIGINS;
    assert.equal(isAllowedOrigin('https://api.example.test', 'https://api.example.test'), true);
    assert.equal(isAllowedOrigin('http://127.0.0.1:5501', 'https://api.example.test'), false);
  } finally {
    if (original.nodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = original.nodeEnv;
    if (original.corsOrigins === undefined) delete process.env.CORS_ORIGINS;
    else process.env.CORS_ORIGINS = original.corsOrigins;
  }
});

test('CSRF protection accepts a Frontend proxy origin only with its session token', async (t) => {
  const original = process.env.CORS_ORIGINS;
  process.env.CORS_ORIGINS = 'http://127.0.0.1:5501,http://localhost:5501';
  t.after(() => {
    if (original === undefined) delete process.env.CORS_ORIGINS;
    else process.env.CORS_ORIGINS = original;
  });

  const app = express();
  app.use((req, res, next) => {
    req.session = { csrfToken: 'session-token' };
    next();
  });
  app.post('/api/write', csrfProtection, (req, res) => res.json({ ok: true }));
  app.use((error, req, res, next) => res.status(error.status || 500).json({ error: error.message }));

  const server = app.listen(0);
  t.after(() => new Promise((resolve) => server.close(resolve)));
  await new Promise((resolve) => server.once('listening', resolve));
  const url = `http://127.0.0.1:${server.address().port}/api/write`;
  const headers = { 'X-CSRF-Token': 'session-token', Origin: 'http://127.0.0.1:5501' };

  const allowed = await fetch(url, { method: 'POST', headers });
  assert.equal(allowed.status, 200);
  assert.deepEqual(await allowed.json(), { ok: true });

  const rejectedOrigin = await fetch(url, {
    method: 'POST',
    headers: { ...headers, Origin: 'http://untrusted.example' }
  });
  assert.equal(rejectedOrigin.status, 403);

  const rejectedToken = await fetch(url, {
    method: 'POST',
    headers: { Origin: 'http://127.0.0.1:5501', 'X-CSRF-Token': 'wrong-token' }
  });
  assert.equal(rejectedToken.status, 403);
});
