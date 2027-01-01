const { Router } = require('express');
const { pool } = require('../db');
const { asyncRoute, requireRole } = require('../middleware');
const { createNotifications, notifyWithoutBlocking } = require('../domain/notifications');

const router = Router();
router.use(requireRole('student', 'teacher', 'admin'));

router.get('/', asyncRoute(async (req, res) => {
  const user = req.authenticatedUser;
  if (user.role === 'student') {
    const [upcomingQuizzes] = await pool.execute(
      `SELECT q.id, q.title, q.start_at
         FROM quizzes q
         JOIN classes c ON c.id = q.class_id AND c.school_id = q.school_id AND c.status = 'active'
         JOIN class_memberships cm ON cm.class_id = q.class_id
                                  AND cm.user_id = ? AND cm.member_role = 'student'
         JOIN school_memberships sm ON sm.user_id = cm.user_id
                                   AND sm.school_id = q.school_id AND sm.status = 'active'
        WHERE q.school_id = ? AND q.status IN ('upcoming', 'available')
          AND q.start_at > UTC_TIMESTAMP()
          AND q.start_at <= DATE_ADD(UTC_TIMESTAMP(), INTERVAL 24 HOUR)`,
      [req.session.account.id, user.schoolId]
    );
    for (const quiz of upcomingQuizzes) {
      await notifyWithoutBlocking('upcoming quiz', () => createNotifications(pool, {
        schoolId: user.schoolId,
        userIds: [req.session.account.id],
        type: 'exam_reminder',
        title: 'A quiz opens soon',
        body: `${quiz.title} starts within the next 24 hours.`,
        dedupeKey: `exam-reminder:${quiz.id}:${req.session.account.id}`
      }));
    }
  }
  const [notifications] = await pool.execute(
    `SELECT id, type, title, body, read_at, created_at
       FROM user_notifications
      WHERE user_id = ? AND school_id = ?
      ORDER BY created_at DESC
      LIMIT 100`,
    [req.session.account.id, user.schoolId]
  );
  res.json({ notifications });
}));

router.post('/read', asyncRoute(async (req, res) => {
  await pool.execute(
    `UPDATE user_notifications
        SET read_at = UTC_TIMESTAMP()
      WHERE user_id = ? AND school_id = ? AND read_at IS NULL`,
    [req.session.account.id, req.authenticatedUser.schoolId]
  );
  res.json({ ok: true });
}));

module.exports = router;
