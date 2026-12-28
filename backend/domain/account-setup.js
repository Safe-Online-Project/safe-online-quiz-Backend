const { createHash, randomBytes, randomUUID } = require('node:crypto');

function getAppBaseUrl() {
  return process.env.APP_URL || 'http://localhost:5501';
}

function setupUrl(token) {
  const link = new URL('/auth/set-new-password.html', getAppBaseUrl());
  link.searchParams.set('setup', token);
  return link.href;
}

async function createSetupLink(connection, userId, adminId) {
  const token = randomBytes(32).toString('base64url');
  await connection.execute(
    'UPDATE account_setup_tokens SET used_at = UTC_TIMESTAMP() WHERE user_id = ? AND used_at IS NULL',
    [userId]
  );
  await connection.execute(
    `INSERT INTO account_setup_tokens (id, user_id, token_hash, created_by, expires_at)
     VALUES (?, ?, ?, ?, DATE_ADD(UTC_TIMESTAMP(), INTERVAL 7 DAY))`,
    [randomUUID(), userId, createHash('sha256').update(token).digest('hex'), adminId]
  );
  return setupUrl(token);
}

module.exports = { createSetupLink, getAppBaseUrl };