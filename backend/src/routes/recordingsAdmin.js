import { Router } from 'express';
import { supabase } from '../supabase.js';
import { requireAgency } from '../middleware/auth.js';
import { logEvent } from '../interviewControl.js';
import { keepUntil } from '../retention.js';

const router = Router();
const one = (x) => (Array.isArray(x) ? x[0] : x);
const bucket = () => process.env.RECORDING_S3_BUCKET || 'recordings';

const wrap = (fn) => (req, res) =>
  fn(req, res).catch((err) => {
    console.error('recordingsAdmin route error:', err);
    res.status(500).json({ error: 'Server error' });
  });

router.get('/recordings', requireAgency, wrap(async (req, res) => {
  const limit = Math.min(Math.max(Number(req.query.limit) || 50, 1), 100);
  const { data, error } = await supabase
    .from('recordings')
    .select(`id, status, started_at, completed_at, duration_seconds, size_bytes,
      deleted_at, error_message, interviews(id, title, scheduled_start)`)
    .order('started_at', { ascending: false })
    .limit(limit);
  if (error) throw error;

  res.json({
    can_delete: req.agent.role === 'admin',
    recordings: data.map((r) => {
      const iv = one(r.interviews);
      return {
        id: r.id,
        status: r.status,
        started_at: r.started_at,
        duration_seconds: r.duration_seconds,
        size_bytes: r.size_bytes,
        error_message: r.error_message,
        deleted: !!r.deleted_at,
        deleted_at: r.deleted_at,
        keep_until: r.completed_at && !r.deleted_at
          ? keepUntil(r.completed_at).toISOString() : null,
        interview: iv ? { id: iv.id, title: iv.title } : null
      };
    })
  });
}));

// A short-lived private link for listening or downloading
router.get('/recordings/:id/url', requireAgency, wrap(async (req, res) => {
  const { data: rec } = await supabase
    .from('recordings').select('id, interview_id, status, storage_path, deleted_at')
    .eq('id', req.params.id).maybeSingle();
  if (!rec) return res.status(404).json({ error: 'Recording not found' });
  if (rec.deleted_at) return res.status(410).json({ error: 'This recording has been deleted.' });
  if (rec.status !== 'completed' || !rec.storage_path) {
    return res.status(409).json({ error: 'This recording is not ready yet.' });
  }

  const download = req.query.download === '1';
  const { data, error } = await supabase.storage
    .from(bucket())
    .createSignedUrl(rec.storage_path, 600, download ? { download: 'interview-recording.ogg' } : undefined);
  if (error) throw error;

  await logEvent(rec.interview_id, 'agency', req.agent.id, 'recording_accessed',
    { recording_id: rec.id, download });
  res.json({ url: data.signedUrl });
}));

router.post('/recordings/:id/delete', requireAgency, wrap(async (req, res) => {
  if (req.agent.role !== 'admin') {
    return res.status(403).json({ error: 'Only an administrator can delete recordings.' });
  }
  const { data: rec } = await supabase
    .from('recordings').select('id, interview_id, storage_path, deleted_at')
    .eq('id', req.params.id).maybeSingle();
  if (!rec) return res.status(404).json({ error: 'Recording not found' });
  if (rec.deleted_at) return res.json({ ok: true });

  if (rec.storage_path) {
    const { error: rmErr } = await supabase.storage.from(bucket()).remove([rec.storage_path]);
    if (rmErr) throw rmErr;
  }
  const { error } = await supabase
    .from('recordings').update({ deleted_at: new Date().toISOString() }).eq('id', rec.id);
  if (error) throw error;

  await logEvent(rec.interview_id, 'agency', req.agent.id, 'recording_deleted',
    { recording_id: rec.id, reason: 'manual' });
  res.json({ ok: true });
}));

export default router;
