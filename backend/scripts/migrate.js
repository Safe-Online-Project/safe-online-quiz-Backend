require('dotenv').config();
const fs = require('node:fs/promises');
const path = require('node:path');
const mysql = require('mysql2/promise');
const { randomUUID } = require('node:crypto');
const { getDatabaseConfig } = require('../db');

async function ensureColumn(db, table, column, definition) {
  const [rows] = await db.execute(
    `SELECT 1 FROM information_schema.columns
      WHERE table_schema = DATABASE() AND table_name = ? AND column_name = ?`,
    [table, column]
  );
  if (!rows.length) await db.query(`ALTER TABLE \`${table}\` ADD COLUMN \`${column}\` ${definition}`);
}

async function ensureConstraint(db, table, constraint, definition) {
  const [rows] = await db.execute(
    `SELECT 1 FROM information_schema.table_constraints
      WHERE table_schema = DATABASE() AND table_name = ? AND constraint_name = ?`,
    [table, constraint]
  );
  if (!rows.length) await db.query(`ALTER TABLE \`${table}\` ADD CONSTRAINT \`${constraint}\` ${definition}`);
}

async function ensureIndex(db, table, index, definition) {
  const [rows] = await db.execute(
    `SELECT 1 FROM information_schema.statistics
      WHERE table_schema = DATABASE() AND table_name = ? AND index_name = ?`,
    [table, index]
  );
  if (!rows.length) await db.query(`ALTER TABLE \`${table}\` ADD ${definition}`);
}

