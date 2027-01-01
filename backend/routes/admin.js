
const { Router } = require('express');
const { randomUUID } = require('node:crypto');
const { pool } = require('../db');
const { HttpError, asyncRoute, requireRole } = require('../middleware');
const { isValidEmail, normalizeEmail, requiredText } = require('../validation');
const { groupClassSubjectRows, normalizeSubjectName } = require('../domain/class-subjects');
const { createSetupLink } = require('../domain/account-setup');
const { notifySchoolAdmins, notifyWithoutBlocking } = require('../domain/notifications');

const router = Router();

router.use(requireRole('admin'));

router.get('/users', asyncRoute(async (req, res) => {
  const [users] = await pool.execute(
    `SELECT u.id, u.name, u.email, sm.role,
            CASE WHEN u.status != 'active' THEN u.status ELSE sm.status END AS status,
            u.created_at,
            CASE WHEN sm.role = 'teacher' THEN
              COALESCE((
                SELECT GROUP_CONCAT(DISTINCT tc.name ORDER BY tc.name SEPARATOR ', ')
                  FROM class_subject_teachers cst
                  JOIN class_subjects cs ON cs.id = cst.class_subject_id
                  JOIN classes tc ON tc.id = cs.class_id
                 WHERE cst.teacher_id = u.id AND cst.status = 'active'
                   AND tc.school_id = sm.school_id
              ), '—')
            ELSE COALESCE((
                SELECT GROUP_CONCAT(DISTINCT sc.name ORDER BY sc.name SEPARATOR ', ')
                  FROM class_memberships cm
                  JOIN classes sc ON sc.id = cm.class_id
                 WHERE cm.user_id = u.id AND cm.member_role = 'student'
                   AND sc.school_id = sm.school_id
              ), '—')
            END AS className
       FROM users u
       JOIN school_memberships sm ON sm.user_id = u.id AND sm.school_id = ?
      ORDER BY u.created_at DESC
      LIMIT 500`,
    [req.authenticatedUser.schoolId]
  );
  res.json({ users });
}));

router.get('/classes/:classId/subjects', asyncRoute(async (req, res) => {
  const [classes] = await pool.execute(
    'SELECT id, name FROM classes WHERE id = ? AND school_id = ? LIMIT 1',
    [req.params.classId, req.authenticatedUser.schoolId]
  );
  if (!classes.length) throw new HttpError(404, 'Class not found.');
  const [rows] = await pool.execute(
    `SELECT cs.id, cs.class_id, cs.subject_name,
            cst.teacher_id, u.name AS teacher_name, u.email AS teacher_email,
            cst.status AS assignment_status
       FROM class_subjects cs
       LEFT JOIN class_subject_teachers cst ON cst.class_subject_id = cs.id
       LEFT JOIN users u ON u.id = cst.teacher_id
      WHERE cs.class_id = ?
      ORDER BY cs.subject_name, u.name`,
    [req.params.classId]
  );
  res.json({ class: classes[0], subjects: groupClassSubjectRows(rows) });
}));
router.post('/classes/:classId/subjects', asyncRoute(async (req, res) => {
  if (!Array.isArray(req.body.assignments) || req.body.assignments.length < 1 || req.body.assignments.length > 100) {
    throw new HttpError(400, 'Provide between 1 and 100 teacher-subject assignments.');
  }
  const assignments = req.body.assignments.map((item) => ({
    teacherId: String(item?.teacherId || '').trim(),
    subjectName: normalizeSubjectName(item?.subjectName)
  }));
  if (assignments.some((item) => !item.teacherId)) {
    throw new HttpError(400, 'Choose a teacher for every subject assignment.');
  }

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [classes] = await connection.execute(
      'SELECT id FROM classes WHERE id = ? AND school_id = ? AND status = ? FOR UPDATE',
      [req.params.classId, req.authenticatedUser.schoolId, 'active']
    );
    if (!classes.length) throw new HttpError(404, 'Active class not found.');

    const teacherIds = [...new Set(assignments.map((item) => item.teacherId))];
    const [teachers] = await connection.query(
      `SELECT u.id
         FROM users u
         JOIN school_memberships sm ON sm.user_id = u.id
        WHERE u.id IN (${teacherIds.map(() => '?').join(',')})
          AND u.status IN ('active', 'pending_setup')
          AND sm.school_id = ? AND sm.role = 'teacher' AND sm.status = 'active'`,
      [...teacherIds, req.authenticatedUser.schoolId]
    );
    const eligibleTeacherIds = new Set(teachers.map((teacher) => teacher.id));
    if (teacherIds.some((id) => !eligibleTeacherIds.has(id))) {
      throw new HttpError(400, 'Choose an active teacher in this school for every assignment.');
    }

    for (const assignment of assignments) {
      await connection.execute(
        `INSERT INTO class_subjects (id, class_id, subject_name)
         VALUES (?, ?, ?)
         ON DUPLICATE KEY UPDATE subject_name = VALUES(subject_name)`,
        [randomUUID(), req.params.classId, assignment.subjectName]
      );
      const [subjects] = await connection.execute(
        'SELECT id FROM class_subjects WHERE class_id = ? AND subject_name = ? LIMIT 1',
        [req.params.classId, assignment.subjectName]
      );
      await connection.execute(
        `INSERT INTO class_subject_teachers (class_subject_id, teacher_id, status, assigned_by)
         VALUES (?, ?, 'active', ?)
         ON DUPLICATE KEY UPDATE status = 'active', assigned_by = VALUES(assigned_by)`,
        [subjects[0].id, assignment.teacherId, req.session.account.id]
      );
    }
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }

  res.status(201).json({ ok: true, classId: req.params.classId, assignments });
}));

