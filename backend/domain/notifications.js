const { randomUUID } = require('node:crypto');

async function notifyWithoutBlocking(eventName, notify) {
  try {
    await notify();
  } catch (error) {
    console.error(`Could not create ${eventName} notification:`, error);
  }
}

async function createNotifications(database, { schoolId, userIds, type, title, body, dedupeKey }) {
  const recipients = [...new Set(userIds.map((id) => String(id || '').trim()).filter(Boolean))];
  if (!recipients.length) return 0;
  const eventKey = String(dedupeKey || randomUUID()).slice(0, 255);
  const notificationBody = String(body || '').slice(0, 500);
  let inserted = 0;

  for (let offset = 0; offset < recipients.length; offset += 100) {
    const chunk = recipients.slice(offset, offset + 100);
    const values = [];
    const rows = chunk.map((userId) => {
      values.push(randomUUID(), schoolId, userId, type, title, notificationBody, eventKey);
      return '(?, ?, ?, ?, ?, ?, ?)';
    });
    const [result] = await database.execute(
      `INSERT IGNORE INTO user_notifications
         (id, school_id, user_id, type, title, body, dedupe_key)
       VALUES ${rows.join(', ')}`,
      values
    );
    inserted += result.affectedRows;
  }
  return inserted;
}

async function notifySchoolAdmins(database, schoolId, actorId, notification) {
  const [admins] = await database.execute(
    `SELECT user_id
       FROM school_memberships
      WHERE school_id = ? AND role = 'admin' AND status = 'active' AND user_id != ?`,
    [schoolId, actorId || '']
  );
  return createNotifications(database, {
    schoolId,
    userIds: admins.map((admin) => admin.user_id),
    type: 'workspace',
    ...notification
  });
}

async function notifyStudentJoined(database, { schoolId, classId, studentId, studentName, className }) {
  const [teachers] = await database.execute(
    `SELECT DISTINCT cm.user_id
       FROM class_memberships cm
       JOIN school_memberships sm ON sm.user_id = cm.user_id
                                 AND sm.school_id = ? AND sm.role = 'teacher' AND sm.status = 'active'
      WHERE cm.class_id = ? AND cm.member_role = 'teacher' AND cm.user_id != ?`,
    [schoolId, classId, studentId]
  );
  const [admins] = await database.execute(
    `SELECT user_id FROM school_memberships
      WHERE school_id = ? AND role = 'admin' AND status = 'active'`,
    [schoolId]
  );
  return createNotifications(database, {
    schoolId,
    userIds: [...teachers, ...admins].map((recipient) => recipient.user_id),
    type: 'class_member',
    title: 'A student joined your class',
    body: `${studentName} joined ${className}.`,
    dedupeKey: `student-joined:${classId}:${studentId}`
  });
}

async function notifyQuizPublished(database, { schoolId, quizId, classId, title }) {
  const [students] = await database.execute(
    `SELECT DISTINCT cm.user_id
       FROM class_memberships cm
       JOIN school_memberships sm ON sm.user_id = cm.user_id
                                 AND sm.school_id = ? AND sm.role = 'student' AND sm.status = 'active'
      WHERE cm.class_id = ? AND cm.member_role = 'student'`,
    [schoolId, classId]
  );
  return createNotifications(database, {
    schoolId,
    userIds: students.map((student) => student.user_id),
    type: 'quiz_published',
    title: 'A new quiz is available',
    body: `${title} has been published for your class.`,
    dedupeKey: `quiz-published:${quizId}`
  });
}

async function notifyQuizSubmission(database, { attemptId, schoolId, studentName, quizTitle }) {
  const [teachers] = await database.execute(
    `SELECT DISTINCT cst.teacher_id AS user_id
       FROM quiz_attempts a
       JOIN quizzes q ON q.id = a.quiz_id
       LEFT JOIN class_subject_teachers cst
         ON cst.class_subject_id = q.class_subject_id AND cst.status = 'active'
       JOIN school_memberships sm ON sm.user_id = cst.teacher_id
                                 AND sm.school_id = q.school_id
                                 AND sm.role = 'teacher' AND sm.status = 'active'
      WHERE a.id = ? AND q.school_id = ? AND cst.teacher_id IS NOT NULL
      UNION
     SELECT q.owner_id AS user_id
       FROM quiz_attempts a
       JOIN quizzes q ON q.id = a.quiz_id
       JOIN school_memberships sm ON sm.user_id = q.owner_id
                                 AND sm.school_id = q.school_id
                                 AND sm.role = 'teacher' AND sm.status = 'active'
      WHERE a.id = ? AND q.school_id = ?`,
    [attemptId, schoolId, attemptId, schoolId]
  );
  return createNotifications(database, {
    schoolId,
    userIds: teachers.map((teacher) => teacher.user_id),
    type: 'submission',
    title: 'A student submitted a quiz',
    body: `${studentName} submitted ${quizTitle}.`,
    dedupeKey: `submission:${attemptId}`
  });
}

async function notifyResultReady(database, { schoolId, studentId, attemptId, quizTitle }) {
  return createNotifications(database, {
    schoolId,
    userIds: [studentId],
    type: 'result_ready',
    title: 'Your quiz result is ready',
    body: `Your result for ${quizTitle} is available.`,
    dedupeKey: `result-ready:${attemptId}`
  });
}

module.exports = {
  notifyWithoutBlocking,
  createNotifications,
  notifySchoolAdmins,
  notifyStudentJoined,
  notifyQuizPublished,
  notifyQuizSubmission,
  notifyResultReady
};
