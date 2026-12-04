const inviteInfo = document.getElementById('inviteInfo');
if (inviteInfo) {
  const cfg = window.DDHA_CONFIG;
  const loadState = document.getElementById('loadState');
  const status = document.getElementById('status');
  const consent = document.getElementById('consent');
  const token = location.hash.slice(1);

  const fmt = (iso) => new Date(iso).toLocaleString('en-GB', {
    timeZone: 'Africa/Maseru', dateStyle: 'medium', timeStyle: 'short'
  });

  (async () => {
    if (!token) {
      loadState.textContent =
        'This invitation link is incomplete. Please use the full link you were sent.';
      return;
    }
    try {
      const res = await fetch(
        cfg.API_BASE.replace(/\/+$/, '') + '/api/invite/' + encodeURIComponent(token));
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        loadState.textContent =
          body.error || 'This invitation could not be checked. Please try again.';
        return;
      }
      document.getElementById('ivTitle').textContent = body.interview.title;
      document.getElementById('ivWhen').textContent =
        fmt(body.interview.scheduled_start) + ' → ' + fmt(body.interview.scheduled_end);
      loadState.hidden = true;
      inviteInfo.hidden = false;
    } catch {
      loadState.textContent =
        'Could not reach the server. It may be waking up. Please try again in a minute.';
    }
  })();

  // Demo only for now: real join requests and consent saving come in the next step
  document.getElementById('requestBtn').onclick = () => {
    if (!document.getElementById('name').value.trim()) {
      status.textContent = 'Please enter your name.';
      return;
    }
    consent.hidden = false;
  };
  document.getElementById('cancelBtn').onclick = () => {
    consent.hidden = true;
    status.textContent = 'You must accept the recording notice to join.';
  };
  document.getElementById('acceptBtn').onclick = () => {
    consent.hidden = true;
    status.textContent = 'Request sent. Waiting for Agency approval (demo only).';
  };
}