router.delete('/classes/:classId/subjects/:classSubjectId/teachers/:teacherId', asyncRoute(async (req, res) => {
  const [rows] = await pool.execute(
    `SELECT cst.status
       FROM class_subject_teachers cst
       JOIN class_subjects cs ON cs.id = cst.class_subject_id
       JOIN classes c ON c.id = cs.class_id
      WHERE cst.class_subject_id = ? AND cst.teacher_id = ?
        AND cs.class_id = ? AND c.school_id = ?
      LIMIT 1`,
    [req.params.classSubjectId, req.params.teacherId, req.params.classId, req.authenticatedUser.schoolId]
  );
  if (!rows.length) throw new HttpError(404, 'Teacher assignment not found.');
  await pool.execute(
    `UPDATE class_subject_teachers
        SET status = 'inactive'
      WHERE class_subject_id = ? AND teacher_id = ?`,
    [req.params.classSubjectId, req.params.teacherId]
  );
  res.json({ ok: true });
}));

router.post('/memberships', asyncRoute(async (req, res) => {
  const email = normalizeEmail(req.body.email);
  const role = String(req.body.role || '').toLowerCase();
  if (!isValidEmail(email)) throw new HttpError(400, 'Enter a valid email address.');
  if (!['student', 'teacher', 'admin'].includes(role)) throw new HttpError(400, 'Choose a valid school role.');
  const [users] = await pool.execute('SELECT id FROM users WHERE email = ? LIMIT 1', [email]);
  if (!users.length) throw new HttpError(404, 'Create this account first, then add it to the school.');
  if (users[0].id === req.session.account.id) throw new HttpError(400, 'You cannot change your own school role here.');
  await pool.execute(
    `INSERT INTO school_memberships (school_id, user_id, role) VALUES (?, ?, ?)
     ON DUPLICATE KEY UPDATE role = VALUES(role), status = 'active'`,
    [req.authenticatedUser.schoolId, users[0].id, role]
  );
  res.status(201).json({ userId: users[0].id, email, role });
}));

async function createInvitedAccount(req, res, requestedRole) {
  const name = String(req.body.name || '').trim();
  const email = normalizeEmail(req.body.email);
  const nameError = requiredText(name, 'Name', 120);
  if (nameError) throw new HttpError(400, nameError);
  if (!['student', 'teacher'].includes(requestedRole)) throw new HttpError(400, 'Choose a student or teacher role.');
  if (!isValidEmail(email)) throw new HttpError(400, 'Enter a valid email address.');
  const classId = String(req.body.classId || '');
  if (requestedRole === 'student' && !classId) throw new HttpError(400, 'Choose a class for the student account.');
  if (requestedRole === 'teacher' && classId) {
    throw new HttpError(400, 'Assign teachers to class subjects after creating their account.');
  }
  let className = '—';

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [existing] = await connection.execute('SELECT id FROM users WHERE email = ? LIMIT 1', [email]);
    if (existing.length) throw new HttpError(409, 'An account with this email already exists.');
    if (classId) {
      const [classes] = await connection.execute(
        'SELECT id, name FROM classes WHERE id = ? AND school_id = ? AND status = ? LIMIT 1',
        [classId, req.authenticatedUser.schoolId, 'active']
      );
      if (!classes.length) throw new HttpError(400, 'Choose an active class.');
      className = classes[0].name;
    }

    const teacherId = randomUUID();
    await connection.execute(
      'INSERT INTO users (id, name, email, role, status) VALUES (?, ?, ?, ?, ?)',
      [teacherId, name, email, requestedRole, 'pending_setup']
    );
    await connection.execute(
      'INSERT INTO school_memberships (school_id, user_id, role) VALUES (?, ?, ?)',
      [req.authenticatedUser.schoolId, teacherId, requestedRole]
    );
    if (classId) {
      await connection.execute(
        'INSERT INTO class_memberships (class_id, user_id, member_role) VALUES (?, ?, ?)',
        [classId, teacherId, requestedRole]
      );
    }
    const invitationUrl = await createSetupLink(connection, teacherId, req.session.account.id);
    await connection.execute(
      'INSERT INTO activity_logs (user_id, action, details) VALUES (?, ?, ?)',
      [req.session.account.id, `${requestedRole}_invited`, JSON.stringify({ accountId: teacherId, email })]
    );
    await connection.commit();
    await notifyWithoutBlocking('account invitation', () => notifySchoolAdmins(
      connection,
      req.authenticatedUser.schoolId,
      req.session.account.id,
      {
        title: 'A new account was invited',
        body: `${name} was invited as a ${requestedRole}.`,
        dedupeKey: `workspace-account-invited:${teacherId}`
      }
    ));
    res.status(201).json({
      user: { id: teacherId, name, email, role: requestedRole, status: 'pending_setup', className },
      setupUrl: invitationUrl,
      expiresInDays: 7
    });
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}
router.post('/users', asyncRoute(async (req, res) => {
  await createInvitedAccount(req, res, String(req.body.role || '').toLowerCase());
}));

