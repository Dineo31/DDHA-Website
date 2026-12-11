import { Router } from 'express';
import { supabase } from '../supabase.js';
import { requireAgency } from '../middleware/auth.js';
import { logEvent } from '../interviewControl.js';
import { startRecording } from '../recording.js';

const router = Router();

const wrap = (fn) => (req, res, next) =>
  fn(req, res, next).catch((err) => {
    console.error('recordings route error:', err);
    res.status(500).json({ error: 'Server error' });
  });

// Blocks admitting anyone unless a recording is running (or was knowingly waived).
// If it passes, the request continues to the real "admit" route.
router.post('/interviews/:id/participants/:pid/admit', requireAgency, wrap(async (req, res, next) => {
  const { data: iv } = await supabase
    .from('interviews').select('recording_waived').eq('id', req.params.id).maybeSingle();
  if (!iv || iv.recording_waived) return next();

  const { data: active } = await supabase
    .from('recordings').select('id')
    .eq('interview_id', req.params.id).in('status', ['starting', 'recording']).limit(1);
  if (active?.length) return next();

  res.status(409).json({
    error: 'Recording is not running. Retry the recording, or choose "Continue without recording", before admitting anyone.'
  });
}));

router.get('/interviews/:id/recording', requireAgency, wrap(async (req, res) => {
  const { data: iv } = await supabase
    .from('interviews').select('id, status, recording_waived')
    .eq('id', req.params.id).maybeSingle();
  if (!iv) return res.status(404).json({ error: 'Interview not found' });

  const { data: rows } = await supabase
    .from('recordings').select('status, error_message, started_at')
    .eq('interview_id', iv.id).order('started_at', { ascending: false }).limit(1);

  res.json({
    interview_status: iv.status,
    waived: iv.recording_waived,
    current: rows?.[0] || null
  });
}));

router.post('/interviews/:id/recording/start', requireAgency, wrap(async (req, res) => {
  const { data: iv } = await supabase
    .from('interviews').select('id, status, livekit_room_name')
    .eq('id', req.params.id).maybeSingle();
  if (!iv) return res.status(404).json({ error: 'Interview not found' });
  if (iv.status !== 'live') {
    return res.status(409).json({ error: 'Recording can only start on a live interview.' });
  }
  const r = await startRecording(iv, 'agency', req.agent.id);
  if (!r.ok) return res.status(500).json({ error: r.message });
  res.json({ ok: true });
}));

router.post('/interviews/:id/recording/waive', requireAgency, wrap(async (req, res) => {
  const { data: iv } = await supabase
    .from('interviews').select('id, status').eq('id', req.params.id).maybeSingle();
  if (!iv) return res.status(404).json({ error: 'Interview not found' });
  if (iv.status !== 'live') {
    return res.status(409).json({ error: 'Only a live interview can continue without recording.' });
  }
  const { error } = await supabase
    .from('interviews').update({ recording_waived: true }).eq('id', iv.id);
  if (error) throw error;
  await logEvent(iv.id, 'agency', req.agent.id, 'recording_waived');
  res.json({ ok: true });
}));

export default router;
