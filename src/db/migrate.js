const fs = require('node:fs/promises');
const path = require('node:path');
const mysql = require('mysql2/promise');
const { config } = require('../config/env');

const MIGRATIONS_DIR = path.resolve(__dirname, '../../migrations');

async function runMigrations() {
  const connection = await mysql.createConnection({
    host: config.db.host,
    port: config.db.port,
    user: config.db.user,
    password: config.db.password,
    multipleStatements: true,

    // MySQL 8 authentication fix for local development
    allowPublicKeyRetrieval: true
  });

  try {
    const dbName = config.db.database;

    if (!/^[a-zA-Z0-9_]+$/.test(dbName)) {
      throw new Error(`Invalid database name: ${dbName}`);
    }

    await connection.query(
      `CREATE DATABASE IF NOT EXISTS \`${dbName}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`
    );

    await connection.query(`USE \`${dbName}\``);

    await connection.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        id INT UNSIGNED NOT NULL AUTO_INCREMENT,
        filename VARCHAR(255) NOT NULL,
        applied_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (id),
        UNIQUE KEY uq_schema_migrations_filename (filename)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    const [appliedRows] = await connection.query(
      'SELECT filename FROM schema_migrations'
    );

    const appliedSet = new Set(
      appliedRows.map((row) => row.filename)
    );

    const entries = await fs.readdir(MIGRATIONS_DIR);
    const sqlFiles = entries
      .filter((name) => name.endsWith('.sql'))
      .sort();

    let appliedCount = 0;

    for (const filename of sqlFiles) {
      if (appliedSet.has(filename)) {
        continue;
      }

      const filePath = path.join(MIGRATIONS_DIR, filename);
      const sql = await fs.readFile(filePath, 'utf8');

      console.log(`Applying migration: ${filename}`);

      await connection.beginTransaction();

      try {
        await connection.query(sql);

        await connection.query(
          'INSERT INTO schema_migrations (filename) VALUES (?)',
          [filename]
        );

        await connection.commit();
        appliedCount += 1;
      } catch (err) {
        await connection.rollback();
        throw err;
      }
    }

    if (appliedCount === 0) {
      console.log('Database schema is already up to date.');
    } else {
      console.log(`Applied ${appliedCount} migration(s) successfully.`);
    }

  } finally {
    await connection.end();
  }
}

if (require.main === module) {
  runMigrations()
    .then(() => process.exit(0))
    .catch((err) => {
      console.error('Migration failed:', err.message);
      process.exit(1);
    });
}

module.exports = { runMigrations };