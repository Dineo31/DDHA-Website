const REC_LABEL = {
  starting: 'Starting', recording: 'Recording', processing: 'Saving',
  completed: 'Saved', failed: 'Failed'
};

const recDuration = (s) =>
  s == null ? '—' : Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
const recSize = (b) => (b ? (b / 1048576).toFixed(1) + ' MB' : '—');
const recDate = (iso) =>
  new Date(iso).toLocaleDateString('en-GB', { timeZone: TZ, dateStyle: 'medium' });

function recNote(text) {
  const d = document.createElement('div');
  d.className = 'note';
  d.textContent = text;
  return d;
}

function recButton(text, cls, onClick) {
  const b = document.createElement('button');
  b.textContent = text;
  if (cls) b.className = cls;
  b.addEventListener('click', onClick);
  return b;
}

function recordingCard(r, canDelete, reload) {
  const card = document.createElement('div');
  card.className = 'item';

  const title = document.createElement('strong');
  title.textContent = (r.interview && r.interview.title) || 'Interview';
  const badge = document.createElement('span');
  badge.className = 'badge' + (r.status === 'completed' && !r.deleted ? ' open' : '');
  badge.textContent = r.deleted ? 'Deleted' : (REC_LABEL[r.status] || r.status);
  card.append(title, badge);

  card.append(recNote(
    fmt(r.started_at) + ' · ' + recDuration(r.duration_seconds) + ' · ' + recSize(r.size_bytes)));
  if (r.keep_until) {
    card.append(recNote('Kept until ' + recDate(r.keep_until) + ', then deleted automatically'));
  }
  if (r.deleted && r.deleted_at) card.append(recNote('Deleted on ' + recDate(r.deleted_at)));
  if (r.status === 'failed' && r.error_message) card.append(recNote(r.error_message));

  if (r.status === 'completed' && !r.deleted) {
    const player = document.createElement('div');
    const msg = recNote('');

    const getUrl = async (download) => {
      const { url } = await api('/api/recordings/' + r.id + '/url' + (download ? '?download=1' : ''));
      return url;
    };

    const actions = document.createElement('div');
    actions.className = 'actions';

    actions.append(recButton('Play', '', async () => {
      msg.textContent = '';
      try {
        const audio = document.createElement('audio');
        audio.controls = true;
        audio.style.width = '100%';
        audio.onerror = () => {
          msg.textContent = 'This browser could not play the file. Use Download instead.';
        };
        audio.src = await getUrl(false);
        player.replaceChildren(audio);
        audio.play().catch(() => {});
      } catch (err) { msg.textContent = err.message; }
    }));

    actions.append(recButton('Download', '', async () => {
      msg.textContent = '';
      try { location.href = await getUrl(true); }
      catch (err) { msg.textContent = err.message; }
    }));

    if (canDelete) {
      actions.append(recButton('Delete', 'danger', async () => {
        if (!confirm('Permanently delete this recording? This cannot be undone.')) return;
        try {
          await api('/api/recordings/' + r.id + '/delete', { method: 'POST' });
          reload();
        } catch (err) { msg.textContent = err.message; }
      }));
    }
    card.append(actions, player, msg);
  }
  return card;
}

async function loadAllRecordings() {
  const list = document.getElementById('recList');
  try {
    const { recordings, can_delete } = await api('/api/recordings');
    list.replaceChildren();
    if (!recordings.length) {
      list.innerHTML = '<p class="empty">No recordings yet.</p>';
      return;
    }
    for (const r of recordings) list.append(recordingCard(r, can_delete, loadAllRecordings));
  } catch (err) {
    document.getElementById('pageError').textContent =
      'Could not load recordings: ' + err.message;
  }
}

async function loadRecentRecordings() {
  const list = document.getElementById('recentList');
  if (!list) return;
  try {
    const { recordings } = await api('/api/recordings?limit=3');
    list.replaceChildren();
    if (!recordings.length) {
      list.innerHTML = '<p class="empty">None yet.</p>';
      return;
    }
    for (const r of recordings) list.append(recordingCard(r, false, loadRecentRecordings));
  } catch { /* leave the panel as it is */ }
}

if (document.body.dataset.page === 'recordings') {
  initPage().then((ok) => ok && loadAllRecordings());
}