async function migrate() {
  const database = process.env.MYSQL_DATABASE || 'safe_quiz';
  if (!/^[a-zA-Z0-9_]+$/.test(database)) throw new Error('MYSQL_DATABASE must contain only letters, numbers, and underscores.');

  if (process.env.MYSQL_SKIP_DATABASE_CREATE !== 'true') {
    const connection = await mysql.createConnection(getDatabaseConfig(false));
    try {
      await connection.query(`CREATE DATABASE IF NOT EXISTS \`${database}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
    } finally {
      await connection.end();
    }
  }

  const db = await mysql.createConnection(getDatabaseConfig());
  try {
    const schema = await fs.readFile(path.join(__dirname, '..', 'schema.sql'), 'utf8');
    const statements = schema.split(';').map((statement) => statement.trim()).filter(Boolean);
    for (const statement of statements) await db.query(statement);

    await ensureColumn(db, 'users', 'session_version', 'BIGINT UNSIGNED NOT NULL DEFAULT 0');
    await ensureColumn(db, 'users', 'avatar_data', 'MEDIUMTEXT NULL');
    await ensureColumn(db, 'classes', 'school_id', 'CHAR(36) NULL');
    await ensureColumn(db, 'classes', 'grade_level', 'VARCHAR(40) NULL');
    await ensureIndex(db, 'classes', 'idx_classes_school_status', 'INDEX `idx_classes_school_status` (`school_id`, `status`)');
    await ensureColumn(db, 'quizzes', 'school_id', 'CHAR(36) NULL');
    await ensureColumn(db, 'quizzes', 'class_subject_id', 'CHAR(36) NULL');
    await ensureIndex(db, 'quizzes', 'idx_quizzes_school_status', 'INDEX `idx_quizzes_school_status` (`school_id`, `status`)');
    await ensureIndex(db, 'quizzes', 'idx_quizzes_class_subject', 'INDEX `idx_quizzes_class_subject` (`class_subject_id`)');
    await ensureConstraint(db, 'quizzes', 'fk_quizzes_class_subject', 'FOREIGN KEY (class_subject_id) REFERENCES class_subjects(id) ON DELETE SET NULL');
    await db.query("ALTER TABLE quiz_questions MODIFY question_type ENUM('multiple_choice', 'multiple_select', 'true_false', 'fill_blank', 'short_answer', 'matching', 'essay', 'ordering', 'image_based', 'audio_based') NOT NULL");
    await ensureColumn(db, 'quiz_attempts', 'manual_review_needed', 'BOOLEAN NOT NULL DEFAULT FALSE');
    await ensureColumn(db, 'exam_sessions', 'duration_minutes', 'SMALLINT UNSIGNED NULL');
    await ensureColumn(db, 'exam_sessions', 'submitted_at', 'DATETIME NULL');
    await ensureColumn(db, 'exam_sessions', 'status', "ENUM('in_progress', 'submitted', 'expired', 'auto_submitted') NOT NULL DEFAULT 'in_progress'");
    await db.query("ALTER TABLE exam_sessions MODIFY status ENUM('in_progress', 'submitted', 'expired', 'auto_submitted') NOT NULL DEFAULT 'in_progress'");
    await ensureIndex(db, 'quiz_attempts', 'idx_attempt_status_started', 'INDEX `idx_attempt_status_started` (`status`, `started_at`)');
    await db.execute(`UPDATE exam_sessions es JOIN quizzes q ON q.id = es.quiz_id
                          SET es.duration_minutes = q.duration_minutes
                        WHERE es.duration_minutes IS NULL`);
    await ensureColumn(db, 'attempt_answers', 'awarded_points', 'DECIMAL(7,2) NULL');
    await ensureColumn(db, 'attempt_answers', 'feedback', 'TEXT NULL');
    await ensureColumn(db, 'attempt_answers', 'graded_by', 'CHAR(36) NULL');
    await ensureColumn(db, 'attempt_answers', 'graded_at', 'DATETIME NULL');
    await ensureConstraint(db, 'attempt_answers', 'fk_answer_grader', 'FOREIGN KEY (graded_by) REFERENCES users(id) ON DELETE SET NULL');

    const [defaultSchools] = await db.execute('SELECT id FROM schools WHERE slug = ? LIMIT 1', ['default-school']);
    const defaultSchoolId = defaultSchools[0]?.id || randomUUID();
    if (!defaultSchools.length) {
      await db.execute(
        'INSERT INTO schools (id, name, slug) VALUES (?, ?, ?)',
        [defaultSchoolId, 'Default School', 'default-school']
      );
    }

    await db.execute('UPDATE classes SET school_id = ? WHERE school_id IS NULL', [defaultSchoolId]);
    await db.execute(
      `UPDATE quizzes q
         LEFT JOIN classes c ON c.id = q.class_id
          SET q.school_id = COALESCE(c.school_id, ?)
        WHERE q.school_id IS NULL`,
      [defaultSchoolId]
    );
    await db.query('ALTER TABLE classes MODIFY school_id CHAR(36) NOT NULL');
    await db.query('ALTER TABLE quizzes MODIFY school_id CHAR(36) NOT NULL');
    await ensureConstraint(db, 'classes', 'fk_classes_school', 'FOREIGN KEY (school_id) REFERENCES schools(id) ON DELETE RESTRICT');
    await ensureConstraint(db, 'quizzes', 'fk_quizzes_school', 'FOREIGN KEY (school_id) REFERENCES schools(id) ON DELETE RESTRICT');
    await db.execute(
      `INSERT IGNORE INTO school_memberships (school_id, user_id, role)
       SELECT ?, u.id, u.role
         FROM users u
        WHERE NOT EXISTS (
          SELECT 1 FROM school_memberships m WHERE m.user_id = u.id
        )`,
      [defaultSchoolId]
    );

    const ensureClassSubject = async (classId, subjectName) => {
      const normalizedSubject = String(subjectName || '').trim();
      if (!normalizedSubject) return null;
      const [existing] = await db.execute(
        'SELECT id FROM class_subjects WHERE class_id = ? AND subject_name = ? LIMIT 1',
        [classId, normalizedSubject]
      );
      if (existing.length) return existing[0].id;
      const id = randomUUID();
      await db.execute(
        'INSERT INTO class_subjects (id, class_id, subject_name) VALUES (?, ?, ?)',
        [id, classId, normalizedSubject]
      );
      return id;
    };

    const [legacyClassSubjects] = await db.execute(
      `SELECT id AS class_id, subject AS subject_name FROM classes
        UNION
       SELECT class_id, subject AS subject_name FROM quizzes
        WHERE class_id IS NOT NULL`
    );
    for (const row of legacyClassSubjects) {
      await ensureClassSubject(row.class_id, row.subject_name);
    }

    await db.execute(
      `INSERT IGNORE INTO class_subject_teachers (class_subject_id, teacher_id, status)
       SELECT cs.id, cm.user_id, 'active'
         FROM class_memberships cm
         JOIN classes c ON c.id = cm.class_id
         JOIN class_subjects cs ON cs.class_id = c.id AND TRIM(cs.subject_name) = TRIM(c.subject)
         JOIN school_memberships sm ON sm.school_id = c.school_id
                                   AND sm.user_id = cm.user_id
                                   AND sm.role = 'teacher'
                                   AND sm.status = 'active'
        WHERE cm.member_role = 'teacher'`
    );
    await db.execute(
      `INSERT IGNORE INTO class_subject_teachers (class_subject_id, teacher_id, status)
       SELECT cs.id, q.owner_id, 'active'
         FROM quizzes q
         JOIN class_subjects cs ON cs.class_id = q.class_id AND TRIM(cs.subject_name) = TRIM(q.subject)
         JOIN school_memberships sm ON sm.school_id = q.school_id
                                   AND sm.user_id = q.owner_id
                                   AND sm.role = 'teacher'
                                   AND sm.status = 'active'
        WHERE q.class_id IS NOT NULL`
    );
    await db.execute(
      `UPDATE quizzes q
         JOIN class_subjects cs ON cs.class_id = q.class_id AND TRIM(cs.subject_name) = TRIM(q.subject)
          SET q.class_subject_id = cs.id
        WHERE q.class_id IS NOT NULL AND q.class_subject_id IS NULL`
    );

    const [[unassignedQuizzes]] = await db.query(
      'SELECT COUNT(*) AS count FROM quizzes WHERE class_subject_id IS NULL'
    );
    if (Number(unassignedQuizzes.count) > 0) {
      console.warn(
        `${unassignedQuizzes.count} legacy quiz(es) have no class subject and were preserved. ` +
        'Assign them to a class subject before teachers can manage them.'
      );
    }

    await ensureColumn(db, 'announcements', 'school_id', 'CHAR(36) NULL');
    await db.execute(
      `UPDATE announcements a
         LEFT JOIN (
           SELECT user_id, MIN(school_id) AS school_id
             FROM school_memberships
            WHERE status = 'active'
            GROUP BY user_id
         ) m ON m.user_id = a.created_by
          SET a.school_id = COALESCE(m.school_id, ?)
        WHERE a.school_id IS NULL`,
      [defaultSchoolId]
    );
    await db.query('ALTER TABLE announcements MODIFY school_id CHAR(36) NOT NULL');
    await ensureConstraint(db, 'announcements', 'fk_announcement_school', 'FOREIGN KEY (school_id) REFERENCES schools(id) ON DELETE CASCADE');
    await db.execute(
      `INSERT IGNORE INTO user_notifications
         (id, school_id, user_id, type, title, body, dedupe_key, read_at, created_at)
       SELECT UUID(), a.school_id, sm.user_id, 'announcement', a.title, LEFT(a.body, 500),
              CONCAT('announcement:', a.id), a.created_at, a.created_at
         FROM announcements a
         JOIN school_memberships sm ON sm.school_id = a.school_id AND sm.status = 'active'`
    );
    console.log(`Database "${database}" is ready.`);
  } finally {
    await db.end();
  }
}

migrate().catch((error) => {
  console.error(`Database migration failed: ${error.message}`);
  process.exitCode = 1;
});
