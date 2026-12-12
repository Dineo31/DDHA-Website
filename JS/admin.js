const cfg = window.DDHA_CONFIG;
const sb = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY);
const TZ = 'Africa/Maseru';

async function api(path, options = {}) {
  const { data } = await sb.auth.getSession();
  const token = data.session?.access_token;
  const res = await fetch(cfg.API_BASE.replace(/\/+$/, '') + path, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + token
    }
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(body.error || 'Request failed (' + res.status + ')');
    err.status = res.status;
    throw err;
  }
  return body;
}

function fmt(iso) {
  return new Date(iso).toLocaleString('en-GB', {
    timeZone: TZ, dateStyle: 'medium', timeStyle: 'short'
  });
}

// ---------- Login page ----------
const loginForm = document.getElementById('loginForm');
if (loginForm) {
  const msg = document.getElementById('message');
  loginForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    msg.textContent = 'Signing in… (the first sign-in can take up to a minute)';
    const { error } = await sb.auth.signInWithPassword({
      email: document.getElementById('email').value.trim(),
      password: document.getElementById('password').value
    });
    if (error) {
      msg.textContent = error.message === 'Invalid login credentials'
        ? 'Incorrect email or password.'
        : 'Sign-in problem: ' + error.message;
      return;
    }
    try {
      await api('/api/auth/me');
      location.href = 'dashboard.html';
    } catch (err) {
      if (err.status === 401 || err.status === 403) {
        await sb.auth.signOut();
        msg.textContent = 'This account is not authorised for the Agency dashboard.';
      } else {
        msg.textContent = 'Could not reach the server. Please try again in a minute.';
      }
    }
  });
}

// ---------- Shared setup for protected pages ----------
async function initPage() {
  document.getElementById('logoutBtn').addEventListener('click', async () => {
    await sb.auth.signOut();
    location.href = 'login.html';
  });
  try {
    const me = await api('/api/auth/me');
    document.getElementById('agentName').textContent = me.full_name;
    document.getElementById('page').hidden = false;
    return true;
  } catch (err) {
    if (err.status === 401 || err.status === 403) {
      await sb.auth.signOut();
      location.href = 'login.html';
    } else {
      document.getElementById('pageError').textContent =
        'Could not reach the server. It may be waking up; refresh in a minute.';
    }
    return false;
  }
}

// ---------- Dashboard ----------
async function loadInterviews() {
  const list = document.getElementById('upcomingList');
  const errBox = document.getElementById('pageError');
  try {
    const { interviews } = await api('/api/interviews');
    list.replaceChildren();
    if (!interviews.length) {
      list.innerHTML = '<p class="empty">None yet.</p>';
      return;
    }
    for (const iv of interviews) {
      const card = document.createElement('div');
      card.className = 'item';

      const title = document.createElement('strong');
      title.textContent = iv.title;
      const badge = document.createElement('span');
      badge.className = 'badge' + (iv.open_now ? ' open' : '');
      badge.textContent = iv.open_now ? 'Room open' : iv.status;

      const when = document.createElement('div');
      when.textContent = fmt(iv.scheduled_start) + ' → ' + fmt(iv.scheduled_end);

      const cap = document.createElement('div');
      cap.className = 'note';
      cap.textContent = 'Capacity: ' + iv.max_participants + ' (including host)';

      const actions = document.createElement('div');
      actions.className = 'actions';

      const edit = document.createElement('a');
      edit.href = 'schedule.html?id=' + encodeURIComponent(iv.id);
      edit.textContent = 'Edit';

      const cancel = document.createElement('button');
      cancel.className = 'danger';
      cancel.textContent = 'Cancel';
      cancel.addEventListener('click', async () => {
        if (!confirm('Cancel this interview?')) return;
        try {
          await api('/api/interviews/' + iv.id + '/cancel', { method: 'POST' });
          loadInterviews();
        } catch (err) {
          errBox.textContent = err.message;
        }
      });

            const manage = document.createElement('a');
      manage.href = 'interview-details.html?id=' + encodeURIComponent(iv.id);
      manage.textContent = 'Invitations';

            actions.append(manage, edit);
      if (iv.open_now || iv.status === 'live') {
        const room = document.createElement('a');
        room.href = 'interview-room.html?id=' + encodeURIComponent(iv.id);
        room.textContent = 'Open room';
        actions.append(room);
      }
      actions.append(cancel);
      card.append(title, badge, when, cap, actions);
      list.append(card);
    }
  } catch (err) {
    errBox.textContent = 'Could not load interviews: ' + err.message;
  }
}

// ---------- Schedule / edit form ----------
async function setupScheduleForm() {
  const editId = new URLSearchParams(location.search).get('id');
  const form = document.getElementById('interviewForm');
  const msg = document.getElementById('message');
  const el = (id) => document.getElementById(id);

  if (editId) {
    document.getElementById('formTitle').textContent = 'Edit interview';
    try {
      const { interview: iv } = await api('/api/interviews/' + editId);
      const start = new Date(iv.scheduled_start);
      const end = new Date(iv.scheduled_end);
      const timeOpts = { timeZone: TZ, hour: '2-digit', minute: '2-digit' };
      el('title').value = iv.title;
      el('description').value = iv.description || '';
      el('date').value = start.toLocaleDateString('en-CA', { timeZone: TZ });
      el('startTime').value = start.toLocaleTimeString('en-GB', timeOpts);
      el('endTime').value = end.toLocaleTimeString('en-GB', timeOpts);
      el('maxParticipants').value = iv.max_participants;
    } catch (err) {
      msg.textContent = 'Could not load this interview: ' + err.message;
      return;
    }
  }

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    msg.textContent = '';
    const date = el('date').value;
    const payload = {
      title: el('title').value,
      description: el('description').value,
      scheduled_start: date + 'T' + el('startTime').value + ':00+02:00',
      scheduled_end: date + 'T' + el('endTime').value + ':00+02:00',
      max_participants: Number(el('maxParticipants').value)
    };
    el('saveBtn').disabled = true;
    try {
      await api(editId ? '/api/interviews/' + editId : '/api/interviews', {
        method: editId ? 'PATCH' : 'POST',
        body: JSON.stringify(payload)
      });
      location.href = 'dashboard.html';
    } catch (err) {
      msg.textContent = err.message;
      el('saveBtn').disabled = false;
    }
  });
}

// ---------- Start the right page ----------
const pageName = document.body.dataset.page;
if (pageName === 'dashboard') {
  initPage().then((ok) => {
    if (!ok) return;
    loadInterviews();
        
    if (typeof loadApprovals === 'function') loadApprovals();
    if (typeof loadRecentRecordings === 'function') loadRecentRecordings();
  });
}
if (pageName === 'schedule') initPage().then((ok) => ok && setupScheduleForm());
