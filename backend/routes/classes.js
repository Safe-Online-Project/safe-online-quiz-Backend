const { Router } = require('express');
const { createHash, randomBytes, randomUUID } = require('node:crypto');
const { pool } = require('../db');
const { HttpError, asyncRoute, requireAuth, requireRole } = require('../middleware');
const { getAppBaseUrl } = require('../domain/account-setup');
const { requiredText, isValidEmail, normalizeEmail } = require('../validation');
const {
  canManageClass,
  groupClassSubjectRows,
  normalizeSubjectName
} = require('../domain/class-subjects');
const rateLimit = require('express-rate-limit');
const nodemailer = require('nodemailer');

const router = Router();
const inviteRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 8,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many invitation requests. Please try again in 15 minutes.' }
});
const joinRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many class-join attempts. Please try again in 15 minutes.' }
});

function hashCode(value) {
  return createHash('sha256').update(value.trim().toUpperCase()).digest('hex');
}

function invitationMailer() {
  if (!process.env.SMTP_HOST || !process.env.SMTP_USER || !process.env.SMTP_PASSWORD) return null;
  return nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT || 587),
    secure: process.env.SMTP_SECURE === 'true',
    auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASSWORD }
  });
}

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[character]);
}

// Public, read-only invitation preview. The token is never stored in plaintext.
router.get('/invitations/:token', asyncRoute(async (req, res) => {
  const token = String(req.params.token || '');
  if (token.length < 20 || token.length > 200) throw new HttpError(404, 'This class invitation is invalid or expired.');
  const [rows] = await pool.execute(
    `SELECT i.invited_email, i.expires_at, c.name AS class_name,
            COALESCE((SELECT GROUP_CONCAT(cs.subject_name ORDER BY cs.subject_name SEPARATOR ', ')
                        FROM class_subjects cs WHERE cs.class_id = c.id), c.subject, 'No subjects assigned') AS subject,
            s.name AS school_name
       FROM class_email_invitations i
       JOIN classes c ON c.id = i.class_id
       JOIN schools s ON s.id = c.school_id
      WHERE i.token_hash = ? AND i.used_at IS NULL AND i.revoked_at IS NULL
        AND i.expires_at > UTC_TIMESTAMP() AND c.status = 'active'
      LIMIT 1`,
    [createHash('sha256').update(token).digest('hex')]
  );
  if (!rows.length) throw new HttpError(404, 'This class invitation is invalid or expired.');
  res.json({ invitation: {
    email: rows[0].invited_email,
    className: rows[0].class_name,
    subject: rows[0].subject,
    schoolName: rows[0].school_name,
    expiresAt: rows[0].expires_at
  } });
}));

router.use(requireRole('student', 'teacher', 'admin'));

