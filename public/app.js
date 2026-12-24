// frontend logic: login, ideas, filters, voting, threaded comments, dashboard
const STATUSES = ['New', 'Under Review', 'Approved', 'Rejected', 'Implemented'];
const ROLES = ['submitter', 'reviewer', 'admin'];

const ideaList = document.getElementById('ideaList');
const emptyMsg = document.getElementById('emptyMsg');
let me = null;

function canReview() {
  return me && (me.role === 'reviewer' || me.role === 'admin');
}

// small helper to avoid html injection from user text
function esc(text) {
  const div = document.createElement('div');
  div.textContent = text == null ? '' : text;
  return div.innerHTML;
}

function badgeClass(status) {
  return 'badge badge-' + status.replace(' ', '');
}

// ---------- login / register ----------
async function checkLogin() {
  const res = await fetch('/api/auth/me');
  if (res.ok) {
    me = await res.json();
    showApp();
  } else {
    me = null;
    document.getElementById('authCard').hidden = false;
    document.getElementById('appArea').hidden = true;
    document.getElementById('userBox').hidden = true;
  }
}

async function showApp() {
  document.getElementById('authCard').hidden = true;
  document.getElementById('appArea').hidden = false;
  document.getElementById('userBox').hidden = false;
  document.getElementById('userInfo').textContent =
    me.username + ' (' + me.role + ')';
  document.getElementById('usersCard').hidden = me.role !== 'admin';
  await loadCategories();
  await refresh();
  if (me.role === 'admin') loadUsers();
}

document.getElementById('authSwitch').addEventListener('click', () => {
  const login = document.getElementById('loginForm');
  const register = document.getElementById('registerForm');
  const toRegister = !login.hidden;
  login.hidden = toRegister;
  register.hidden = !toRegister;
  document.getElementById('authTitle').textContent = toRegister ? 'Register' : 'Log in';
  document.getElementById('authSwitchText').textContent =
    toRegister ? 'Already have an account?' : 'No account yet?';
  document.getElementById('authSwitch').textContent = toRegister ? 'Log in' : 'Register';
});

document.getElementById('loginForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  const msg = document.getElementById('loginMsg');
  const res = await fetch('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      username: document.getElementById('loginName').value.trim(),
      password: document.getElementById('loginPassword').value
    })
  });
  if (res.ok) {
    me = await res.json();
    msg.textContent = '';
    showApp();
  } else {
    const data = await res.json();
    msg.textContent = data.error || 'Login failed';
    msg.style.color = 'var(--color-text-error)';
  }
});

document.getElementById('registerForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  const msg = document.getElementById('registerMsg');
  const res = await fetch('/api/auth/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      username: document.getElementById('regName').value.trim(),
      email: document.getElementById('regEmail').value.trim(),
      password: document.getElementById('regPassword').value
    })
  });
  if (res.ok) {
    me = await res.json();
    msg.textContent = '';
    showApp();
  } else {
    const data = await res.json();
    msg.textContent = data.error || 'Registration failed';
    msg.style.color = 'var(--color-text-error)';
  }
});

document.getElementById('logoutBtn').addEventListener('click', async () => {
  await fetch('/api/auth/logout', { method: 'POST' });
  me = null;
  checkLogin();
});

// ---------- categories ----------
async function loadCategories() {
  const res = await fetch('/api/categories');
  if (!res.ok) return;
  const categories = await res.json();
  document.getElementById('fCategory').innerHTML =
    categories.map(c => `<option>${esc(c)}</option>`).join('');
  const filter = document.getElementById('filterCategory');
  const current = filter.value;
  filter.innerHTML = '<option value="">All categories</option>' +
    categories.map(c => `<option>${esc(c)}</option>`).join('');
  filter.value = current;
}

// ---------- dashboard ----------
async function loadStats() {
  const res = await fetch('/api/stats');
  if (!res.ok) return;
  const stats = await res.json();

  document.getElementById('statusCards').innerHTML = STATUSES.map(s =>
    `<div class="status-card"><div class="num">${stats.byStatus[s]}</div><div class="lbl">${s}</div></div>`
  ).join('');

  document.getElementById('categoryList').innerHTML = stats.byCategory.length
    ? stats.byCategory.map(c => `<li>${esc(c.category)}: ${c.n}</li>`).join('')
    : '<li>No ideas yet</li>';

  document.getElementById('topList').innerHTML = stats.topIdeas.length
    ? stats.topIdeas.map(i => `<li>${esc(i.title)} (score ${i.score})</li>`).join('')
    : '<li>No ideas yet</li>';
}

