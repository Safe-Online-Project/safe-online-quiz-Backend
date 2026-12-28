const { Router } = require('express');
const { randomUUID } = require('node:crypto');
const { pool } = require('../db');
const { HttpError, asyncRoute, requireRole } = require('../middleware');
const { createSetupLink } = require('../domain/account-setup');
const { isValidEmail, normalizeEmail, requiredText } = require('../validation');

const router = Router();

router.use(requireRole('platform_admin'));

async function addSchoolAdmin(connection, schoolId, name, email, grantedBy) {
  const [users] = await connection.execute(
    'SELECT id, name, email, status, password_hash FROM users WHERE email = ? LIMIT 1 FOR UPDATE',
    [email]
  );
  let user = users[0];
  if (user?.status === 'inactive') {
    throw new HttpError(409, 'This account is inactive. Activate it before assigning a school administrator.');
  }

  if (user) {
    const [memberships] = await connection.execute(
      'SELECT role, status FROM school_memberships WHERE school_id = ? AND user_id = ? LIMIT 1 FOR UPDATE',
      [schoolId, user.id]
    );
    if (memberships.length && memberships[0].role !== 'admin') {
      throw new HttpError(409, 'This account already has a different role in this school.');
    }
    if (memberships.length && memberships[0].status === 'active') {
      throw new HttpError(409, 'This account is already an active administrator of this school.');
    }
  } else {
    user = {
      id: randomUUID(),
      name,
      email,
      status: 'pending_setup',
      password_hash: null
    };
    await connection.execute(
      'INSERT INTO users (id, name, email, role, status) VALUES (?, ?, ?, ?, ?)',
      [user.id, user.name, user.email, 'admin', 'pending_setup']
    );
  }

  await connection.execute(
    `INSERT INTO school_memberships (school_id, user_id, role, status)
     VALUES (?, ?, 'admin', 'active')
     ON DUPLICATE KEY UPDATE role = 'admin', status = 'active'`,
    [schoolId, user.id]
  );

  const setupUrl = user.status === 'pending_setup' || !user.password_hash
    ? await createSetupLink(connection, user.id, grantedBy)
    : null;

  return {
    id: user.id,
    name: user.name,
    email: user.email,
    status: user.status,
    setupUrl
  };
}

router.get('/schools', asyncRoute(async (req, res) => {
  const [schools] = await pool.execute(
    `SELECT s.id, s.name, s.slug, s.created_at,
            (SELECT COUNT(*)
               FROM school_memberships sm
              WHERE sm.school_id = s.id AND sm.role = 'admin' AND sm.status = 'active') AS admin_count
       FROM schools s
      ORDER BY s.created_at DESC, s.name
      LIMIT 1000`
  );
  if (!schools.length) return res.json({ schools: [] });

  const [admins] = await pool.query(
    `SELECT sm.school_id, u.id, u.name, u.email, u.status
       FROM school_memberships sm
       JOIN users u ON u.id = sm.user_id
      WHERE sm.school_id IN (${schools.map(() => '?').join(',')})
        AND sm.role = 'admin' AND sm.status = 'active'
      ORDER BY u.name`,
    schools.map((school) => school.id)
  );
  const adminsBySchool = new Map(schools.map((school) => [school.id, []]));
  for (const admin of admins) adminsBySchool.get(admin.school_id)?.push(admin);
  res.json({
    schools: schools.map((school) => ({
      ...school,
      adminCount: Number(school.admin_count),
      admins: adminsBySchool.get(school.id) || []
    }))
  });
}));

router.post('/schools', asyncRoute(async (req, res) => {
  const name = String(req.body.name || '').trim();
  const administratorName = String(req.body.administratorName || '').trim();
  const administratorEmail = normalizeEmail(req.body.administratorEmail);
  const nameError = requiredText(name, 'School name', 160);
  const administratorNameError = requiredText(administratorName, 'Administrator name', 120);
  if (nameError) throw new HttpError(400, nameError);
  if (administratorNameError) throw new HttpError(400, administratorNameError);
  if (!isValidEmail(administratorEmail)) throw new HttpError(400, 'Enter a valid administrator email address.');

  const schoolId = randomUUID();
  const baseSlug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 150) || 'school';
  const slug = `${baseSlug}-${schoolId.slice(0, 8)}`;
  const connection = await pool.getConnection();
  let administrator;
  try {
    await connection.beginTransaction();
    await connection.execute(
      'INSERT INTO schools (id, name, slug) VALUES (?, ?, ?)',
      [schoolId, name, slug]
    );
    administrator = await addSchoolAdmin(
      connection,
      schoolId,
      administratorName,
      administratorEmail,
      req.session.account.id
    );
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }

  res.status(201).json({
    school: { id: schoolId, name, slug },
    administrator
  });
}));