// Create a student record from inside a class and send a one-time join link.
// New students start as pending_setup and become active only after they use
// the invitation link to choose their password. Existing student accounts
// can use the same invitation to sign in and join the class.
router.post('/:id/students', inviteRateLimit, requireRole('admin', 'teacher'), asyncRoute(async (req, res) => {
  const name = String(req.body.name || '').trim();
  const email = normalizeEmail(req.body.email);
  const nameError = requiredText(name, 'Student name', 120);
  if (nameError) throw new HttpError(400, nameError);
  if (!isValidEmail(email)) throw new HttpError(400, 'Enter a valid student email address.');
  if (!(await canManageClass(pool, req.authenticatedUser, req.params.id))) {
    throw new HttpError(403, 'You cannot add students to this class.');
  }

  const [classRows] = await pool.execute(
    `SELECT c.id, c.name,
            COALESCE((SELECT GROUP_CONCAT(cs.subject_name ORDER BY cs.subject_name SEPARATOR ', ')
                        FROM class_subjects cs WHERE cs.class_id = c.id), c.subject, 'No subjects assigned') AS subject,
            c.school_id, s.name AS school_name
       FROM classes c JOIN schools s ON s.id = c.school_id
      WHERE c.id = ? AND c.school_id = ? AND c.status = 'active' LIMIT 1`,
    [req.params.id, req.authenticatedUser.schoolId]
  );
  const classInfo = classRows[0];
  if (!classInfo) throw new HttpError(404, 'Active class not found.');

  const connection = await pool.getConnection();
  let student;
  let token;
  try {
    await connection.beginTransaction();
    const [existingRows] = await connection.execute(
      'SELECT id, name, email, role, status, password_hash FROM users WHERE email = ? LIMIT 1 FOR UPDATE',
      [email]
    );
    const existing = existingRows[0];

    if (existing && existing.status === 'inactive') {
      throw new HttpError(409, 'This email already belongs to an account that cannot join as a student. Contact the school administrator.');
    }

    if (existing) {
      const [schoolMemberships] = await connection.execute(
        'SELECT role FROM school_memberships WHERE school_id = ? AND user_id = ? LIMIT 1 FOR UPDATE',
        [classInfo.school_id, existing.id]
      );
      if (schoolMemberships.length && schoolMemberships[0].role !== 'student') {
        throw new HttpError(409, 'This email already has a different role in this school.');
      }
      const [classMemberships] = await connection.execute(
        'SELECT 1 FROM class_memberships WHERE class_id = ? AND user_id = ? LIMIT 1',
        [classInfo.id, existing.id]
      );
      if (classMemberships.length && existing.status === 'active' && existing.password_hash) {
        throw new HttpError(409, 'This student is already in this class.');
      }
      student = {
        id: existing.id,
        name: existing.status === 'pending_setup' ? name : existing.name,
        email: existing.email,
        role: 'student',
        status: existing.status
      };
      if (existing.status === 'pending_setup') {
        await connection.execute('UPDATE users SET name = ? WHERE id = ?', [name, existing.id]);
      }
      await connection.execute(
        `INSERT INTO school_memberships (school_id, user_id, role, status)
         VALUES (?, ?, 'student', 'active')
         ON DUPLICATE KEY UPDATE role = 'student', status = 'active'`,
        [classInfo.school_id, existing.id]
      );
    } else {
      const studentId = randomUUID();
      await connection.execute(
        "INSERT INTO users (id, name, email, role, status) VALUES (?, ?, ?, 'student', 'pending_setup')",
        [studentId, name, email]
      );
      await connection.execute(
        `INSERT INTO school_memberships (school_id, user_id, role, status)
         VALUES (?, ?, 'student', 'active')`,
        [classInfo.school_id, studentId]
      );
      student = { id: studentId, name, email, role: 'student', status: 'pending_setup' };
    }

    // Show not-yet-activated student records in this class for the teacher.
    // Active existing accounts are only added after they accept the invitation.
    if (student.status === 'pending_setup') {
      await connection.execute(
        `INSERT INTO class_memberships (class_id, user_id, member_role)
         VALUES (?, ?, 'student')
         ON DUPLICATE KEY UPDATE member_role = 'student'`,
        [classInfo.id, student.id]
      );
    }

    token = randomBytes(32).toString('base64url');
    await connection.execute(
      `UPDATE class_email_invitations
          SET revoked_at = UTC_TIMESTAMP()
        WHERE class_id = ? AND invited_email = ? AND used_at IS NULL AND revoked_at IS NULL`,
      [classInfo.id, email]
    );
    await connection.execute(
      `INSERT INTO class_email_invitations
         (id, class_id, invited_email, token_hash, expires_at, created_by)
       VALUES (?, ?, ?, ?, DATE_ADD(UTC_TIMESTAMP(), INTERVAL 14 DAY), ?)`,
      [randomUUID(), classInfo.id, email, createHash('sha256').update(token).digest('hex'), req.session.account.id]
    );
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }

  const inviteUrl = new URL('/join-class.html', getAppBaseUrl());
  inviteUrl.searchParams.set('token', token);
  const mailer = invitationMailer();
  let emailStatus = 'email_not_configured';
  if (mailer) {
    try {
      await mailer.sendMail({
        from: process.env.SMTP_FROM || process.env.SMTP_USER,
        to: email,
        subject: `Join ${classInfo.name} — Safe Online Quiz`,
        text: `Hello ${name},\n\nYour teacher added you to ${classInfo.name} (${classInfo.subject}) at ${classInfo.school_name}.\n\nOpen this secure link to create your student password or sign in and join the class: ${inviteUrl.href}\n\nThis invitation expires in 14 days and can only be used by ${email}.`,
        html: `<div style=\"font-family:Arial,sans-serif;line-height:1.6;color:#172b25;max-width:560px;margin:auto\"><h2>Your teacher added you to a class</h2><p>Hello ${escapeHtml(name)},</p><p>You have been added to <strong>${escapeHtml(classInfo.name)}</strong> for <strong>${escapeHtml(classInfo.subject)}</strong> at ${escapeHtml(classInfo.school_name)}.</p><p><a href=\"${escapeHtml(inviteUrl.href)}\" style=\"display:inline-block;background:#087f5b;color:#fff;text-decoration:none;padding:12px 20px;border-radius:8px\">Create account / Join class</a></p><p>This invitation is for ${escapeHtml(email)} only and expires in 14 days.</p><p>Safe Online Quiz</p></div>`
      });
      emailStatus = 'sent';
    } catch (error) {
      emailStatus = 'email_failed';
      console.error(`Could not send student invitation to ${email}: ${error.message}`);
    }
  }

  res.status(201).json({
    student,
    invitation: { status: emailStatus, inviteUrl: emailStatus === 'sent' ? null : inviteUrl.href, expiresInDays: 14 }
  });
}));

