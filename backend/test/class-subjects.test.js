const test = require('node:test');
const assert = require('node:assert/strict');
const {
  canManageClassSubject,
  canManageClass,
  groupClassSubjectRows,
  normalizeSubjectName,
  requireClassSubjectAccess
} = require('../domain/class-subjects');

test('normalizes subject names and rejects blank or oversized values', () => {
  assert.equal(normalizeSubjectName('  World   History  '), 'World History');
  assert.throws(() => normalizeSubjectName('   '), { status: 400 });
  assert.throws(() => normalizeSubjectName('x'.repeat(121)), { status: 400 });
});

test('groups subject rows and avoids duplicating teachers from joined results', () => {
  const subjects = groupClassSubjectRows([
    { id: 'subject-a', class_id: 'class-a', subject_name: 'Math', teacher_id: 'teacher-a', teacher_name: 'A', teacher_email: 'a@example.com', assignment_status: 'active' },
    { id: 'subject-a', class_id: 'class-a', subject_name: 'Math', teacher_id: 'teacher-a', teacher_name: 'A', teacher_email: 'a@example.com', assignment_status: 'active' },
    { id: 'subject-a', class_id: 'class-a', subject_name: 'Math', teacher_id: 'teacher-b', teacher_name: 'B', teacher_email: 'b@example.com', assignment_status: 'active' },
    { id: 'subject-b', class_id: 'class-a', subject_name: 'Science', teacher_id: null, teacher_name: null, teacher_email: null, assignment_status: null }
  ]);
  assert.deepEqual(subjects.map((subject) => subject.subjectName), ['Math', 'Science']);
  assert.deepEqual(subjects[0].teachers.map((teacher) => teacher.id), ['teacher-a', 'teacher-b']);
  assert.deepEqual(subjects[1].teachers, []);
});

test('only an active teacher assignment grants access to manage a class subject', async () => {
  const subject = { id: 'subject-a', class_id: 'class-a', subject_name: 'Math', school_id: 'school-a' };
  const account = { id: 'teacher-a', role: 'teacher', schoolId: 'school-a' };
  const assignedDb = {
    async execute(sql) {
      return [sql.includes('FROM class_subject_teachers') ? [{ 1: 1 }] : [subject]];
    }
  };
  const unassignedDb = {
    async execute(sql) {
      return [sql.includes('FROM class_subject_teachers') ? [] : [subject]];
    }
  };

  assert.equal(await canManageClassSubject(assignedDb, account, 'subject-a'), true);
  await assert.rejects(
    requireClassSubjectAccess(unassignedDb, account, 'subject-a'),
    (error) => error.status === 403
  );
});

test('class management allows creators and teachers with an active subject assignment', async () => {
  const account = { id: 'teacher-a', role: 'teacher', schoolId: 'school-a' };
  const assignedDb = {
    async execute() {
      return [[{ 1: 1 }]];
    }
  };
  const creatorDb = {
    async execute(sql, values) {
      assert.match(sql, /c\.created_by = \?/);
      assert.deepEqual(values, ['class-a', 'school-a', 'teacher-a', 'teacher-a']);
      return [[{ 1: 1 }]];
    }
  };
  const unassignedDb = {
    async execute() {
      return [[]];
    }
  };

  assert.equal(await canManageClass(assignedDb, account, 'class-a'), true);
  assert.equal(await canManageClass(creatorDb, account, 'class-a'), true);
  assert.equal(await canManageClass(unassignedDb, account, 'class-a'), false);
});

test('an admin cannot manage a class outside their school', async () => {
  const account = { id: 'admin-a', role: 'admin', schoolId: 'school-a' };
  let query;
  let parameters;
  const db = {
    async execute(sql, values) {
      query = sql;
      parameters = values;
      return [[]];
    }
  };

  assert.equal(await canManageClass(db, account, 'class-b'), false);
  assert.match(query, /id = \? AND school_id = \?/);
  assert.deepEqual(parameters, ['class-b', 'school-a']);
});
