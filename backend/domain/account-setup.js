const { createHash, randomBytes, randomUUID } = require('node:crypto');

function getFrontendBaseUrl() {
  const configuredUrl = process.env.APP_URL ||
    (process.env.NODE_ENV === 'production' ? '' : 'http://127.0.0.1:5501');
  if (!configuredUrl) {
    throw new Error('APP_URL must be set to the public HTTPS frontend origin in production.');
  }

  let url;
  try {
    url = new URL(configuredUrl);
  } catch {
    throw new Error('APP_URL must be a valid absolute URL.');
  }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password ||
      url.pathname !== '/' || url.search || url.hash) {
    throw new Error('APP_URL must be an origin without credentials, path, query, or fragment.');
  }
  if (process.env.NODE_ENV === 'production' && url.protocol !== 'https:') {
    throw new Error('APP_URL must use HTTPS in production.');
  }
  return url.origin;
}

function setupUrl(token) {
  const link = new URL('/auth/set-new-password.html', getFrontendBaseUrl());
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

module.exports = { createSetupLink, getFrontendBaseUrl };