router.post('/:id/email-invitations', inviteRateLimit, requireRole('admin', 'teacher'), asyncRoute(async (req, res) => {
  if (!(await canManageClass(pool, req.authenticatedUser, req.params.id))) {
    throw new HttpError(403, 'You cannot invite students to this class.');
  }
  const rawEmails = Array.isArray(req.body.emails)
    ? req.body.emails.join('\n')
    : String(req.body.emails || '');
  const emails = [...new Set(rawEmails.split(/[\s,;]+/).map(normalizeEmail).filter(Boolean))];
  if (!emails.length) throw new HttpError(400, 'Enter at least one student email address.');
  if (emails.length > 25) throw new HttpError(400, 'You can invite up to 25 students at a time.');
  const invalid = emails.filter((email) => !isValidEmail(email));
  if (invalid.length) throw new HttpError(400, `Invalid email address: ${invalid[0]}`);

  const [classRows] = await pool.execute(
    `SELECT c.id, c.name,
            COALESCE((SELECT GROUP_CONCAT(cs.subject_name ORDER BY cs.subject_name SEPARATOR ', ')
                        FROM class_subjects cs WHERE cs.class_id = c.id), c.subject, 'No subjects assigned') AS subject,
            s.name AS school_name
       FROM classes c JOIN schools s ON s.id = c.school_id
      WHERE c.id = ? AND c.school_id = ? AND c.status = 'active' LIMIT 1`,
    [req.params.id, req.authenticatedUser.schoolId]
  );
  const classInfo = classRows[0];
  if (!classInfo) throw new HttpError(404, 'Active class not found.');

  const baseUrl = getAppBaseUrl();
  const mailer = invitationMailer();
  const invitations = [];
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    for (const email of emails) {
      const token = randomBytes(32).toString('base64url');
      await connection.execute(
        `UPDATE class_email_invitations
            SET revoked_at = UTC_TIMESTAMP()
          WHERE class_id = ? AND invited_email = ? AND used_at IS NULL AND revoked_at IS NULL`,
        [req.params.id, email]
      );
      await connection.execute(
        `INSERT INTO class_email_invitations
           (id, class_id, invited_email, token_hash, expires_at, created_by)
         VALUES (?, ?, ?, ?, DATE_ADD(UTC_TIMESTAMP(), INTERVAL 14 DAY), ?)`,
        [randomUUID(), req.params.id, email, createHash('sha256').update(token).digest('hex'), req.session.account.id]
      );
      const inviteUrl = new URL('/join-class.html', baseUrl);
      inviteUrl.searchParams.set('token', token);
      invitations.push({ email, inviteUrl: inviteUrl.href });
    }
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }

  const results = await Promise.all(invitations.map(async (invitation) => {
    if (!mailer) return { email: invitation.email, status: 'email_not_configured', inviteUrl: invitation.inviteUrl };
    try {
      const from = process.env.SMTP_FROM || process.env.SMTP_USER;
      await mailer.sendMail({
        from,
        to: invitation.email,
        subject: `Invitation to join ${classInfo.name} — Safe Online Quiz`,
        text: `You have been invited to join ${classInfo.name} (${classInfo.subject}) at ${classInfo.school_name}.\n\nOpen this link to join: ${invitation.inviteUrl}\n\nThis invitation expires in 14 days and can only be used by ${invitation.email}.`,
        html: `<div style="font-family:Arial,sans-serif;line-height:1.6;color:#172b25;max-width:560px;margin:auto"><h2>You are invited to join a class</h2><p>You have been invited to join <strong>${escapeHtml(classInfo.name)}</strong> for <strong>${escapeHtml(classInfo.subject)}</strong> at ${escapeHtml(classInfo.school_name)}.</p><p><a href="${escapeHtml(invitation.inviteUrl)}" style="display:inline-block;background:#087f5b;color:#fff;text-decoration:none;padding:12px 20px;border-radius:8px">Join class</a></p><p>This invitation is for ${escapeHtml(invitation.email)} only and expires in 14 days.</p><p>Safe Online Quiz</p></div>`
      });
      return { email: invitation.email, status: 'sent' };
    } catch (error) {
      console.error(`Could not send class invitation to ${invitation.email}: ${error.message}`);
      return { email: invitation.email, status: 'email_failed', inviteUrl: invitation.inviteUrl };
    }
  }));
  res.status(201).json({ emailConfigured: Boolean(mailer), invitations: results });
}));