router.post('/teachers', asyncRoute(async (req, res) => {
  await createInvitedAccount(req, res, 'teacher');
}));

router.post('/users/:id/setup-link', asyncRoute(async (req, res) => {
  const [users] = await pool.execute(
    `SELECT u.id, u.name, u.email, sm.role, u.status
       FROM users u JOIN school_memberships sm ON sm.user_id = u.id
      WHERE u.id = ? AND sm.school_id = ? AND sm.status = 'active' LIMIT 1`,
    [req.params.id, req.authenticatedUser.schoolId]
  );
  const teacher = users[0];
  if (!teacher || !['student', 'teacher'].includes(teacher.role)) throw new HttpError(404, 'User account not found.');
  if (teacher.status === 'inactive') throw new HttpError(409, 'Activate this account before creating a setup link.');

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const link = await createSetupLink(connection, teacher.id, req.session.account.id);
    await connection.execute(
      'INSERT INTO activity_logs (user_id, action, details) VALUES (?, ?, ?)',
      [req.session.account.id, 'teacher_setup_link_created', JSON.stringify({ teacherId: teacher.id })]
    );
    await connection.commit();
    res.status(201).json({ setupUrl: link, expiresInDays: 7 });
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}));

router.patch('/users/:id', asyncRoute(async (req, res) => {
  if (req.params.id === req.session.account.id) throw new HttpError(400, 'You cannot edit your own account here.');
  const name = String(req.body.name || '').trim();
  const email = normalizeEmail(req.body.email);
  const accountRole = String(req.body.role || '').toLowerCase();
  const nameError = requiredText(name, 'Name', 120);
  if (nameError) throw new HttpError(400, nameError);
  if (!isValidEmail(email)) throw new HttpError(400, 'Enter a valid email address.');
  if (!['student', 'teacher'].includes(accountRole)) throw new HttpError(400, 'Choose a student or teacher role.');
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [existingUsers] = await connection.execute(
      `SELECT sm.user_id FROM school_memberships sm
        WHERE sm.user_id = ? AND sm.school_id = ? AND sm.role != ? FOR UPDATE`,
      [req.params.id, req.authenticatedUser.schoolId, 'admin']
    );
    if (!existingUsers.length) throw new HttpError(404, 'User account not found or cannot be changed.');
    const [duplicate] = await connection.execute('SELECT id FROM users WHERE email = ? AND id != ? LIMIT 1', [email, req.params.id]);
    if (duplicate.length) throw new HttpError(409, 'An account with this email already exists.');
    await connection.execute(
      'UPDATE users SET name = ?, email = ? WHERE id = ?',
      [name, email, req.params.id]
    );
    await connection.execute(
      `UPDATE school_memberships SET role = ?
        WHERE school_id = ? AND user_id = ?`,
      [accountRole, req.authenticatedUser.schoolId, req.params.id]
    );
    if (accountRole !== 'teacher') {
      await connection.execute(
        `UPDATE class_subject_teachers cst
           JOIN class_subjects cs ON cs.id = cst.class_subject_id
           JOIN classes c ON c.id = cs.class_id
            SET cst.status = 'inactive'
          WHERE cst.teacher_id = ? AND c.school_id = ?`,
        [req.params.id, req.authenticatedUser.schoolId]
      );
    }
    await connection.execute(
      `UPDATE class_memberships cm JOIN classes c ON c.id = cm.class_id
          SET cm.member_role = ?
        WHERE cm.user_id = ? AND c.school_id = ?`,
      [accountRole, req.params.id, req.authenticatedUser.schoolId]
    );
    await connection.commit();
    await notifyWithoutBlocking('account update', () => notifySchoolAdmins(
      connection,
      req.authenticatedUser.schoolId,
      req.session.account.id,
      {
        title: 'A user account was updated',
        body: `${name}'s account details or role changed.`,
        dedupeKey: `workspace-account-updated:${req.params.id}:${randomUUID()}`
      }
    ));
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
  const [users] = await pool.execute(
    `SELECT u.id, u.name, u.email, sm.role, u.status
    FROM users u JOIN school_memberships sm ON sm.user_id = u.id
      WHERE u.id = ? AND sm.school_id = ? LIMIT 1`,
    [req.params.id, req.authenticatedUser.schoolId]
  );
  res.json({ user: { ...users[0], className: '—' } });
}));

