const inviteInfo = document.getElementById('inviteInfo');
if (inviteInfo) {
  const cfg = window.DDHA_CONFIG;
  const base = cfg.API_BASE.replace(/\/+$/, '');
  const loadState = document.getElementById('loadState');
  const status = document.getElementById('status');
  const consent = document.getElementById('consent');
  const form = document.getElementById('requestForm');
  const nameInput = document.getElementById('name');
  const token = location.hash.slice(1);
  let pollTimer = null;
  setTimeout(() => {
    if (!loadState.hidden && loadState.textContent.startsWith('Checking')) {
      loadState.textContent =
        'Still connecting… the server may be waking up. This can take up to a minute.';
    }
  }, 6000);

  const fmt = (iso) => new Date(iso).toLocaleString('en-GB', {
    timeZone: 'Africa/Maseru', dateStyle: 'medium', timeStyle: 'short'
  });

  async function call(path, options) {
    const res = await fetch(base + path, options);
    const body = await res.json().catch(() => ({}));
    return { ok: res.ok, status: res.status, body };
  }

  const requestPath = () => '/api/invite/' + encodeURIComponent(token) + '/request';

  function showState(request) {
    const st = request ? request.status : null;
    clearInterval(pollTimer);
    if (st === 'pending') {
      form.hidden = true;
      status.textContent =
        'Request sent. Waiting for the Agency to approve you. Please keep this page open.';
      pollTimer = setInterval(refresh, 15000);
    } else if (st === 'approved') {
      form.hidden = true;
            status.textContent = 'You have been approved ✓. ';
      const toRoom = document.createElement('a');
      toRoom.href = 'room.html#' + token;
      toRoom.textContent = 'Go to the waiting room';
      status.append(toRoom);
    } else if (st === 'rejected') {
      form.hidden = true;
      status.textContent = 'Your request was declined. Please contact the Agency.';
    } else {
      form.hidden = false;
      status.textContent = '';
    }
  }

  async function refresh() {
    try {
      const r = await call(requestPath());
      if (r.status === 404) {
        clearInterval(pollTimer);
        form.hidden = true;
        status.textContent = 'This invitation is no longer valid.';
      } else if (r.ok) {
        showState(r.body.request);
      }
    } catch { /* try again on the next poll */ }
  }

  (async () => {
    if (!token) {
      loadState.textContent =
        'This invitation link is incomplete. Please use the full link you were sent.';
      return;
    }
    try {
      const r = await call('/api/invite/' + encodeURIComponent(token));
      if (!r.ok) {
        loadState.textContent =
          r.body.error || 'This invitation could not be checked. Please try again.';
        return;
      }
      document.getElementById('ivTitle').textContent = r.body.interview.title;
      document.getElementById('ivWhen').textContent =
        fmt(r.body.interview.scheduled_start) + ' → ' + fmt(r.body.interview.scheduled_end);
      loadState.hidden = true;
      inviteInfo.hidden = false;
      await refresh();
    } catch {
      loadState.textContent =
        'Could not reach the server. It may be waking up. Please try again in a minute.';
    }
  })();

  document.getElementById('requestBtn').onclick = () => {
    if (nameInput.value.trim().length < 2) {
      status.textContent = 'Please enter your full name.';
      return;
    }
    status.textContent = '';
    consent.hidden = false;
  };

  document.getElementById('cancelBtn').onclick = () => {
    consent.hidden = true;
    status.textContent = 'You must accept the recording notice to join.';
  };

  document.getElementById('acceptBtn').onclick = async () => {
    const btn = document.getElementById('acceptBtn');
    btn.disabled = true;
    try {
      const r = await call(requestPath(), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ display_name: nameInput.value, consent: true })
      });
      consent.hidden = true;
      if (r.ok) showState(r.body.request);
      else status.textContent = r.body.error || 'Something went wrong. Please try again.';
    } catch {
      consent.hidden = true;
      status.textContent = 'Could not reach the server. Please try again.';
    }
    btn.disabled = false;
  };
  }
