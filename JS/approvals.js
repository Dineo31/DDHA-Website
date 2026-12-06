async function loadApprovals() {
  const list = document.getElementById('approvalList');
  const errBox = document.getElementById('pageError');
  if (!list) return;

  const norm = (s) => String(s || '').replace(/\s+/g, ' ').trim().toLowerCase();
  const ROLE = { employer: 'Employer', candidate: 'Potential employee' };

  async function review(id, action) {
    errBox.textContent = '';
    try {
      await api('/api/join-requests/' + id + '/' + action, { method: 'POST' });
    } catch (err) {
      errBox.textContent = err.message;
    }
    refresh();
  }

  function line(text, cls) {
    const d = document.createElement('div');
    if (cls) d.className = cls;
    d.textContent = text;
    return d;
  }

  async function refresh() {
    try {
      const { requests } = await api('/api/join-requests?status=pending');
      list.replaceChildren();
      if (!requests.length) {
        list.innerHTML = '<p class="empty">None yet.</p>';
        return;
      }
      for (const r of requests) {
        const card = document.createElement('div');
        card.className = 'item';

        const who = document.createElement('strong');
        who.textContent = r.display_name;
        card.append(who);

        const roleLabel = ROLE[r.invitee.role] || r.invitee.role;
        card.append(line('Invited as: ' + r.invitee.name + ' (' + roleLabel + ')', 'note'));
        card.append(line(
          norm(r.display_name) === norm(r.invitee.name)
            ? '✓ Name matches the invitation'
            : '⚠ Name differs from the invitation'));
        card.append(line(r.interview.title + ' · ' + fmt(r.interview.scheduled_start), 'note'));
        card.append(line(
          r.consent
            ? 'Recording notice accepted ' + fmt(r.consent.accepted_at) +
              ' (version ' + r.consent.policy_version + ')'
            : 'No consent record found', 'note'));

        const actions = document.createElement('div');
        actions.className = 'actions';
        const approve = document.createElement('button');
        approve.textContent = 'Approve';
        approve.addEventListener('click', () => review(r.id, 'approve'));
        const reject = document.createElement('button');
        reject.className = 'danger';
        reject.textContent = 'Reject';
        reject.addEventListener('click', () => review(r.id, 'reject'));
        actions.append(approve, reject);

        card.append(actions);
        list.append(card);
      }
    } catch (err) {
      errBox.textContent = 'Could not load approvals: ' + err.message;
    }
  }

  await refresh();
  setInterval(refresh, 20000);
}