// ---------- ideas ----------
async function loadIdeas() {
  const params = new URLSearchParams();
  const q = document.getElementById('searchBox').value.trim();
  const category = document.getElementById('filterCategory').value;
  const status = document.getElementById('filterStatus').value;
  if (q) params.set('q', q);
  if (category) params.set('category', category);
  if (status) params.set('status', status);

  const res = await fetch('/api/ideas?' + params.toString());
  if (!res.ok) return;
  const ideas = await res.json();

  emptyMsg.hidden = ideas.length > 0;
  ideaList.innerHTML = ideas.map(idea => {
    const score = idea.votes + idea.upvotes - idea.downvotes;
    return `
    <article class="idea" id="idea-${idea.id}">
      <div class="idea-head">
        <h3>${esc(idea.title)}</h3>
        <span class="${badgeClass(idea.status)}">${esc(idea.status)}</span>
      </div>
      <p>${esc(idea.description)}</p>
      <div class="meta">
        Category: ${esc(idea.category)} &middot; by ${esc(idea.author)} &middot; ${esc(idea.created_at)}
        ${idea.tags ? `<br><span class="tags">#${esc(idea.tags.split(',').map(t => t.trim()).join(' #'))}</span>` : ''}
      </div>
      <div class="idea-actions">
        <button class="vote-btn ${idea.my_vote === 'up' ? 'voted' : ''}" onclick="vote(${idea.id}, 'up')">&#9650; ${idea.upvotes}</button>
        <span class="score">score ${score}</span>
        <button class="vote-btn ${idea.my_vote === 'down' ? 'voted' : ''}" onclick="vote(${idea.id}, 'down')">&#9660; ${idea.downvotes}</button>
        <button class="link-btn" onclick="toggleComments(${idea.id})">Comments</button>
        ${canReview() ? `
          <label>Change status:
            <select class="status-select" onchange="changeStatus(${idea.id}, this.value)">
              ${STATUSES.map(s => `<option ${s === idea.status ? 'selected' : ''}>${s}</option>`).join('')}
            </select>
          </label>` : ''}
      </div>
      <div class="comments" id="comments-${idea.id}" hidden></div>
    </article>`;
  }).join('');
}

async function refresh() {
  await loadStats();
  await loadIdeas();
}

async function vote(id, type) {
  await fetch(`/api/ideas/${id}/vote`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ type })
  });
  refresh();
}

async function changeStatus(id, status) {
  await fetch(`/api/ideas/${id}/status`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ status })
  });
  refresh();
}

// ---------- threaded comments ----------
function commentHtml(comment, children) {
  const replies = (children[comment.id] || [])
    .map(c => commentHtml(c, children)).join('');
  return `
    <div class="comment">
      <b>${esc(comment.author)}:</b> ${esc(comment.text)}
      <button class="link-btn reply-btn" onclick="showReply(${comment.idea_id}, ${comment.id})">Reply</button>
      <div id="reply-${comment.id}"></div>
      ${replies ? `<div class="replies">${replies}</div>` : ''}
    </div>`;
}

async function toggleComments(id) {
  const box = document.getElementById('comments-' + id);
  if (!box.hidden) { box.hidden = true; return; }
  await loadComments(id);
  box.hidden = false;
}

async function loadComments(id) {
  const box = document.getElementById('comments-' + id);
  const res = await fetch(`/api/ideas/${id}`);
  const idea = await res.json();

  const children = {};
  const roots = [];
  for (const c of idea.comments) {
    if (c.parent_id) {
      (children[c.parent_id] = children[c.parent_id] || []).push(c);
    } else {
      roots.push(c);
    }
  }

  box.innerHTML = `
    ${roots.length
      ? roots.map(c => commentHtml(c, children)).join('')
      : '<div class="comment">No comments yet. Be the first to comment.</div>'}
    <form class="comment-form" onsubmit="addComment(event, ${id}, null)">
      <input type="text" name="text" placeholder="Write a comment..." required>
      <button type="submit" class="btn">Send</button>
    </form>
  `;
}

function showReply(ideaId, commentId) {
  document.getElementById('reply-' + commentId).innerHTML = `
    <form class="comment-form" onsubmit="addComment(event, ${ideaId}, ${commentId})">
      <input type="text" name="text" placeholder="Write a reply..." required>
      <button type="submit" class="btn">Reply</button>
    </form>`;
}

async function addComment(event, id, parentId) {
  event.preventDefault();
  const form = event.target;
  await fetch(`/api/ideas/${id}/comments`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text: form.text.value.trim(), parent_id: parentId })
  });
  loadComments(id);
}

// ---------- admin: users and roles ----------
async function loadUsers() {
  const res = await fetch('/api/users');
  if (!res.ok) return;
  const users = await res.json();
  document.getElementById('userList').innerHTML = users.map(u => `
    <div class="user-row">
      <span><b>${esc(u.username)}</b> &middot; ${esc(u.email)}</span>
      <select onchange="changeRole(${u.id}, this.value)">
        ${ROLES.map(r => `<option ${r === u.role ? 'selected' : ''}>${r}</option>`).join('')}
      </select>
    </div>`).join('');
}

async function changeRole(id, role) {
  await fetch(`/api/users/${id}/role`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ role })
  });
  loadUsers();
}

// submit new idea
document.getElementById('ideaForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  const msg = document.getElementById('formMsg');
  const newCategory = document.getElementById('fNewCategory').value.trim();
  const res = await fetch('/api/ideas', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      title: document.getElementById('fTitle').value.trim(),
      description: document.getElementById('fDescription').value.trim(),
      category: newCategory || document.getElementById('fCategory').value,
      tags: document.getElementById('fTags').value.trim()
    })
  });
  if (res.ok) {
    event.target.reset();
    msg.textContent = 'Idea added. Thank you!';
    msg.style.color = 'var(--color-text-success)';
    await loadCategories();
    refresh();
  } else {
    const data = await res.json();
    msg.textContent = data.error || 'Something went wrong';
    msg.style.color = 'var(--color-text-error)';
  }
});

// filters reload the list when they change
document.getElementById('searchBox').addEventListener('input', loadIdeas);
document.getElementById('filterCategory').addEventListener('change', loadIdeas);
document.getElementById('filterStatus').addEventListener('change', loadIdeas);

checkLogin();
