# Innovation Idea Tracker

Mini project for the Innovation Management module.
Faculty of Mathematics and Computer Science, University of Batna 2.

The application lets students submit innovation ideas for the university,
vote for the ideas they like, comment on them, and follow each idea
through its life cycle: New, Under Review, Approved, Rejected, Implemented.
A small dashboard shows how many ideas are in each status, the most
common categories, and the top rated ideas.

## How to run

You need Node.js version 22 or newer.

```
npm install
npm start
```

Then open http://localhost:3000 in the browser.

The database file is created automatically in the `data` folder on the
first run, with some sample ideas and three demo accounts so the
dashboard is not empty. To start again from zero, stop the server,
delete `data/ideas.db`, and run `npm start` again.

Run the tests with:

```
npm test
```

## User guide

### Accounts and roles

Only logged-in users can see and interact with ideas. Click **Register**
to create an account (username, email, password). New accounts have the
**submitter** role. There are three roles:

- **submitter** - submit ideas, vote, comment and reply.
- **reviewer** - everything a submitter can do, plus change the status
  of ideas (New, Under Review, Approved, Rejected, Implemented).
- **admin** - everything a reviewer can do, plus change the role of
  other users in the "Users and roles" section at the bottom.

Demo accounts for the presentation (change the passwords before any
real deployment):

| Username | Password    | Role      |
|----------|-------------|-----------|
| admin    | admin123    | admin     |
| reviewer | reviewer123 | reviewer  |
| student  | student123  | submitter |

### Submitting an idea

Fill the "Add a new idea" form: category, title, description and tags.
The category can be chosen from the list (Technology, Process
Improvement, Customer Experience, Education, Campus Life, Environment,
Services, Other) or created by typing a new one in "Or a new category".
The author name is taken from your account automatically.

### Voting

Each idea has an upvote and a downvote button with counters, and a
score (upvotes - downvotes). You have one vote per idea: clicking the
other button changes your vote, clicking the same button again removes
it. Ideas are sorted by score, so the most popular ones come first.

### Comments

Click **Comments** under an idea to read the discussion and write a
comment. **Reply** under a comment starts a threaded discussion under
that comment.

### Dashboard and filters

The dashboard shows the number of ideas in each status, the ideas by
category, and the top rated ideas. The search box and the two filters
(category, status) help to find ideas quickly.

## Technical documentation

### Technologies

- HTML, CSS and JavaScript for the interface (no framework)
- Node.js with Express for the server (the brief suggests Flask/Django;
  Express plays the same role here)
- SQLite for the database (the `node:sqlite` module built into Node.js,
  so there is nothing extra to install for the database)

### Project structure

```
src/server.js    express server and API routes
src/db.js        database creation, tables and sample data
src/auth.js      password hashing, sessions, role checks
public/          index.html, style.css, app.js
test/smoke.js    functional tests of the API (21 checks)
```

### Database schema

- `users` (id, username, email, password_hash, role, created_at)
- `ideas` (id, title, description, category, tags, author,
  submitter_id, status, votes, created_at)
- `votes` (id, idea_id, user_id, vote_type, created_at) - one row per
  user and idea, vote_type is `up` or `down`
- `comments` (id, idea_id, user_id, parent_id, author, text,
  created_at) - parent_id makes threaded replies possible
- `sessions` (token_hash, user_id, expires_at)

Passwords are never stored in plain text: they are hashed with scrypt
and a random salt (`crypto.scryptSync`). Login creates a random session
token; only its SHA-256 hash is stored in the database, and the browser
keeps the token in an HttpOnly cookie for 7 days.

### API routes

```
POST   /api/auth/register        create account (role: submitter)
POST   /api/auth/login           log in
POST   /api/auth/logout          log out
GET    /api/auth/me              current user
GET    /api/categories           predefined + user-created categories
GET    /api/ideas                list ideas (?category, ?status, ?q)
POST   /api/ideas                submit an idea
GET    /api/ideas/:id            one idea with its comments
POST   /api/ideas/:id/vote       upvote/downvote {type: "up"|"down"}
PATCH  /api/ideas/:id/status     change status (reviewer/admin)
POST   /api/ideas/:id/comments   comment or reply {text, parent_id}
GET    /api/stats                dashboard numbers
GET    /api/users                list users (admin)
PATCH  /api/users/:id/role       change a role (admin)
```

All routes except `/api/auth/*` need a logged-in user.

### Deployment notes

For a classroom demo, `npm start` on a laptop is enough. For a real
deployment (for example a small VPS or a free Node hosting), set the
`PORT` environment variable if the host requires it, change the demo
account passwords, and serve the site over HTTPS so session cookies
stay private.
