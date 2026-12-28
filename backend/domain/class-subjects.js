const { HttpError } = require('../middleware');

function normalizeSubjectName(value) {
  const subjectName = String(value || '').trim().replace(/\s+/g, ' ');
  if (!subjectName || subjectName.length > 120) {
    throw new HttpError(400, 'Subject name must be between 1 and 120 characters.');
  }
  return subjectName;
}

function groupClassSubjectRows(rows) {
  const subjects = new Map();
  for (const row of rows) {
    let subject = subjects.get(row.id);
    if (!subject) {
      subject = {
        id: row.id,
        classId: row.class_id,
        subjectName: row.subject_name,
        teachers: []
      };
      subjects.set(row.id, subject);
    }
    if (row.teacher_id && !subject.teachers.some((teacher) => teacher.id === row.teacher_id)) {
      subject.teachers.push({
        id: row.teacher_id,
        name: row.teacher_name,
        email: row.teacher_email,
        status: row.assignment_status
      });
    }
  }
  return [...subjects.values()];
}

async function findClassSubject(db, classSubjectId, schoolId) {
  const [rows] = await db.execute(
    `SELECT cs.id, cs.class_id, cs.subject_name, c.school_id, c.status AS class_status
       FROM class_subjects cs
       JOIN classes c ON c.id = cs.class_id
      WHERE cs.id = ? AND c.school_id = ?
      LIMIT 1`,
    [classSubjectId, schoolId]
  );
  return rows[0] || null;
}

async function canManageClassSubject(db, account, classSubjectId) {
  if (account.role === 'admin') {
    return Boolean(await findClassSubject(db, classSubjectId, account.schoolId));
  }
  if (account.role !== 'teacher') return false;
  const [rows] = await db.execute(
    `SELECT 1
       FROM class_subject_teachers cst
       JOIN class_subjects cs ON cs.id = cst.class_subject_id
       JOIN classes c ON c.id = cs.class_id
      WHERE cst.class_subject_id = ? AND cst.teacher_id = ?
        AND cst.status = 'active' AND c.school_id = ?
        AND c.status = 'active'
      LIMIT 1`,
    [classSubjectId, account.id, account.schoolId]
  );
  return rows.length > 0;
}

async function requireClassSubjectAccess(db, account, classSubjectId) {
  const subject = await findClassSubject(db, classSubjectId, account.schoolId);
  if (!subject) throw new HttpError(404, 'Class subject not found.');
  if (account.role === 'admin') return subject;
  if (account.role === 'teacher' && await canManageClassSubject(db, account, classSubjectId)) return subject;
  throw new HttpError(403, 'You are not assigned to this class subject.');
}

async function canManageClass(db, account, classId) {
  if (account.role === 'admin') {
    const [rows] = await db.execute(
      'SELECT 1 FROM classes WHERE id = ? AND school_id = ? LIMIT 1',
      [classId, account.schoolId]
    );
    return rows.length > 0;
  }
  if (account.role !== 'teacher') return false;
  const [rows] = await db.execute(
    `SELECT 1
       FROM classes c
      WHERE c.id = ? AND c.school_id = ? AND c.status = 'active'
        AND (c.created_by = ? OR EXISTS (
          SELECT 1
            FROM class_subjects cs
            JOIN class_subject_teachers cst ON cst.class_subject_id = cs.id
           WHERE cs.class_id = c.id AND cst.teacher_id = ? AND cst.status = 'active'
        ))
      LIMIT 1`,
    [classId, account.schoolId, account.id, account.id]
  );
  return rows.length > 0;
}

module.exports = {
  canManageClass,
  canManageClassSubject,
  findClassSubject,
  groupClassSubjectRows,
  normalizeSubjectName,
  requireClassSubjectAccess
};