router.get('/members', asyncRoute(async (req, res) => {
  const values = [req.authenticatedUser.schoolId];
  let where = 'WHERE sm.school_id = ?';
  if (req.authenticatedUser.role === 'teacher') {
    where += ` AND u.id IN (
      SELECT DISTINCT member.user_id
        FROM class_subjects cs
        JOIN class_subject_teachers cst ON cst.class_subject_id = cs.id
        JOIN class_memberships member ON member.class_id = cs.class_id
        JOIN classes shared_class ON shared_class.id = cs.class_id AND shared_class.school_id = ?
       WHERE cst.teacher_id = ? AND cst.status = 'active'
    )`;
    values.push(req.authenticatedUser.schoolId, req.session.account.id);
  } else if (req.authenticatedUser.role === 'student') {
    where += ` AND u.id IN (
      SELECT DISTINCT member.user_id
        FROM class_memberships own
        JOIN class_memberships member ON member.class_id = own.class_id
        JOIN classes shared_class ON shared_class.id = own.class_id AND shared_class.school_id = ?
       WHERE own.user_id = ? AND own.member_role = 'student'
    )`;
    values.push(req.authenticatedUser.schoolId, req.session.account.id);
  }
  const [members] = await pool.execute(
    `SELECT u.id, u.name, u.email, sm.role, u.status,
            CASE WHEN sm.role = 'teacher' THEN
              COALESCE((
                SELECT GROUP_CONCAT(DISTINCT tc.name ORDER BY tc.name SEPARATOR ', ')
                  FROM class_subject_teachers cst
                  JOIN class_subjects cs ON cs.id = cst.class_subject_id
                  JOIN classes tc ON tc.id = cs.class_id
                 WHERE cst.teacher_id = u.id AND cst.status = 'active'
                   AND tc.school_id = sm.school_id
              ), '—')
            ELSE COALESCE(GROUP_CONCAT(DISTINCT c.name ORDER BY c.name SEPARATOR ', '), '—')
            END AS className
       FROM users u
       JOIN school_memberships sm ON sm.user_id = u.id AND sm.status = 'active'
       LEFT JOIN class_memberships m ON m.user_id = u.id
       LEFT JOIN classes c ON c.id = m.class_id AND c.school_id = sm.school_id
       ${where}
      GROUP BY u.id, sm.role, sm.school_id, u.status
      ORDER BY u.name
      LIMIT 1000`,
    values
  );
  res.json({ members });
}));

