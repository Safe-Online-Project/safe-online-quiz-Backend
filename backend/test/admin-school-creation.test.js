const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const adminRoutes = require('../routes/admin');

test('school administrators cannot create schools through admin routes', async (t) => {
  const app = express();
  app.use(express.json());
  app.use((req, res, next) => {
    req.session = { account: { id: 'school-admin' } };
    req.authenticatedUser = { id: 'school-admin', role: 'admin' };
    next();
  });
  app.use('/api/admin', adminRoutes);
  app.use((req, res) => res.status(404).json({ error: 'Not found.' }));

  const server = app.listen(0);
  t.after(() => new Promise((resolve) => server.close(resolve)));
  await new Promise((resolve) => server.once('listening', resolve));
  const address = server.address();
  const response = await fetch(`http://127.0.0.1:${address.port}/api/admin/schools`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Unauthorized School' })
  });

  assert.equal(response.status, 404);
  assert.deepEqual(await response.json(), { error: 'Not found.' });
});
