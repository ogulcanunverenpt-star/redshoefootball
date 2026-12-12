const sqlite3 = require('sqlite3').verbose();
const os = require('os');
const path = require('path');

// Vercel's app directory is read-only, so there the database lives in the temp folder (it does not persist across cold starts).
const dbPath = process.env.DATABASE_PATH
  || (process.env.VERCEL ? path.join(os.tmpdir(), 'database.sqlite') : path.resolve(__dirname, '../database.sqlite'));
const db = new sqlite3.Database(dbPath, (err) => {
  if (err) {
    console.error('Error opening SQLite database:', err.message);
  } else {
    console.log('Connected to SQLite database at:', dbPath);
  }
});

db.serialize(() => {
  db.run(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      email TEXT UNIQUE NOT NULL,
      password TEXT NOT NULL,
      date DATETIME DEFAULT CURRENT_TIMESTAMP
    )
  `);
  // Existing databases predate display_name; the error for an existing column is expected and ignored.
  db.run('ALTER TABLE users ADD COLUMN display_name TEXT', () => {});

  db.run(`
    CREATE TABLE IF NOT EXISTS rooms (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      room_id TEXT UNIQUE NOT NULL,
      created_by TEXT NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )
  `);
});

module.exports = db;