router.get('/', asyncRoute(async (req, res) => {
  let sql = `SELECT c.id, c.name, c.subject, c.grade_level, c.academic_year, c.status,
                    COUNT(DISTINCT CASE WHEN m.member_role = 'student' THEN m.user_id END) AS student_count
               FROM classes c
               LEFT JOIN class_memberships m ON m.class_id = c.id`;
  const values = [req.authenticatedUser.schoolId];
  sql += ' WHERE c.school_id = ?';
  if (req.authenticatedUser.role === 'teacher') {
    sql += ` AND (c.created_by = ? OR EXISTS (
      SELECT 1
        FROM class_subjects cs
        JOIN class_subject_teachers cst ON cst.class_subject_id = cs.id
       WHERE cs.class_id = c.id AND cst.teacher_id = ? AND cst.status = 'active'
    ))`;
    values.push(req.session.account.id, req.session.account.id);
  } else if (req.authenticatedUser.role === 'student') {
    sql += ` AND EXISTS (
      SELECT 1 FROM class_memberships student_membership
       WHERE student_membership.class_id = c.id
         AND student_membership.user_id = ? AND student_membership.member_role = 'student'
    )`;
    values.push(req.session.account.id);
  }
  sql += ' GROUP BY c.id ORDER BY c.name LIMIT 500';
  const [classes] = await pool.execute(sql, values);
  if (!classes.length) return res.json({ classes: [] });
  const classIds = classes.map((item) => item.id);
  const assignmentJoin = req.authenticatedUser.role === 'teacher'
    ? 'cst.class_subject_id = cs.id AND cst.status = \'active\' AND cst.teacher_id = ?'
    : req.authenticatedUser.role === 'admin'
      ? 'cst.class_subject_id = cs.id'
      : 'cst.class_subject_id = cs.id AND cst.status = \'active\'';
  const assignmentValues = req.authenticatedUser.role === 'teacher'
    ? [req.session.account.id, ...classIds]
    : classIds;
  const [assignmentRows] = await pool.query(
    `SELECT cs.id, cs.class_id, cs.subject_name,
            cst.teacher_id, u.name AS teacher_name, u.email AS teacher_email,
            cst.status AS assignment_status
       FROM class_subjects cs
       LEFT JOIN class_subject_teachers cst ON ${assignmentJoin}
       LEFT JOIN users u ON u.id = cst.teacher_id
      WHERE cs.class_id IN (${classIds.map(() => '?').join(',')})
      ORDER BY cs.subject_name, u.name`,
    assignmentValues
  );
  const subjectsByClass = new Map(classes.map((item) => [item.id, []]));
  for (const subject of groupClassSubjectRows(assignmentRows)) {
    subjectsByClass.get(subject.classId)?.push(subject);
  }
  const result = classes.map((item) => {
    const subjects = subjectsByClass.get(item.id) || [];
    const teachers = [...new Set(subjects.flatMap((subject) => subject.teachers.map((teacher) => teacher.name)))];
    return {
      ...item,
      subjects,
      subject: subjects.map((subject) => subject.subjectName).join(', ') || item.subject || '',
      teachers: teachers.join(', ')
    };
  });
  res.json({ classes: result });
}));

