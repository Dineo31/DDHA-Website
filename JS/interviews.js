(async function () {
  if (document.body.dataset.page !== 'details') return;
  if (!(await initPage())) return;

  const el = (id) => document.getElementById(id);
  const errBox = el('pageError');
  const interviewId = new URLSearchParams(location.search).get('id');
  const ROLE = { employer: 'Employer', candidate: 'Potential employee' };

  if (!interviewId) {
    errBox.textContent = 'No interview selected.';
    return;
  }

  // The secret goes after "#" so it is never sent to servers or other sites
  function inviteLink(token) {
    return new URL('../interview/invitation.html', location.href).href + '#' + token;
  }

  function showLink(token) {
    el('linkField').value = inviteLink(token);
    el('copyBtn').textContent = 'Copy link';
    el('linkBox').hidden = false;
    el('linkBox').scrollIntoView({ behavior: 'smooth' });
  }

  async function loadInterview() {
    const { interview: iv } = await api('/api/interviews/' + encodeURIComponent(interviewId));
    el('ivTitle').textContent = iv.title;
    el('ivWhen').textContent = fmt(iv.scheduled_start) + ' → ' + fmt(iv.scheduled_end);
    el('ivCap').textContent =
      'Capacity: ' + iv.max_participants + ' (including host) · Status: ' + iv.status;
  }

  async function loadInvites() {
    const list = el('inviteList');
    const { invitations } = await api(
      '/api/interviews/' + encodeURIComponent(interviewId) + '/invitations');
    list.replaceChildren();
    if (!invitations.length) {
      list.innerHTML = '<p class="empty">No invitations yet.</p>';
      return;
    }
    for (const inv of invitations) {
      const card = document.createElement('div');
      card.className = 'item';

      const name = document.createElement('strong');
      name.textContent = inv.invitee_name;
      const badge = document.createElement('span');
      badge.className = 'badge';
      badge.textContent = inv.effective_status;
      const role = document.createElement('div');
      role.className = 'note';
      role.textContent = ROLE[inv.invitee_role] || inv.invitee_role;

      const actions = document.createElement('div');
      actions.className = 'actions';

      const st = inv.effective_status;
      if (st === 'pending' || st === 'opened') {
        const regen = document.createElement('button');
        regen.textContent = 'New link';
        regen.addEventListener('click', async () => {
          if (!confirm('Create a new link? The old link will stop working.')) return;
          try {
            const { token } = await api('/api/invitations/' + inv.id + '/regenerate',
              { method: 'POST' });
            showLink(token);
            loadInvites();
          } catch (err) { errBox.textContent = err.message; }
        });
        actions.append(regen);
      }
      if (st === 'pending' || st === 'opened' || st === 'accepted') {
        const revoke = document.createElement('button');
        revoke.className = 'danger';
        revoke.textContent = 'Revoke';
        revoke.addEventListener('click', async () => {
          if (!confirm('Revoke this invitation?')) return;
          try {
            await api('/api/invitations/' + inv.id + '/revoke', { method: 'POST' });
            loadInvites();
          } catch (err) { errBox.textContent = err.message; }
        });
        actions.append(revoke);
      }

      card.append(name, badge, role, actions);
      list.append(card);
    }
  }

  el('inviteForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    el('inviteMsg').textContent = '';
    el('inviteBtn').disabled = true;
    try {
      const { token } = await api(
        '/api/interviews/' + encodeURIComponent(interviewId) + '/invitations',
        {
          method: 'POST',
          body: JSON.stringify({
            invitee_name: el('inviteeName').value,
            invitee_role: el('inviteeRole').value
          })
        });
      el('inviteForm').reset();
      showLink(token);
      loadInvites();
    } catch (err) {
      el('inviteMsg').textContent = err.message;
    }
    el('inviteBtn').disabled = false;
  });

  el('copyBtn').addEventListener('click', async () => {
    const field = el('linkField');
    try {
      await navigator.clipboard.writeText(field.value);
      el('copyBtn').textContent = 'Copied ✓';
    } catch {
      field.select();
      el('copyBtn').textContent = 'Now press and hold to copy';
    }
  });

  try {
    await loadInterview();
    await loadInvites();
  } catch (err) {
    errBox.textContent = 'Could not load this interview: ' + err.message;
  }
})();
