const test = require('node:test');
const assert = require('node:assert/strict');
const { effectiveRole } = require('../domain/platform-owner');

test('platform owner authorization remains global and separate from school roles', () => {
  assert.equal(effectiveRole('admin', true), 'platform_admin');
  assert.equal(effectiveRole('teacher', true), 'platform_admin');
  assert.equal(effectiveRole(null, true), 'platform_admin');
  assert.equal(effectiveRole('admin', false), 'admin');
  assert.equal(effectiveRole('teacher', false), 'teacher');
});