router.post('/', requireRole('admin', 'teacher'), asyncRoute(async (req, res) => {
  const name = String(req.body.name || '').trim();
  const subject = String(req.body.subject || '').trim();
  const gradeLevel = String(req.body.gradeLevel || '').trim();
  const academicYear = String(req.body.academicYear || '').trim();
  if (gradeLevel.length > 40) throw new HttpError(400, 'Grade level must be 40 characters or fewer.');
  for (const [value, label, max] of [[name, 'Class name', 120], [academicYear, 'Academic year', 20]]) {
    const error = requiredText(value, label, max);
    if (error) throw new HttpError(400, error);
  }
  const subjectName = subject ? normalizeSubjectName(subject) : '';
  const teacherId = subjectName
    ? req.authenticatedUser.role === 'teacher'
      ? req.session.account.id
      : String(req.body.teacherId || '')
    : '';
  let teachers = [];
  if (subjectName) {
    if (!teacherId) throw new HttpError(400, 'Choose a teacher for this subject.');
    [teachers] = await pool.execute(
      `SELECT u.id, u.name, u.email FROM users u
         JOIN school_memberships sm ON sm.user_id = u.id
        WHERE u.id = ? AND sm.school_id = ? AND sm.role = ? AND sm.status = 'active'
          AND u.status IN (?, ?) LIMIT 1`,
      [teacherId, req.authenticatedUser.schoolId, 'teacher', 'active', 'pending_setup']
    );
    if (!teachers.length) throw new HttpError(400, 'Choose an active or pending-setup teacher account.');
  }

  const classId = randomUUID();
  const connection = await pool.getConnection();
  const classSubjectId = subjectName ? randomUUID() : null;
  try {
    await connection.beginTransaction();
    await connection.execute(
      'INSERT INTO classes (id, school_id, name, subject, grade_level, academic_year, created_by) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [classId, req.authenticatedUser.schoolId, name, subjectName || null, gradeLevel || null, academicYear, req.session.account.id]
    );
    if (classSubjectId) {
      await connection.execute(
        'INSERT INTO class_memberships (class_id, user_id, member_role) VALUES (?, ?, ?)',
        [classId, teacherId, 'teacher']
      );
      await connection.execute(
        'INSERT INTO class_subjects (id, class_id, subject_name) VALUES (?, ?, ?)',
        [classSubjectId, classId, subjectName]
      );
      await connection.execute(
        `INSERT INTO class_subject_teachers (class_subject_id, teacher_id, status, assigned_by)
         VALUES (?, ?, 'active', ?)`,
        [classSubjectId, teacherId, req.session.account.id]
      );
    }
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
  res.status(201).json({
    class: {
      id: classId,
      name,
      subject: subjectName,
      subjects: classSubjectId
        ? [{ id: classSubjectId, subjectName, teachers: [{ ...teachers[0], status: 'active' }] }]
        : [],
      teachers: teachers[0]?.name || '',
      gradeLevel,
      academicYear,
      status: 'active',
      student_count: 0
    }
  });
}));

router.post('/:id/subjects', requireRole('admin', 'teacher'), asyncRoute(async (req, res) => {
  if (!(await canManageClass(pool, req.authenticatedUser, req.params.id))) {
    throw new HttpError(403, 'You cannot assign subjects to this class.');
  }
  const [classes] = await pool.execute(
    'SELECT id FROM classes WHERE id = ? AND school_id = ? AND status = ? LIMIT 1',
    [req.params.id, req.authenticatedUser.schoolId, 'active']
  );
  if (!classes.length) throw new HttpError(404, 'Active class not found.');

  const subjectName = normalizeSubjectName(req.body.subjectName);
  const teacherId = req.authenticatedUser.role === 'teacher'
    ? req.session.account.id
    : String(req.body.teacherId || '');
  if (!teacherId) throw new HttpError(400, 'Choose a teacher for this subject.');
  const [teachers] = await pool.execute(
    `SELECT u.id, u.name, u.email FROM users u
       JOIN school_memberships sm ON sm.user_id = u.id
      WHERE u.id = ? AND sm.school_id = ? AND sm.role = 'teacher' AND sm.status = 'active'
        AND u.status IN ('active', 'pending_setup') LIMIT 1`,
    [teacherId, req.authenticatedUser.schoolId]
  );
  if (!teachers.length) throw new HttpError(400, 'Choose an active or pending-setup teacher account.');

  const connection = await pool.getConnection();
  let classSubjectId = randomUUID();
  try {
    await connection.beginTransaction();
    try {
      await connection.execute(
        'INSERT INTO class_subjects (id, class_id, subject_name) VALUES (?, ?, ?)',
        [classSubjectId, req.params.id, subjectName]
      );
    } catch (error) {
      if (error.code !== 'ER_DUP_ENTRY') throw error;
      const [existingSubjects] = await connection.execute(
        'SELECT id FROM class_subjects WHERE class_id = ? AND subject_name = ? LIMIT 1 FOR UPDATE',
        [req.params.id, subjectName]
      );
      if (!existingSubjects.length) throw error;
      classSubjectId = existingSubjects[0].id;
    }
    await connection.execute(
      `INSERT INTO class_memberships (class_id, user_id, member_role)
       VALUES (?, ?, 'teacher')
       ON DUPLICATE KEY UPDATE member_role = 'teacher'`,
      [req.params.id, teacherId]
    );
    await connection.execute(
      `INSERT INTO class_subject_teachers (class_subject_id, teacher_id, status, assigned_by)
       VALUES (?, ?, 'active', ?)
       ON DUPLICATE KEY UPDATE status = 'active', assigned_by = ?`,
      [classSubjectId, teacherId, req.session.account.id, req.session.account.id]
    );
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
  res.status(201).json({
    subject: {
      id: classSubjectId,
      classId: req.params.id,
      subjectName,
      teachers: [{ ...teachers[0], status: 'active' }]
    }
  });
}));

router.put('/:id', requireRole('admin', 'teacher'), asyncRoute(async (req, res) => {
  if (!(await canManageClass(pool, req.authenticatedUser, req.params.id))) throw new HttpError(403, 'You cannot edit this class.');
  const name = String(req.body.name || '').trim();
  const gradeLevel = String(req.body.gradeLevel || '').trim();
  const academicYear = String(req.body.academicYear || '').trim();
  if (gradeLevel.length > 40) throw new HttpError(400, 'Grade level must be 40 characters or fewer.');
  for (const [value, label, max] of [[name, 'Class name', 120], [academicYear, 'Academic year', 20]]) {
    const error = requiredText(value, label, max);
    if (error) throw new HttpError(400, error);
  }
  const [classes] = await pool.execute(
    'SELECT subject FROM classes WHERE id = ? AND school_id = ? LIMIT 1',
    [req.params.id, req.authenticatedUser.schoolId]
  );
  if (!classes.length) throw new HttpError(404, 'Class not found.');
  const [result] = await pool.execute(
    'UPDATE classes SET name = ?, grade_level = ?, academic_year = ? WHERE id = ? AND school_id = ?',
    [name, gradeLevel || null, academicYear, req.params.id, req.authenticatedUser.schoolId]
  );
  if (!result.affectedRows) throw new HttpError(404, 'Class not found.');
  res.json({ class: { id: req.params.id, name, subject: classes[0].subject, gradeLevel, academicYear } });
}));

router.delete('/:id', requireRole('admin', 'teacher'), asyncRoute(async (req, res) => {
  if (!(await canManageClass(pool, req.authenticatedUser, req.params.id))) throw new HttpError(403, 'You cannot delete this class.');
  const [assignedQuizzes] = await pool.execute(
    'SELECT COUNT(*) AS count FROM quizzes WHERE class_id = ? AND school_id = ?',
    [req.params.id, req.authenticatedUser.schoolId]
  );
  if (Number(assignedQuizzes[0].count) > 0) {
    throw new HttpError(409, 'This class still has quizzes assigned to it. Move or delete those quizzes before deleting the class.');
  }
  const [result] = await pool.execute(
    'DELETE FROM classes WHERE id = ? AND school_id = ?',
    [req.params.id, req.authenticatedUser.schoolId]
  );
  if (!result.affectedRows) throw new HttpError(404, 'Class not found.');
  res.status(204).end();
}));

router.post('/:id/invitation-codes', asyncRoute(async (req, res) => {
  if (!(await canManageClass(pool, req.authenticatedUser, req.params.id))) throw new HttpError(403, 'You cannot create a code for this class.');
  const [classes] = await pool.execute(
    'SELECT id FROM classes WHERE id = ? AND school_id = ? AND status = ? LIMIT 1',
    [req.params.id, req.authenticatedUser.schoolId, 'active']
  );
  if (!classes.length) throw new HttpError(404, 'Active class not found.');
  const bytes = randomBytes(8);
  const suffix = Array.from(bytes, (byte) => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[byte % 32]).join('');
  const code = `SQ-${new Date().getFullYear()}-${suffix}`;
  const expiresInDays = Number(req.body.expiresInDays || 30);
  const maxUses = req.body.maxUses === null || req.body.maxUses === undefined ? null : Number(req.body.maxUses);
  if (!Number.isInteger(expiresInDays) || expiresInDays < 1 || expiresInDays > 365) {
    throw new HttpError(400, 'Invitation expiry must be between 1 and 365 days.');
  }
  if (maxUses !== null && (!Number.isInteger(maxUses) || maxUses < 1 || maxUses > 10000)) {
    throw new HttpError(400, 'Maximum uses must be between 1 and 10000.');
  }
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    await connection.execute(
      'UPDATE class_invitation_codes SET revoked_at = UTC_TIMESTAMP() WHERE class_id = ? AND revoked_at IS NULL',
      [req.params.id]
    );
    await connection.execute(
      `INSERT INTO class_invitation_codes
         (id, class_id, code_hash, expires_at, max_uses, created_by)
       VALUES (?, ?, ?, DATE_ADD(UTC_TIMESTAMP(), INTERVAL ? DAY), ?, ?)`,
      [randomUUID(), req.params.id, hashCode(code), expiresInDays, maxUses, req.session.account.id]
    );
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
  res.status(201).json({ code, expiresInDays, maxUses });
}));


router.post('/invitations/:token/accept', joinRateLimit, requireAuth, asyncRoute(async (req, res) => {
  const token = String(req.params.token || '');
  if (token.length < 20 || token.length > 200) throw new HttpError(400, 'This class invitation is invalid or expired.');
  const tokenHash = createHash('sha256').update(token).digest('hex');
  const connection = await pool.getConnection();
  let targetSchoolId;
  let targetClassId;
  try {
    await connection.beginTransaction();
    const [rows] = await connection.execute(
      `SELECT i.id, i.class_id, i.invited_email, c.school_id
         FROM class_email_invitations i
         JOIN classes c ON c.id = i.class_id
        WHERE i.token_hash = ? AND i.used_at IS NULL AND i.revoked_at IS NULL
          AND i.expires_at > UTC_TIMESTAMP() AND c.status = 'active'
        FOR UPDATE`,
      [tokenHash]
    );
    const invitation = rows[0];
    if (!invitation) throw new HttpError(400, 'This class invitation is invalid, expired, or already used.');
    const [users] = await connection.execute(
      'SELECT id, email, role, status FROM users WHERE id = ? LIMIT 1',
      [req.session.account.id]
    );
    const user = users[0];
    if (!user || user.status !== 'active' || normalizeEmail(user.email) !== invitation.invited_email) {
      throw new HttpError(403, 'Please sign in with the student email address that received this invitation.');
    }
    const [schoolMembership] = await connection.execute(
      'SELECT role FROM school_memberships WHERE school_id = ? AND user_id = ? LIMIT 1',
      [invitation.school_id, user.id]
    );
    if (schoolMembership.length && schoolMembership[0].role !== 'student') {
      throw new HttpError(403, 'This account does not have the student role in the invited school.');
    }
    await connection.execute(
      `INSERT INTO school_memberships (school_id, user_id, role, status)
       VALUES (?, ?, 'student', 'active')
       ON DUPLICATE KEY UPDATE role = 'student', status = 'active'`,
      [invitation.school_id, user.id]
    );
    await connection.execute(
      `INSERT INTO class_memberships (class_id, user_id, member_role)
       VALUES (?, ?, 'student')
       ON DUPLICATE KEY UPDATE member_role = 'student'`,
      [invitation.class_id, user.id]
    );
    await connection.execute('UPDATE class_email_invitations SET used_at = UTC_TIMESTAMP() WHERE id = ?', [invitation.id]);
    await connection.commit();
    targetSchoolId = invitation.school_id;
    targetClassId = invitation.class_id;
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
  req.session.account.schoolId = targetSchoolId;
  res.json({ ok: true, classId: targetClassId, schoolId: targetSchoolId });
}));

router.post('/:id/join', joinRateLimit, requireRole('student'), asyncRoute(async (req, res) => {
  const code = String(req.body.code || '').trim();
  if (!code || code.length > 80) throw new HttpError(400, 'Enter a valid class invitation code.');
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [rows] = await connection.execute(
      `SELECT codes.id, codes.class_id, codes.max_uses, codes.uses
         FROM class_invitation_codes codes
         JOIN classes c ON c.id = codes.class_id
        WHERE codes.class_id = ? AND c.school_id = ? AND c.status = 'active'
          AND codes.code_hash = ? AND codes.revoked_at IS NULL
          AND (codes.expires_at IS NULL OR codes.expires_at > UTC_TIMESTAMP())
          AND (codes.max_uses IS NULL OR codes.uses < codes.max_uses)
        FOR UPDATE`,
      [req.params.id, req.authenticatedUser.schoolId, hashCode(code)]
    );
    if (!rows.length) throw new HttpError(400, 'That class invitation code is invalid or expired.');
    const [existingMembership] = await connection.execute(
      'SELECT 1 FROM class_memberships WHERE class_id = ? AND user_id = ? LIMIT 1',
      [req.params.id, req.session.account.id]
    );
    if (existingMembership.length) throw new HttpError(409, 'You are already a member of this class.');
    await connection.execute(
      'INSERT INTO class_memberships (class_id, user_id, member_role) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE user_id = user_id',
      [req.params.id, req.session.account.id, 'student']
    );
    await connection.execute('UPDATE class_invitation_codes SET uses = uses + 1 WHERE id = ?', [rows[0].id]);
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
  res.status(201).json({ ok: true, classId: req.params.id });
}));

module.exports = router;
