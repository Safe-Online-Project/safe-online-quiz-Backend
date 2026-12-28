const test = require('node:test');
const assert = require('node:assert/strict');
const { createSetupLink } = require('../domain/account-setup');

test('setup links default to the local frontend origin', async (t) => {
  const previousAppUrl = process.env.APP_URL;
  delete process.env.APP_URL;
  t.after(() => {
    if (previousAppUrl === undefined) delete process.env.APP_URL;
    else process.env.APP_URL = previousAppUrl;
  });

  const connection = { execute: async () => [[]] };
  const setupUrl = new URL(await createSetupLink(connection, 'user-1', 'admin-1'));

  assert.equal(setupUrl.origin, 'http://localhost:5501');
  assert.equal(setupUrl.pathname, '/auth/set-new-password.html');
  assert.ok(setupUrl.searchParams.get('setup'));
});