router.patch('/schools/:schoolId', asyncRoute(async (req, res) => {
  const name = String(req.body.name || '').trim();
  const nameError = requiredText(name, 'School name', 160);
  if (nameError) throw new HttpError(400, nameError);
  const [schools] = await pool.execute('SELECT id FROM schools WHERE id = ? LIMIT 1', [req.params.schoolId]);
  if (!schools.length) throw new HttpError(404, 'School not found.');
  await pool.execute(
    'UPDATE schools SET name = ? WHERE id = ?',
    [name, req.params.schoolId]
  );
  res.json({ school: { id: req.params.schoolId, name } });
}));

router.post('/schools/:schoolId/admins', asyncRoute(async (req, res) => {
  const administratorName = String(req.body.name || '').trim();
  const administratorEmail = normalizeEmail(req.body.email);
  const nameError = requiredText(administratorName, 'Administrator name', 120);
  if (nameError) throw new HttpError(400, nameError);
  if (!isValidEmail(administratorEmail)) throw new HttpError(400, 'Enter a valid administrator email address.');

  const connection = await pool.getConnection();
  let administrator;
  try {
    await connection.beginTransaction();
    const [schools] = await connection.execute(
      'SELECT id FROM schools WHERE id = ? LIMIT 1 FOR UPDATE',
      [req.params.schoolId]
    );
    if (!schools.length) throw new HttpError(404, 'School not found.');
    administrator = await addSchoolAdmin(
      connection,
      req.params.schoolId,
      administratorName,
      administratorEmail,
      req.session.account.id
    );
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }

  res.status(201).json({ administrator });
}));

router.post('/schools/:schoolId/admins/:userId/setup-link', asyncRoute(async (req, res) => {
  const connection = await pool.getConnection();
  let setupUrl;
  try {
    await connection.beginTransaction();
    const [users] = await connection.execute(
      `SELECT u.id, u.status, u.password_hash
         FROM users u
         JOIN school_memberships sm ON sm.user_id = u.id
        WHERE u.id = ? AND sm.school_id = ? AND sm.role = 'admin' AND sm.status = 'active'
        LIMIT 1 FOR UPDATE`,
      [req.params.userId, req.params.schoolId]
    );
    const user = users[0];
    if (!user) throw new HttpError(404, 'School administrator not found.');
    if (user.status !== 'pending_setup' && user.password_hash) {
      throw new HttpError(409, 'This administrator already has a password and can sign in directly.');
    }
    setupUrl = await createSetupLink(connection, user.id, req.session.account.id);
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
  res.json({ setupUrl });
}));

router.delete('/schools/:schoolId/admins/:userId', asyncRoute(async (req, res) => {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [schools] = await connection.execute(
      'SELECT id FROM schools WHERE id = ? LIMIT 1 FOR UPDATE',
      [req.params.schoolId]
    );
    if (!schools.length) throw new HttpError(404, 'School not found.');
    const [admins] = await connection.execute(
      `SELECT user_id FROM school_memberships
        WHERE school_id = ? AND role = 'admin' AND status = 'active'
        FOR UPDATE`,
      [req.params.schoolId]
    );
    if (!admins.some((admin) => admin.user_id === req.params.userId)) {
      throw new HttpError(404, 'Active school administrator not found.');
    }
    if (admins.length <= 1) {
      throw new HttpError(409, 'A school must keep at least one active administrator.');
    }
    await connection.execute(
      `UPDATE school_memberships
          SET status = 'inactive'
        WHERE school_id = ? AND user_id = ? AND role = 'admin'`,
      [req.params.schoolId, req.params.userId]
    );
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
  res.json({ ok: true });
}));

module.exports = router;
