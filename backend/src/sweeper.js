import { supabase } from './supabase.js';
import { endInterview, hostIsPresent } from './interviewControl.js';
import { purgeExpiredRecordings } from './retention.js';
import { reconcileRecordings } from './recording.js';

const HOST_GRACE_MS = 60000;

async function sweep() {
  const { data: live, error } = await supabase
    .from('interviews')
    .select('id, livekit_room_name, scheduled_end, host_left_at')
    .eq('status', 'live');
  if (error) throw error;

  const now = Date.now();
  for (const iv of live) {
    if (new Date(iv.scheduled_end).getTime() <= now) {
      await endInterview(iv, 'scheduled_time_expired');
      continue;
    }
    if (!iv.host_left_at) continue;
    if (now - new Date(iv.host_left_at).getTime() < HOST_GRACE_MS) continue;

    if (await hostIsPresent(iv.livekit_room_name)) {
      await supabase.from('interviews').update({ host_left_at: null }).eq('id', iv.id);
    } else {
      await endInterview(iv, 'host_absent_60s');
    }
  }
}

let tick = 0;
export function startSweeper() {
  setInterval(() => {
    sweep().catch((err) => console.error('sweeper error:', err.message));
    if (++tick % 6 === 0) {
      reconcileRecordings().catch((err) => console.error('reconcile error:', err.message));
    }
  }, 10000);

  // Retention: shortly after start-up, then every 6 hours
  const purge = () => purgeExpiredRecordings()
    .catch((err) => console.error('retention error:', err.message));
  setTimeout(purge, 60000);
  setInterval(purge, 6 * 60 * 60 * 1000);
}
}
