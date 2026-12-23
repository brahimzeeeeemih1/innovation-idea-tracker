// Innovation Idea Tracker - mini project, Innovation Management
// simple express server + sqlite, no build step needed
const express = require('express');
const path = require('path');
const db = require('./db');
const auth = require('./auth');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json());
app.get('/healthz', (req, res) => res.json({ ok: true }));
app.use(express.static(path.join(__dirname, '..', 'public')));

const STATUSES = ['New', 'Under Review', 'Approved', 'Rejected', 'Implemented'];
const ROLES = ['submitter', 'reviewer', 'admin'];
// predefined categories from the brief + campus categories;
// users can also create a new category when submitting an idea
const CATEGORIES = ['Technology', 'Process Improvement', 'Customer Experience',
  'Education', 'Campus Life', 'Environment', 'Services', 'Other'];

// ---------- authentication ----------
app.post('/api/auth/register', (req, res) => {
  const { username, email, password } = req.body || {};
  if (!username || !email || !password) {
    return res.status(400).json({ error: 'Username, email and password are required' });
  }
  if (password.length < 6) {
    return res.status(400).json({ error: 'Password must be at least 6 characters' });
  }
  const exists = db.prepare('SELECT id FROM users WHERE username = ? OR email = ?')
    .get(username.trim(), email.trim());
  if (exists) return res.status(409).json({ error: 'Username or email already used' });
  // new accounts are always submitters; an admin can change the role later
  const info = db.prepare(
    'INSERT INTO users (username, email, password_hash, role) VALUES (?, ?, ?, ?)'
  ).run(username.trim(), email.trim(), auth.hashPassword(password), 'submitter');
  const user = db.prepare('SELECT id, username, email, role FROM users WHERE id = ?')
    .get(info.lastInsertRowid);
  auth.createSession(res, user.id);
  res.status(201).json(user);
});

app.post('/api/auth/login', (req, res) => {
  const { username, password } = req.body || {};
  const row = db.prepare('SELECT * FROM users WHERE username = ? OR email = ?')
    .get(String(username || '').trim(), String(username || '').trim());
  if (!row || !auth.checkPassword(String(password || ''), row.password_hash)) {
    return res.status(401).json({ error: 'Wrong username or password' });
  }
  auth.createSession(res, row.id);
  res.json({ id: row.id, username: row.username, email: row.email, role: row.role });
});

app.post('/api/auth/logout', (req, res) => {
  auth.destroySession(req, res);
  res.json({ ok: true });
});

app.get('/api/auth/me', (req, res) => {
  const user = auth.currentUser(req);
  if (!user) return res.status(401).json({ error: 'Not logged in' });
  res.json(user);
});

// everything below needs a logged-in user (brief: only authorized
// users can submit and interact with ideas)
app.use('/api', auth.requireLogin);

// ---------- admin: user roles ----------
app.get('/api/users', auth.requireRole('admin'), (req, res) => {
  res.json(db.prepare('SELECT id, username, email, role, created_at FROM users ORDER BY id').all());
});

app.patch('/api/users/:id/role', auth.requireRole('admin'), (req, res) => {
  const { role } = req.body || {};
  if (!ROLES.includes(role)) return res.status(400).json({ error: 'Unknown role' });
  const info = db.prepare('UPDATE users SET role = ? WHERE id = ?').run(role, req.params.id);
  if (info.changes === 0) return res.status(404).json({ error: 'User not found' });
  res.json(db.prepare('SELECT id, username, email, role FROM users WHERE id = ?').get(req.params.id));
});

// predefined categories + categories created by users
app.get('/api/categories', (req, res) => {
  const used = db.prepare('SELECT DISTINCT category FROM ideas').all().map(r => r.category);
  res.json([...new Set([...CATEGORIES, ...used])].sort());
});

// list ideas, with optional filters; includes vote counts and my vote
app.get('/api/ideas', (req, res) => {
  const { category, status, q } = req.query;
  let sql = `
    SELECT ideas.*,
      (SELECT COUNT(*) FROM votes WHERE idea_id = ideas.id AND vote_type = 'up') AS upvotes,
      (SELECT COUNT(*) FROM votes WHERE idea_id = ideas.id AND vote_type = 'down') AS downvotes,
      (SELECT vote_type FROM votes WHERE idea_id = ideas.id AND user_id = ?) AS my_vote
    FROM ideas WHERE 1=1`;
  const params = [req.user.id];
  if (category) { sql += ' AND category = ?'; params.push(category); }
  if (status) { sql += ' AND status = ?'; params.push(status); }
  if (q) {
    sql += ' AND (title LIKE ? OR description LIKE ? OR tags LIKE ?)';
    const like = '%' + q + '%';
    params.push(like, like, like);
  }
  sql += ' ORDER BY (votes + upvotes - downvotes) DESC, created_at DESC';
  res.json(db.prepare(sql).all(...params));
});

// one idea with its threaded comments
app.get('/api/ideas/:id', (req, res) => {
  const idea = db.prepare('SELECT * FROM ideas WHERE id = ?').get(req.params.id);
  if (!idea) return res.status(404).json({ error: 'Idea not found' });
  const comments = db.prepare(
    'SELECT * FROM comments WHERE idea_id = ? ORDER BY created_at ASC, id ASC'
  ).all(req.params.id);
  res.json({ ...idea, comments });
});

