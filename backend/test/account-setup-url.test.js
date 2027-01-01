const test = require('node:test');
const assert = require('node:assert/strict');
const { createSetupLink, getFrontendBaseUrl } = require('../domain/account-setup');

test('account setup links use the configured frontend origin and safe local fallback', async () => {
  const original = {
    appUrl: process.env.APP_URL,
    nodeEnv: process.env.NODE_ENV
  };
  try {
    process.env.NODE_ENV = 'development';
    process.env.APP_URL = 'http://localhost:5501';
    assert.equal(getFrontendBaseUrl(), 'http://localhost:5501');

    delete process.env.APP_URL;
    assert.equal(getFrontendBaseUrl(), 'http://127.0.0.1:5501');

    const url = await createSetupLink({ execute: async () => [] }, 'user-1', 'admin-1');
    const parsed = new URL(url);
    assert.equal(parsed.origin, 'http://127.0.0.1:5501');
    assert.equal(parsed.pathname, '/auth/set-new-password.html');
    assert.ok(parsed.searchParams.get('setup'));
  } finally {
    if (original.appUrl === undefined) delete process.env.APP_URL;
    else process.env.APP_URL = original.appUrl;
    if (original.nodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = original.nodeEnv;
  }
});

test('production setup links require a valid HTTPS frontend origin', () => {
  const original = {
    appUrl: process.env.APP_URL,
    nodeEnv: process.env.NODE_ENV
  };
  try {
    process.env.NODE_ENV = 'production';
    delete process.env.APP_URL;
    assert.throws(() => getFrontendBaseUrl(), /APP_URL must be set/);

    process.env.APP_URL = 'http://quiz.example.test';
    assert.throws(() => getFrontendBaseUrl(), /must use HTTPS/);

    process.env.APP_URL = 'https://quiz.example.test';
    assert.equal(getFrontendBaseUrl(), 'https://quiz.example.test');
    process.env.APP_URL = 'https://quiz.example.test/app';
    assert.throws(() => getFrontendBaseUrl(), /without credentials, path/);
  } finally {
    if (original.appUrl === undefined) delete process.env.APP_URL;
    else process.env.APP_URL = original.appUrl;
    if (original.nodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = original.nodeEnv;
  }
});
