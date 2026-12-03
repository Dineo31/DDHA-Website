const cfg = window.DDHA_CONFIG;
const sb = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY);

async function api(path) {
  const { data } = await sb.auth.getSession();
  const token = data.session?.access_token;
  const res = await fetch(cfg.API_BASE + path, {
    headers: { Authorization: 'Bearer ' + token }
  });
  if (!res.ok) throw new Error('API ' + res.status);
  return res.json();
}

// ---- Login page ----
const form = document.getElementById('loginForm');
if (form) {
  const msg = document.getElementById('message');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    msg.textContent = 'Signing in… (the first sign-in can take up to a minute)';
    const { error } = await sb.auth.signInWithPassword({
      email: document.getElementById('email').value.trim(),
      password: document.getElementById('password').value
    });
            if (error) {
      msg.textContent = error.message;
      return;
            }
    }
    try {
      await api('/api/auth/me');
      location.href = 'dashboard.html';
    } catch {
      await sb.auth.signOut();
      msg.textContent = 'This account is not authorised for the Agency dashboard.';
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
