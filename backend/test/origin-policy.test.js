const test = require('node:test');
const assert = require('node:assert/strict');
const { isAllowedOrigin } = require('../origin-policy');

test('allows same-origin requests and the configured local frontend origins', (t) => {
  const originalNodeEnv = process.env.NODE_ENV;
  const originalCorsOrigins = process.env.CORS_ORIGINS;
  delete process.env.CORS_ORIGINS;
  process.env.NODE_ENV = 'development';
  t.after(() => {
    if (originalNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = originalNodeEnv;
    if (originalCorsOrigins === undefined) delete process.env.CORS_ORIGINS;
    else process.env.CORS_ORIGINS = originalCorsOrigins;
  });

  assert.equal(isAllowedOrigin('http://localhost:3000', 'http://localhost:3000'), true);
  assert.equal(isAllowedOrigin('http://localhost:5501', 'http://localhost:3000'), true);
  assert.equal(isAllowedOrigin('http://127.0.0.1:5501', 'http://localhost:3000'), true);
  assert.equal(isAllowedOrigin('http://localhost:5500', 'http://localhost:3000'), false);
});

test('requires an explicit allowlist for cross-origin production requests', (t) => {
  const originalNodeEnv = process.env.NODE_ENV;
  const originalCorsOrigins = process.env.CORS_ORIGINS;
  process.env.NODE_ENV = 'production';
  delete process.env.CORS_ORIGINS;
  t.after(() => {
    if (originalNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = originalNodeEnv;
    if (originalCorsOrigins === undefined) delete process.env.CORS_ORIGINS;
    else process.env.CORS_ORIGINS = originalCorsOrigins;
  });

  assert.equal(isAllowedOrigin('http://localhost:5501', 'http://localhost:3000'), false);
  process.env.CORS_ORIGINS = 'https://quiz.example.com, https://school.example.com';
  assert.equal(isAllowedOrigin('https://school.example.com', 'https://api.example.com'), true);
  assert.equal(isAllowedOrigin('https://other.example.com', 'https://api.example.com'), false);
});
