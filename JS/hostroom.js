(async function () {
  if (document.body.dataset.page !== 'hostroom') return;
  if (!(await initPage())) return;

  const el = (id) => document.getElementById(id);
  const errBox = el('pageError');
  const id = new URLSearchParams(location.search).get('id');
  if (!id) {
    errBox.textContent = 'No interview selected.';
    return;
  }

  const ui = { list: el('people'), state: el('callState'), mic: el('micBtn'), sound: el('soundBtn') };
  const STATUS = {
    approved: 'Not arrived yet',
    waiting: 'In the waiting room',
    connected: 'In the call',
    disconnected: 'Disconnected',
    removed: 'Removed'
  };
  const ROLE = { employer: 'Employer', candidate: 'Potential employee' };
  let inCall = false;

  async function refresh() {
    try {
      const { interview: iv, participants } =
        await api('/api/interviews/' + encodeURIComponent(id) + '/room');

      el('ivTitle').textContent = iv.title;
      el('ivWhen').textContent = fmt(iv.scheduled_start) + ' → ' + fmt(iv.scheduled_end);
      el('ivState').textContent = 'Status: ' + iv.status +
        (iv.window_open ? ' · room open' : ' · room opens ' + fmt(iv.opens_at));
      if (!inCall) {
        el('startBtn').textContent =
          iv.status === 'live' ? 'Rejoin the call' : 'Start interview and join';
      }

      const list = el('waitList');
      list.replaceChildren();
      if (!participants.length) {
        list.innerHTML = '<p class="empty">Nobody approved yet.</p>';
        return;
      }
      for (const p of participants) {
        const card = document.createElement('div');
        card.className = 'item';

        const name = document.createElement('strong');
        name.textContent = p.display_name;
        const badge = document.createElement('span');
        badge.className = 'badge' + (p.status === 'waiting' ? ' open' : '');
        badge.textContent = p.admitted ? 'Admitted' : (STATUS[p.status] || p.status);
        const role = document.createElement('div');
        role.className = 'note';
        role.textContent = ROLE[p.role] || '';
        card.append(name, badge, role);

        if (!p.admitted && ['approved', 'waiting'].includes(p.status)) {
          const actions = document.createElement('div');
          actions.className = 'actions';
          const admit = document.createElement('button');
          admit.textContent = 'Admit';
          admit.addEventListener('click', async () => {
            errBox.textContent = '';
            try {
              await api('/api/interviews/' + encodeURIComponent(id) +
                '/participants/' + p.id + '/admit', { method: 'POST' });
            } catch (err) { errBox.textContent = err.message; }
            refresh();
          });
          actions.append(admit);
          card.append(actions);
        }
        list.append(card);
      }
    } catch (err) {
      errBox.textContent = err.message;
    }
  }

  el('startBtn').onclick = async () => {
    if (inCall) return;
    errBox.textContent = '';
    el('startBtn').disabled = true;
    try {
      const { token, url } = await api(
        '/api/interviews/' + encodeURIComponent(id) + '/join-as-host', { method: 'POST' });
      el('callPanel').hidden = false;
      const r = await Call.join({
        url,
        token,
        onChange: (snap) => Call.render(snap, ui),
        onDisconnected: () => {
          inCall = false;
          el('callPanel').hidden = true;
          el('startBtn').hidden = false;
          el('startBtn').disabled = false;
          refresh();
        }
      });
      inCall = true;
      el('startBtn').hidden = true;
      if (r.micBlocked) {
        errBox.textContent =
          'Your microphone is blocked. Allow it in your browser settings, then rejoin.';
      }
    } catch (err) {
      errBox.textContent = err.message;
      el('callPanel').hidden = true;
      el('startBtn').disabled = false;
    }
    refresh();
  };

  el('micBtn').onclick = () => Call.toggleMic().catch(() => {
    errBox.textContent = 'Could not change the microphone.';
  });
  el('soundBtn').onclick = () => Call.startAudio().catch(() => {});
  el('leaveBtn').onclick = () => {
    if (confirm('Leave the call? The interview stays open until it is ended.')) Call.leave();
  };

  await refresh();
  setInterval(refresh, 5000);
})();