router.patch('/users/:id/status', asyncRoute(async (req, res) => {
  const status = req.body.status;
  if (!['active', 'inactive'].includes(status)) throw new HttpError(400, 'Status must be active or inactive.');
  if (req.params.id === req.session.account.id) throw new HttpError(400, 'You cannot change your own account status.');
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [result] = await connection.execute(
      'UPDATE school_memberships SET status = ? WHERE school_id = ? AND user_id = ? AND role != ?',
      [status, req.authenticatedUser.schoolId, req.params.id, 'admin']
    );
    if (!result.affectedRows) throw new HttpError(404, 'User account not found or cannot be changed.');
    await connection.commit();
    await notifyWithoutBlocking('account status change', () => notifySchoolAdmins(
      connection,
      req.authenticatedUser.schoolId,
      req.session.account.id,
      {
        title: 'A user account status changed',
        body: `An account was marked ${status}.`,
        dedupeKey: `workspace-account-status:${req.params.id}:${randomUUID()}`
      }
    ));
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
  res.json({ ok: true, id: req.params.id, status });
}));

router.delete('/users/:id', asyncRoute(async (req, res) => {
  if (req.params.id === req.session.account.id) throw new HttpError(400, 'You cannot delete your own account.');
  const [membership] = await pool.execute(
    `SELECT sm.role, u.name
       FROM school_memberships sm JOIN users u ON u.id = sm.user_id
      WHERE sm.school_id = ? AND sm.user_id = ? LIMIT 1`,
    [req.authenticatedUser.schoolId, req.params.id]
  );
  if (!membership.length || membership[0].role === 'admin') throw new HttpError(404, 'User account not found or cannot be removed.');
  const [ownedQuizzes] = await pool.execute(
    'SELECT COUNT(*) AS count FROM quizzes WHERE owner_id = ? AND school_id = ?',
    [req.params.id, req.authenticatedUser.schoolId]
  );
  if (Number(ownedQuizzes[0].count)) throw new HttpError(409, 'This account owns quizzes. Delete or transfer those quizzes before deleting the account.');
  const [createdClasses] = await pool.execute(
    'SELECT COUNT(*) AS count FROM classes WHERE created_by = ? AND school_id = ?',
    [req.params.id, req.authenticatedUser.schoolId]
  );
  if (Number(createdClasses[0].count)) throw new HttpError(409, 'This account created classes. Remove those classes before deleting the account.');
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    await connection.execute(
      `UPDATE class_subject_teachers cst
         JOIN class_subjects cs ON cs.id = cst.class_subject_id
         JOIN classes c ON c.id = cs.class_id
          SET cst.status = 'inactive'
        WHERE cst.teacher_id = ? AND c.school_id = ?`,
      [req.params.id, req.authenticatedUser.schoolId]
    );
    await connection.execute(
      `DELETE cm FROM class_memberships cm
         JOIN classes c ON c.id = cm.class_id
        WHERE cm.user_id = ? AND c.school_id = ?`,
      [req.params.id, req.authenticatedUser.schoolId]
    );
    const [result] = await connection.execute(
      'DELETE FROM school_memberships WHERE school_id = ? AND user_id = ? AND role != ?',
      [req.authenticatedUser.schoolId, req.params.id, 'admin']
    );
    if (!result.affectedRows) throw new HttpError(404, 'User account not found or cannot be deleted.');
    await connection.commit();
    await notifyWithoutBlocking('account removal', () => notifySchoolAdmins(
      connection,
      req.authenticatedUser.schoolId,
      req.session.account.id,
      {
        title: 'A user account was removed',
        body: `${membership[0].name}'s account was removed from the school.`,
        dedupeKey: `workspace-account-removed:${req.params.id}:${randomUUID()}`
      }
    ));
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
  res.status(204).end();
}));

module.exports = router;