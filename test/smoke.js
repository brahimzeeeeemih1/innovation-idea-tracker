// simple smoke test: starts the server on a test port with a temp database
// and checks auth, roles, ideas, votes, threaded comments and stats
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const PORT = 3100;
const base = 'http://localhost:' + PORT;
const dbFile = path.join(os.tmpdir(), 'idea-tracker-test-' + process.pid + '.db');

let failures = 0;
function check(name, ok) {
  console.log((ok ? 'OK  ' : 'FAIL') + ' ' + name);
  if (!ok) { failures++; process.exitCode = 1; }
}

// tiny client that keeps the session cookie
function client() {
  let cookie = '';
  return async (url, options = {}) => {
    const res = await fetch(base + url, {
      ...options,
      headers: { 'Content-Type': 'application/json', Cookie: cookie, ...(options.headers || {}) }
    });
    const setCookie = res.headers.get('set-cookie');
    if (setCookie) cookie = setCookie.split(';')[0];
    return res;
  };
}

async function main() {
  const server = spawn('node', [path.join(__dirname, '..', 'src', 'server.js')], {
    env: { ...process.env, PORT: String(PORT), DB_PATH: dbFile },
    stdio: 'ignore'
  });

  try {
    for (let i = 0; i < 50; i++) {
      try {
        const r = await fetch(base + '/');
        if (r.ok) break;
      } catch (e) { /* not up yet */ }
      await new Promise(r => setTimeout(r, 200));
    }

    const anon = client();
    const home = await anon('/');
    check('homepage loads', home.status === 200);
    check('ideas need login', (await anon('/api/ideas')).status === 401);

    // register a new submitter
    const student = client();
    const reg = await student('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({ username: 'tester', email: 'tester@test.dz', password: 'secret1' })
    });
    const regUser = await reg.json();
    check('register', reg.status === 201 && regUser.role === 'submitter');

    const dup = await client()('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({ username: 'tester', email: 'other@test.dz', password: 'secret1' })
    });
    check('duplicate username rejected', dup.status === 409);

    const wrong = await client()('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username: 'tester', password: 'wrong-pass' })
    });
    check('wrong password rejected', wrong.status === 401);

    const me = await (await student('/api/auth/me')).json();
    check('session works', me.username === 'tester');

    const list = await (await student('/api/ideas')).json();
    check('ideas list is not empty', Array.isArray(list) && list.length > 0);

    const categories = await (await student('/api/categories')).json();
    check('brief categories present',
      ['Technology', 'Process Improvement', 'Customer Experience'].every(c => categories.includes(c)));

    // submit with a brand new category (dynamic categories)
    const created = await student('/api/ideas', {
      method: 'POST',
      body: JSON.stringify({
        title: 'Test idea from smoke test',
        description: 'Created by the test script',
        category: 'Robotics',
        tags: 'test'
      })
    });
    const idea = await created.json();
    check('create idea with new category',
      created.status === 201 && idea.id > 0 && idea.author === 'tester' && idea.submitter_id === me.id);

    // upvote, then change to downvote, then remove it
    let vote = await (await student(`/api/ideas/${idea.id}/vote`, {
      method: 'POST', body: JSON.stringify({ type: 'up' })
    })).json();
    check('upvote', vote.upvotes === 1 && vote.my_vote === 'up');

    vote = await (await student(`/api/ideas/${idea.id}/vote`, {
      method: 'POST', body: JSON.stringify({ type: 'down' })
    })).json();
    check('change to downvote', vote.upvotes === 0 && vote.downvotes === 1);

    vote = await (await student(`/api/ideas/${idea.id}/vote`, {
      method: 'POST', body: JSON.stringify({ type: 'down' })
    })).json();
    check('vote again removes it', vote.downvotes === 0 && vote.my_vote === null);

    // threaded comments: comment + reply
    const commentRes = await student(`/api/ideas/${idea.id}/comments`, {
      method: 'POST', body: JSON.stringify({ text: 'Nice idea' })
    });
    const comment = await commentRes.json();
    check('add comment', commentRes.status === 201 && comment.author === 'tester');

    const replyRes = await student(`/api/ideas/${idea.id}/comments`, {
      method: 'POST', body: JSON.stringify({ text: 'I agree', parent_id: comment.id })
    });
    const reply = await replyRes.json();
    check('reply to comment (threaded)', replyRes.status === 201 && reply.parent_id === comment.id);

    // a submitter cannot change status; a reviewer can
    const forbidden = await student(`/api/ideas/${idea.id}/status`, {
      method: 'PATCH', body: JSON.stringify({ status: 'Approved' })
    });
    check('submitter cannot change status', forbidden.status === 403);

    const reviewer = client();
    await reviewer('/api/auth/login', {
      method: 'POST', body: JSON.stringify({ username: 'reviewer', password: 'reviewer123' })
    });
    const status = await (await reviewer(`/api/ideas/${idea.id}/status`, {
      method: 'PATCH', body: JSON.stringify({ status: 'Approved' })
    })).json();
    check('reviewer changes status', status.status === 'Approved');

    // admin sees users and changes a role
    const admin = client();
    await admin('/api/auth/login', {
      method: 'POST', body: JSON.stringify({ username: 'admin', password: 'admin123' })
    });
    const users = await (await admin('/api/users')).json();
    check('admin lists users', Array.isArray(users) && users.length >= 4);
    check('passwords are hashed', users.every(u => !('password_hash' in u)));

    const promoted = await (await admin(`/api/users/${me.id}/role`, {
      method: 'PATCH', body: JSON.stringify({ role: 'reviewer' })
    })).json();
    check('admin changes role', promoted.role === 'reviewer');

    const stats = await (await student('/api/stats')).json();
    check('dashboard stats', stats.total > 0 && stats.byStatus && Array.isArray(stats.topIdeas));

    const filtered = await (await student('/api/ideas?status=Approved')).json();
    check('filter by status', filtered.every(i => i.status === 'Approved'));

    await student('/api/auth/logout', { method: 'POST' });
    check('logout ends session', (await student('/api/auth/me')).status === 401);

    console.log(failures === 0 ? 'All tests passed' : failures + ' test(s) failed');
  } finally {
    server.kill();
    fs.rmSync(dbFile, { force: true });
  }
}

main();
