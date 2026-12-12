(function () {
  if (document.body.dataset.page !== 'hostroom') return;
  const id = new URLSearchParams(location.search).get('id');
  if (!id) return;

  const el = (x) => document.getElementById(x);
  const base = '/api/interviews/' + encodeURIComponent(id) + '/recording';

  async function refresh() {
    try {
      const r = await api(base);
      const live = r.interview_status === 'live';
      el('recPanel').hidden = !live && !r.current;

      const cur = r.current;
      let text;
      let problem = false;
      if (r.waived) {
        text = 'Not recording: the Agency chose to continue without a recording.';
      } else if (!cur) {
        text = live ? 'Not started. It starts when you join the call.' : 'No recording.';
        problem = live;
      } else if (cur.status === 'starting') {
        text = 'Starting…';
      } else if (cur.status === 'recording') {
        text = '🔴 Recording (audio only)';
      } else if (cur.status === 'processing') {
        text = 'Saving the recording…';
      } else if (cur.status === 'completed') {
        text = '✓ Recording saved.';
        problem = live;
      } else {
        text = 'Recording failed' + (cur.error_message ? ': ' + cur.error_message : '.');
        problem = live;
      }
            el('recStatus').textContent = text + (lastError ? ' — ' + lastError : '');
      const needsAction = live && !r.waived && problem;
      el('recWarn').hidden = !needsAction;
      el('recRetry').hidden = !needsAction;
      el('recWaive').hidden = !needsAction;
    } catch { /* try again on the next poll */ }
  }

  // Called by hostroom.js right after the Agency joins the call
    let lastError = '';
  window.ensureRecording = async function () {
    lastError = '';
    el('recStatus').textContent = 'Starting…';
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
      el('recStatus').textContent = err.message;
    }
    refresh();
  };

  refresh();
  setInterval(refresh, 5000);
})();
