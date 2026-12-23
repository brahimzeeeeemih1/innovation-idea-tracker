// database setup using the sqlite module built into node
const { DatabaseSync } = require('node:sqlite');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const dbFile = process.env.DB_PATH || path.join(__dirname, '..', 'data', 'ideas.db');
fs.mkdirSync(path.dirname(dbFile), { recursive: true });

const db = new DatabaseSync(dbFile);

// tables from the project brief: users, ideas, votes, comments (+ sessions)
db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL UNIQUE,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'submitter',
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id),
  expires_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS ideas (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  category TEXT NOT NULL,
  tags TEXT DEFAULT '',
  author TEXT DEFAULT 'Student',
  submitter_id INTEGER REFERENCES users(id),
  status TEXT DEFAULT 'New',
  votes INTEGER DEFAULT 0,
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS votes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  idea_id INTEGER NOT NULL REFERENCES ideas(id),
  user_id INTEGER NOT NULL REFERENCES users(id),
  vote_type TEXT NOT NULL CHECK (vote_type IN ('up', 'down')),
  created_at TEXT DEFAULT (datetime('now')),
  UNIQUE (idea_id, user_id)
);
CREATE TABLE IF NOT EXISTS comments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  idea_id INTEGER NOT NULL REFERENCES ideas(id),
  user_id INTEGER REFERENCES users(id),
  parent_id INTEGER REFERENCES comments(id),
  author TEXT DEFAULT 'Student',
  text TEXT NOT NULL,
  created_at TEXT DEFAULT (datetime('now'))
);
`);

// small migrations for databases created by the first version
function addColumn(table, column, type) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all().map(c => c.name);
  if (!cols.includes(column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`);
}
addColumn('ideas', 'submitter_id', 'INTEGER');
addColumn('comments', 'user_id', 'INTEGER');
addColumn('comments', 'parent_id', 'INTEGER');

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  return salt + ':' + crypto.scryptSync(password, salt, 64).toString('hex');
}

// demo accounts so the three roles can be shown in class
// (change these passwords before any real deployment)
const demoUsers = [
  ['admin', 'admin@univ-batna2.dz', 'admin123', 'admin'],
  ['reviewer', 'reviewer@univ-batna2.dz', 'reviewer123', 'reviewer'],
  ['student', 'student@univ-batna2.dz', 'student123', 'submitter']
];
const insertUser = db.prepare(
  'INSERT OR IGNORE INTO users (username, email, password_hash, role) VALUES (?, ?, ?, ?)'
);
for (const [username, email, password, role] of demoUsers) {
  insertUser.run(username, email, hashPassword(password), role);
}

// sample ideas so the app is not empty on first run
const count = db.prepare('SELECT COUNT(*) AS n FROM ideas').get().n;
if (count === 0) {
  const insert = db.prepare(
    'INSERT INTO ideas (title, description, category, tags, author, status, votes) VALUES (?, ?, ?, ?, ?, ?, ?)'
  );
  const samples = [
    ['QR code attendance in lectures',
     'Students scan a QR code shown by the teacher at the start of the lecture instead of signing a paper sheet. Saves time and the list is ready in Excel right away.',
     'Education', 'attendance, qr, classroom', 'Amine', 'Approved', 14],
    ['Lost and found page for the faculty',
     'A simple page where students post photos of lost items (keys, cards, chargers) found in the faculty, with the place and date.',
     'Campus Life', 'students, lost items', 'Yasmine', 'Under Review', 9],
    ['Book exchange between students',
     'Students list books and printed courses they no longer need and exchange them with other students instead of buying new ones every semester.',
     'Campus Life', 'books, exchange, cost', 'Sofiane', 'New', 6],
    ['Solar chargers near the library',
     'Install a few solar charging points with USB ports outside the library so students can charge phones while studying outside.',
     'Environment', 'solar, energy, library', 'Lina', 'Under Review', 11],
    ['Canteen menu and queue info',
     'Show the daily canteen menu in the morning and let students say if the queue is long or short, so others can choose when to go.',
     'Customer Experience', 'canteen, food, queue', 'Karim', 'New', 4],
    ['Study group finder',
     'Students create small study groups by module and level before exams, with a place and time to meet in the library.',
     'Education', 'study, exams, groups', 'Nour', 'Implemented', 17],
    ['Water refill points map',
     'A map of drinking water points inside the university so students refill bottles instead of buying plastic ones.',
     'Environment', 'water, plastic, map', 'Hichem', 'Rejected', 3],
    ['Repair corner for student laptops',
     'Computer science students volunteer two afternoons a week to help other students with simple laptop problems like Windows installation and virus removal.',
     'Services', 'repair, laptops, help', 'Rania', 'Approved', 12]
  ];
  for (const s of samples) insert.run(...s);

  const addComment = db.prepare('INSERT INTO comments (idea_id, author, text) VALUES (?, ?, ?)');
  addComment.run(1, 'Yasmine', 'We tried the paper sheet in our group, it takes almost ten minutes every lecture. This would help a lot.');
  addComment.run(1, 'Karim', 'The teacher needs a way to stop students scanning the code from home. Maybe the code changes every minute.');
  addComment.run(6, 'Amine', 'Our group used it before the databases exam, it worked well.');
}

module.exports = db;
