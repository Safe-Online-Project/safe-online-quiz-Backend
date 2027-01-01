const { Router } = require('express');
const { randomUUID } = require('node:crypto');
const { pool } = require('../db');
const { HttpError, asyncRoute, requireRole } = require('../middleware');
const { requiredText } = require('../validation');
const { createNotifications, notifyWithoutBlocking } = require('../domain/notifications');

const router = Router();
router.use(requireRole('student', 'teacher', 'admin'));

router.get('/', asyncRoute(async (req, res) => {
  const [announcements] = await pool.execute(
    `SELECT a.id, a.title, a.body, a.created_at, u.name AS author_name
       FROM announcements a
       JOIN users u ON u.id = a.created_by
      WHERE a.school_id = ?
      ORDER BY a.created_at DESC
      LIMIT 100`,
    [req.authenticatedUser.schoolId]
  );
  res.json({ announcements });
}));

router.post('/', requireRole('admin', 'teacher'), asyncRoute(async (req, res) => {
  const title = String(req.body.title || '').trim();
  const body = String(req.body.body || '').trim();
  const titleError = requiredText(title, 'Announcement title', 180);
  const bodyError = requiredText(body, 'Announcement message', 10000);
  if (titleError) throw new HttpError(400, titleError);
  if (bodyError) throw new HttpError(400, bodyError);
  const id = randomUUID();
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    await connection.execute(
      'INSERT INTO announcements (id, school_id, created_by, title, body) VALUES (?, ?, ?, ?, ?)',
      [id, req.authenticatedUser.schoolId, req.session.account.id, title, body]
    );
    await connection.commit();
    await notifyWithoutBlocking('announcement', async () => {
      const [members] = await connection.execute(
        `SELECT user_id FROM school_memberships
          WHERE school_id = ? AND status = 'active' AND user_id != ?`,
        [req.authenticatedUser.schoolId, req.session.account.id]
      );
      await createNotifications(connection, {
        schoolId: req.authenticatedUser.schoolId,
        userIds: members.map((member) => member.user_id),
        type: 'announcement',
        title,
        body,
        dedupeKey: `announcement:${id}`
      });
    });
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
  res.status(201).json({
    announcement: {
      id,
      title,
      body,
      author_name: req.authenticatedUser.name,
      created_at: new Date().toISOString()
    }
  });
}));

module.exports = router;