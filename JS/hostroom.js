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

  const ui = {
    list: el('people'), state: el('callState'), mic: el('micBtn'), sound: el('soundBtn'),
    cam: el('camBtn'), data: el('dataBtn'), note: el('callNote'), videos: el('videos'),
    rec: el('recBadge')
  }
  const STATUS = {
    approved: 'Not arrived yet',
    waiting: 'In the waiting room',
    connected: 'In the call',
    disconnected: 'Disconnected',
    removed: 'Removed'
  };
  const ROLE = { employer: 'Employer', candidate: 'Potential employee' };
  const timeOnly = (iso) => new Date(iso).toLocaleTimeString('en-GB', {
    timeZone: TZ, hour: '2-digit', minute: '2-digit'
  });
  const base = '/api/interviews/' + encodeURIComponent(id);
  let inCall = false;

  async function act(path, confirmText, body) {
    if (confirmText && !confirm(confirmText)) return;
    errBox.textContent = '';
    try {
      await api(base + path, {
        method: 'POST',
        body: body ? JSON.stringify(body) : undefined
      });
    } catch (err) {
      errBox.textContent = err.message;
    }
    refresh();
  }

  function button(text, cls, onClick) {
    const b = document.createElement('button');
    b.textContent = text;
    if (cls) b.className = cls;
    b.addEventListener('click', onClick);
    return b;
  }

  async function refresh() {
    try {
      const { interview: iv, participants } = await api(base + '/room');

      el('ivTitle').textContent = iv.title;
      el('ivWhen').textContent = fmt(iv.scheduled_start) + ' → ' + fmt(iv.scheduled_end);
      el('ivState').textContent = 'Status: ' + iv.status +
        (iv.window_open ? ' · room open' : ' · room opens ' + fmt(iv.opens_at));
      el('liveControls').hidden = iv.status !== 'live';
      if (!inCall) {
        el('startBtn').textContent =
          iv.status === 'live' ? 'Rejoin the call' : 'Start interview and join';
        el('startBtn').hidden = ['ended', 'cancelled'].includes(iv.status);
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
        badge.className = 'badge' + (['waiting', 'connected'].includes(p.status) ? ' open' : '');
        badge.textContent =
          p.status === 'approved' && p.admitted ? 'Admitted' : (STATUS[p.status] || p.status);
        const role = document.createElement('div');
        role.className = 'note';
        role.textContent = ROLE[p.role] || '';
        card.append(name, badge, role);

        const times = [];
        if (p.joined_at) times.push('Joined ' + timeOnly(p.joined_at));
        if (p.left_at) times.push('Left ' + timeOnly(p.left_at));
        if (times.length) {
          const t = document.createElement('div');
          t.className = 'note';
          t.textContent = times.join(' · ');
          card.append(t);
        }

        const actions = document.createElement('div');
        actions.className = 'actions';
        const pBase = '/participants/' + p.id;

        if (!p.admitted && ['approved', 'waiting'].includes(p.status)) {
          actions.append(button('Admit', '', () => act(pBase + '/admit')));
        }
        if (p.status === 'connected') {
          actions.append(button('Mute', '', () => act(pBase + '/mute')));
        }
        if (p.status !== 'removed') {
          actions.append(button('Remove', 'danger', () =>
            act(pBase + '/remove', 'Remove ' + p.display_name + ' from this interview?')));
        }
        if (actions.children.length) card.append(actions);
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
      const { token, url } = await api(base + '/join-as-host', { method: 'POST' });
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
            if (typeof ensureRecording === 'function') ensureRecording();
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
  el('camBtn').onclick = () => Call.toggleCamera().catch(() => {
    errBox.textContent = 'Could not start the camera. Check your browser permissions.';
  });
  el('dataBtn').onclick = () => Call.setAudioOnly(!Call.audioOnly);
  el('soundBtn').onclick = () => Call.startAudio().catch(() => {});
  el('leaveBtn').onclick = () => {
    if (confirm('Leave the call? If you do not rejoin within 60 seconds, the interview will end for everyone.')) {
      Call.leave();
    }
  };
  el('extendBtn').onclick = () => act('/extend', null, { minutes: 15 });
  el('endBtn').onclick = () =>
    act('/end', 'End the interview for everyone? This cannot be undone.');

  await refresh();
  setInterval(refresh, 5000);
})();
