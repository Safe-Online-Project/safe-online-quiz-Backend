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

    await ensureColumn(db, 'classes', 'school_id', 'CHAR(36) NULL');
    await ensureColumn(db, 'quizzes', 'school_id', 'CHAR(36) NULL');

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
    console.log(`Database "${database}" is ready.`);
  } finally {
    await db.end();
  }
}

migrate().catch((error) => {
  console.error(`Database migration failed: ${error.message}`);
  process.exitCode = 1;
});
