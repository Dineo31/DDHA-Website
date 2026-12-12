(function () {
  if (document.body.dataset.page !== 'room') return;

  const cfg = window.DDHA_CONFIG;
  const base = cfg.API_BASE.replace(/\/+$/, '');
  const token = location.hash.slice(1);
  const el = (id) => document.getElementById(id);
  const ui = {
    list: el('people'), state: el('callState'), mic: el('micBtn'), sound: el('soundBtn'),
    cam: el('camBtn'), data: el('dataBtn'), note: el('callNote'), videos: el('videos'),
    rec: el('recBadge')
  };
  const fmt = (iso) => new Date(iso).toLocaleString('en-GB', {
    timeZone: 'Africa/Maseru', dateStyle: 'medium', timeStyle: 'short'
  });

  let timer = null;
  let admission = null;

  function stopPolling() { clearInterval(timer); timer = null; }
  function startPolling() { stopPolling(); poll(); timer = setInterval(poll, 5000); }

  async function poll() {
    const status = el('roomStatus');
    try {
      const res = await fetch(base + '/api/invite/' + encodeURIComponent(token) + '/room-state');
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        stopPolling();
        el('joinBtn').hidden = true;
        status.textContent = body.error || 'This invitation is no longer valid.';
        return;
      }
      if (body.interview) {
        el('title').textContent = body.interview.title;
        el('when').textContent =
          fmt(body.interview.scheduled_start) + ' → ' + fmt(body.interview.scheduled_end);
      }
      el('joinBtn').hidden = true;

      switch (body.state) {
        case 'not_approved':
          status.textContent = 'The Agency has not approved your request yet.';
          break;
        case 'not_open':
          status.textContent = 'The waiting room opens at ' + fmt(body.opens_at) + '.';
          break;
        case 'waiting':
          status.textContent = body.host_started
            ? 'You are in the waiting room. The Agency will admit you shortly.'
            : 'You are in the waiting room. The interview has not started yet.';
          break;
        case 'admitted':
          stopPolling();
          admission = { url: body.url, token: body.token };
          status.textContent = 'The Agency has admitted you. Tap the button to join the call.';
          el('joinBtn').textContent = 'Join the call';
          el('joinBtn').disabled = false;
          el('joinBtn').hidden = false;
          break;
        case 'removed':
          stopPolling();
          status.textContent = 'You have been removed from this interview.';
          break;
        case 'ended':
          stopPolling();
          status.textContent = 'This interview has ended.';
          break;
      }
    } catch {
      status.textContent = 'Connection problem. Retrying…';
    }
  }

  el('joinBtn').onclick = async () => {
    el('joinBtn').disabled = true;
    el('note').textContent = '';
    el('callUI').hidden = false;
    try {
      const r = await Call.join({
        url: admission.url,
        token: admission.token,
        onChange: (snap) => Call.render(snap, ui),
        onDisconnected: () => {
          el('callUI').hidden = true;
          el('roomStatus').textContent = 'You left the call or were disconnected.';
          startPolling();
        }
      });
      el('joinBtn').hidden = true;
      el('roomStatus').textContent = 'You are in the call.';
      if (r.micBlocked) {
        el('note').textContent =
          'Your microphone is blocked. You can listen, but others cannot hear you. ' +
          'Allow the microphone in your browser settings and rejoin.';
      }
    } catch (err) {
      el('callUI').hidden = true;
      el('joinBtn').disabled = false;
      el('note').textContent = 'Could not join: ' + err.message;
    }
  };

  el('micBtn').onclick = () => Call.toggleMic().catch(() => {
    el('note').textContent = 'Could not change the microphone.';
  });
    el('camBtn').onclick = () => Call.toggleCamera().catch(() => {
    el('note').textContent = 'Could not start the camera. Check your browser permissions.';
  });
  el('dataBtn').onclick = () => Call.setAudioOnly(!Call.audioOnly);
  el('soundBtn').onclick = () => Call.startAudio().catch(() => {});
  el('leaveBtn').onclick = () => Call.leave();

  if (!token) {
    el('roomStatus').textContent =
      'This link is incomplete. Please use the full invitation link you were sent.';
  } else {
    startPolling();
  }
})();