// add a new idea (author = logged-in user)
app.post('/api/ideas', (req, res) => {
  const { title, description, category, tags } = req.body || {};
  if (!title || !description || !category) {
    return res.status(400).json({ error: 'Title, description and category are required' });
  }
  const info = db.prepare(
    'INSERT INTO ideas (title, description, category, tags, author, submitter_id) VALUES (?, ?, ?, ?, ?, ?)'
  ).run(title.trim(), description.trim(), category.trim(), (tags || '').trim(),
        req.user.username, req.user.id);
  const idea = db.prepare('SELECT * FROM ideas WHERE id = ?').get(info.lastInsertRowid);
  res.status(201).json(idea);
});

// upvote / downvote; voting again with the same type removes the vote,
// voting with the other type changes it. One vote per user per idea.
app.post('/api/ideas/:id/vote', (req, res) => {
  const { type } = req.body || {};
  if (!['up', 'down'].includes(type)) {
    return res.status(400).json({ error: 'Vote type must be up or down' });
  }
  const idea = db.prepare('SELECT id FROM ideas WHERE id = ?').get(req.params.id);
  if (!idea) return res.status(404).json({ error: 'Idea not found' });
  const old = db.prepare('SELECT * FROM votes WHERE idea_id = ? AND user_id = ?')
    .get(req.params.id, req.user.id);
  if (old && old.vote_type === type) {
    db.prepare('DELETE FROM votes WHERE id = ?').run(old.id);
  } else if (old) {
    db.prepare('UPDATE votes SET vote_type = ? WHERE id = ?').run(type, old.id);
  } else {
    db.prepare('INSERT INTO votes (idea_id, user_id, vote_type) VALUES (?, ?, ?)')
      .run(req.params.id, req.user.id, type);
  }
  const counts = db.prepare(`
    SELECT
      (SELECT COUNT(*) FROM votes WHERE idea_id = ? AND vote_type = 'up') AS upvotes,
      (SELECT COUNT(*) FROM votes WHERE idea_id = ? AND vote_type = 'down') AS downvotes,
      (SELECT vote_type FROM votes WHERE idea_id = ? AND user_id = ?) AS my_vote
  `).get(req.params.id, req.params.id, req.params.id, req.user.id);
  // ideas.votes keeps the starting score of the sample ideas;
  // the real score shown is votes + upvotes - downvotes
  res.json({ id: Number(req.params.id), ...counts });
});

// change the status (reviewers and administrators evaluate ideas)
app.patch('/api/ideas/:id/status', auth.requireRole('reviewer', 'admin'), (req, res) => {
  const { status } = req.body || {};
  if (!STATUSES.includes(status)) {
    return res.status(400).json({ error: 'Unknown status' });
  }
  const info = db.prepare('UPDATE ideas SET status = ? WHERE id = ?').run(status, req.params.id);
  if (info.changes === 0) return res.status(404).json({ error: 'Idea not found' });
  const idea = db.prepare('SELECT * FROM ideas WHERE id = ?').get(req.params.id);
  res.json(idea);
});

// add a comment, or a reply to a comment (threaded comments)
app.post('/api/ideas/:id/comments', (req, res) => {
  const { text, parent_id } = req.body || {};
  if (!text || !text.trim()) {
    return res.status(400).json({ error: 'Comment text is required' });
  }
  const idea = db.prepare('SELECT id FROM ideas WHERE id = ?').get(req.params.id);
  if (!idea) return res.status(404).json({ error: 'Idea not found' });
  let parentId = null;
  if (parent_id) {
    const parent = db.prepare('SELECT id FROM comments WHERE id = ? AND idea_id = ?')
      .get(parent_id, req.params.id);
    if (!parent) return res.status(400).json({ error: 'Parent comment not found' });
    parentId = parent.id;
  }
  const info = db.prepare(
    'INSERT INTO comments (idea_id, user_id, parent_id, author, text) VALUES (?, ?, ?, ?, ?)'
  ).run(req.params.id, req.user.id, parentId, req.user.username, text.trim());
  const comment = db.prepare('SELECT * FROM comments WHERE id = ?').get(info.lastInsertRowid);
  res.status(201).json(comment);
});

// numbers for the dashboard
app.get('/api/stats', (req, res) => {
  const byStatus = {};
  for (const s of STATUSES) byStatus[s] = 0;
  for (const row of db.prepare('SELECT status, COUNT(*) AS n FROM ideas GROUP BY status').all()) {
    byStatus[row.status] = row.n;
  }
  const byCategory = db.prepare(
    'SELECT category, COUNT(*) AS n FROM ideas GROUP BY category ORDER BY n DESC'
  ).all();
  const topIdeas = db.prepare(`
    SELECT ideas.id, ideas.title, ideas.category, ideas.status,
      (SELECT COUNT(*) FROM votes WHERE idea_id = ideas.id AND vote_type = 'up')
      - (SELECT COUNT(*) FROM votes WHERE idea_id = ideas.id AND vote_type = 'down')
      + ideas.votes AS score
    FROM ideas ORDER BY score DESC LIMIT 5
  `).all();
  const total = db.prepare('SELECT COUNT(*) AS n FROM ideas').get().n;
  const users = db.prepare('SELECT COUNT(*) AS n FROM users').get().n;
  res.json({ total, users, byStatus, byCategory, topIdeas });
});

app.listen(PORT, () => {
  console.log('Innovation Idea Tracker running at http://localhost:' + PORT);
});
