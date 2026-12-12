(function () {
  if (document.body.dataset.page !== 'hostroom') return;
  const id = new URLSearchParams(location.search).get('id');
  if (!id) return;

  const el = (x) => document.getElementById(x);
  const base = '/api/interviews/' + encodeURIComponent(id) + '/recording';
  let lastError = '';

  function show(kind, text, opts = {}) {
    if (kind === 'on') lastError = '';
    const pill = el('recStatus');
    pill.className = 'recpill ' + kind;
    pill.textContent = text + (lastError ? ' — ' + lastError : '');
    el('recRetry').hidden = !opts.retry;
    if (opts.retry) el('recRetry').textContent = opts.retry;
    el('recWaive').hidden = !opts.waive;
    el('recWarn').hidden = !(opts.retry || opts.waive);
  }

  async function refresh() {
    try {
      const r = await api(base);
      const live = r.interview_status === 'live';
      const cur = r.current;
      el('recPanel').hidden = !live && !cur;

      if (r.waived) {
        show('warn', 'Not recording: you chose to continue without a recording.');
      } else if (!cur) {
        if (live) show('warn', 'Not recording yet.', { retry: 'Start recording', waive: true });
      } else if (cur.status === 'starting') {
        show('', 'Starting the recording…');
      } else if (cur.status === 'recording') {
        show('on', '🔴 Recording — audio only');
      } else if (cur.status === 'processing') {
        show('', 'Saving the recording…');
      } else if (cur.status === 'completed') {
        if (live) {
          show('warn', 'The recording has stopped.',
            { retry: 'Start recording again', waive: true });
        } else {
          show('ok', '✓ Recording saved.');
        }
      } else {
        show('warn',
          'Recording failed' + (cur.error_message ? ': ' + cur.error_message : '.'),
          { retry: 'Retry recording', waive: true });
      }
    } catch { /* try again on the next poll */ }
  }

  // Called by hostroom.js right after the Agency joins the call
  window.ensureRecording = async function () {
    lastError = '';
    show('', 'Starting the recording…');
    try {
      await api(base + '/start', { method: 'POST' });
    } catch (err) {
      lastError = err.message;
    }
    refresh();
  };

  el('recRetry').onclick = () => window.ensureRecording();
  el('recWaive').onclick = async () => {
    if (!confirm('Continue WITHOUT a recording? Participants agreed to be recorded. This choice will be logged.')) return;
    try {
      await api(base + '/waive', { method: 'POST' });
    } catch (err) {
      lastError = err.message;
    }
    refresh();
  };

  refresh();
  setInterval(refresh, 5000);
})();
