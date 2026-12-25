require('dotenv').config();
const { pool } = require('../db');
const { isValidEmail, normalizeEmail } = require('../validation');

async function prompt(question) {
  return new Promise((resolve) => {
    process.stdout.write(question);
    process.stdin.resume();
    process.stdin.once('data', (data) => resolve(data.toString().trim()));
  });
}

async function grantPlatformOwner() {
  const email = normalizeEmail(await prompt('Existing active administrator email: '));
  if (!isValidEmail(email)) throw new Error('Enter a valid email address.');

  const [users] = await pool.execute(
    `SELECT u.id, u.status
       FROM users u
      WHERE u.email = ?
      LIMIT 1`,
    [email]
  );
  const user = users[0];
  if (!user || user.status !== 'active') {
    throw new Error('The account must already exist and be active.');
  }
  const [memberships] = await pool.execute(
    `SELECT 1
       FROM school_memberships
      WHERE user_id = ? AND role = 'admin' AND status = 'active'
      LIMIT 1`,
    [user.id]
  );
  if (!memberships.length) {
    throw new Error('The account must be an active school administrator before it can become a platform owner.');
  }

  await pool.execute(
    'INSERT IGNORE INTO platform_admins (user_id, granted_by) VALUES (?, NULL)',
    [user.id]
  );
  console.log(`Platform owner access granted to ${email}. Sign out and sign in again to open the owner dashboard.`);
}

grantPlatformOwner()
  .catch((error) => {
    console.error(`Could not grant platform owner access: ${error.message}`);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
