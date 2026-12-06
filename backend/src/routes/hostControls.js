import { Router } from 'express';
import { supabase } from '../supabase.js';
import { requireAgency } from '../middleware/auth.js';
import { roomClient, endInterview, logEvent } from '../interviewControl.js';

const router = Router();
const one = (x) => (Array.isArray(x) ? x[0] : x);

const wrap = (fn) => (req, res) =>
  fn(req, res).catch((err) => {
    console.error('hostControls route error:', err);
    res.status(500).json({ error: 'Server error' });
  });

async function getLive(id) {
  const { data } = await supabase
    .from('interviews').select('id, status, scheduled_end, livekit_room_name')
    .eq('id', id).maybeSingle();
  return data;
}

async function getParticipant(interviewId, pid) {
  const { data } = await supabase
    .from('interview_participants')
    .select('id, interview_id, participant_identity, status, interviews(livekit_room_name)')
    .eq('id', pid).eq('interview_id', interviewId).maybeSingle();
  if (!data) return null;
  return { ...data, room: one(data.interviews)?.livekit_room_name };
}

router.post('/interviews/:id/end', requireAgency, wrap(async (req, res) => {
  const iv = await getLive(req.params.id);
  if (!iv) return res.status(404).json({ error: 'Interview not found' });
  if (iv.status !== 'live') {
    return res.status(409).json({ error: 'Only a live interview can be ended.' });
  }
  await endInterview(iv, 'ended_by_agency', 'agency', req.agent.id);
  res.json({ ok: true });
}));

router.post('/interviews/:id/extend', requireAgency, wrap(async (req, res) => {
  const minutes = Number(req.body.minutes);
  if (![15, 30].includes(minutes)) {
    return res.status(400).json({ error: 'Choose 15 or 30 minutes.' });
  }
  const iv = await getLive(req.params.id);
  if (!iv) return res.status(404).json({ error: 'Interview not found' });
  if (iv.status !== 'live') {
    return res.status(409).json({ error: 'Only a live interview can be extended.' });
  }

  const newEnd = new Date(new Date(iv.scheduled_end).getTime() + minutes * 60000).toISOString();
  const { error } = await supabase
    .from('interviews').update({ scheduled_end: newEnd }).eq('id', iv.id);
  if (error) throw error;
  await supabase.from('invitations')
    .update({ expires_at: newEnd })
    .eq('interview_id', iv.id).in('status', ['pending', 'opened', 'accepted']);

  await logEvent(iv.id, 'agency', req.agent.id, 'interview_extended', { minutes });
  res.json({ scheduled_end: newEnd });
}));

router.post('/interviews/:id/participants/:pid/remove', requireAgency, wrap(async (req, res) => {
  const p = await getParticipant(req.params.id, req.params.pid);
  if (!p) return res.status(404).json({ error: 'Participant not found' });

  const { error } = await supabase
    .from('interview_participants')
    .update({ status: 'removed', admitted_at: null, left_at: new Date().toISOString() })
    .eq('id', p.id);
  if (error) throw error;

  try {
    await roomClient().removeParticipant(p.room, p.participant_identity);
  } catch { /* not currently in the room */ }

  await logEvent(p.interview_id, 'agency', req.agent.id, 'participant_removed',
    { participant_id: p.id });
  res.json({ ok: true });
}));

router.post('/interviews/:id/participants/:pid/mute', requireAgency, wrap(async (req, res) => {
  const p = await getParticipant(req.params.id, req.params.pid);
  if (!p) return res.status(404).json({ error: 'Participant not found' });

  try {
    const rc = roomClient();
    const info = await rc.getParticipant(p.room, p.participant_identity);
    for (const t of info.tracks) {
      // type 0 = audio
      if (t.type === 0 && !t.muted) {
        await rc.mutePublishedTrack(p.room, p.participant_identity, t.sid, true);
      }
    }
  } catch {
    return res.status(409).json({ error: 'Could not mute: the participant may not be in the call.' });
  }

  await logEvent(p.interview_id, 'agency', req.agent.id, 'participant_muted',
    { participant_id: p.id });
  res.json({ ok: true });
}));

export default router;
