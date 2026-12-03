const cfg = window.DDHA_CONFIG;
const sb = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY);

async function api(path) {
  const { data } = await sb.auth.getSession();
  const token = data.session?.access_token;
  const url = cfg.API_BASE.replace(/\/+$/, '') + path;
  const res = await fetch(url, {
    headers: { Authorization: 'Bearer ' + token }
  });
  if (!res.ok) {
    const body = await res.text();
    throw new Error('API ' + res.status + ' ' + body);
  }
  return res.json();
}

// ---- Login page ----
const form = document.getElementById('loginForm');
if (form) {
  const msg = document.getElementById('message');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    msg.textContent = 'v3: signing in…';

    const { error } = await sb.auth.signInWithPassword({
      email: document.getElementById('email').value.trim(),
      password: document.getElementById('password').value
    });
    if (error) {
      msg.textContent = 'v3 STAGE 1 (Supabase login): ' + error.message;
      return;
    }

    msg.textContent = 'v3: login OK, checking Agency access…';
    try {
      await api('/api/auth/me');
      location.href = 'dashboard.html';
    } catch (err) {
      msg.textContent = 'v3 STAGE 2 (backend check): ' + err.message;
    }
  });
}

// ---- Dashboard page ----
const nameEl = document.getElementById('agentName');
if (nameEl) {
  (async () => {
    try {
      const me = await api('/api/auth/me');
      nameEl.textContent = me.full_name;
      document.getElementById('dash').hidden = false;
    } catch {
      await sb.auth.signOut();
      location.href = 'login.html';
    }
  })();

  document.getElementById('logoutBtn').addEventListener('click', async () => {
    await sb.auth.signOut();
    location.href = 'login.html';
  });
}
