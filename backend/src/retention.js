import { supabase } from './supabase.js';
import { logEvent } from './interviewControl.js';

export const RETENTION_MONTHS = 6;

export function keepUntil(completedAt) {
  const d = new Date(completedAt);
  d.setMonth(d.getMonth() + RETENTION_MONTHS);
  return d;
}

// Deletes recordings older than the retention period (file first, then marks the row)
export async function purgeExpiredRecordings() {
  const cutoff = new Date();
  cutoff.setMonth(cutoff.getMonth() - RETENTION_MONTHS);

  const { data: old, error } = await supabase
    .from('recordings')
    .select('id, interview_id, storage_path')
    .eq('status', 'completed')
    .is('deleted_at', null)
    .lt('completed_at', cutoff.toISOString());
  if (error) throw error;

  const bucket = process.env.RECORDING_S3_BUCKET || 'recordings';
  for (const r of old || []) {
    if (r.storage_path) {
      const { error: rmErr } = await supabase.storage.from(bucket).remove([r.storage_path]);
      if (rmErr) {
        console.error('retention delete failed:', rmErr.message);
        continue;
      }
    }
    await supabase.from('recordings')
      .update({ deleted_at: new Date().toISOString() }).eq('id', r.id);
    await logEvent(r.interview_id, 'system', null, 'recording_deleted',
      { recording_id: r.id, reason: 'retention_6_months' });
  }
}
