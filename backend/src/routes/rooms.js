import { Router } from 'express';
import crypto from 'node:crypto';
import { supabase } from '../supabase.js';
import { requireAgency } from '../middleware/auth.js';
import { makeLimiter } from '../middleware/publicLimiter.js';
import { makeToken } from '../livekit.js';

const router = Router();
const OPEN_MINUTES_BEFORE = 30;
const ACTIVE = ['scheduled', 'open', 'live'];
const pollLimiter = makeLimiter(120);

const wrap = (fn) => (req, res) =>
  fn(req, res).catch((err) => {
    console.error('rooms route error:', err);
    res.status(500).json({ error: 'Server error' });
  });

const hash = (t) => crypto.createHash('sha256').update(t).digest('hex');
const one = (x) => (Array.isArray(x) ? x[0] : x);

async function logEvent(interviewId, actorType, actorId, type, data = {}) {
  const { error } = await supabase.from('interview_events').insert({
    interview_id: interviewId,
    actor_type: actorType,
    actor_id: actorId,
    event_type: type,
    event_data: data
  });
  if (error) console.error('event log failed:', error.message);
}

function windowState(iv) {
  const now = Date.now();
  const start = new Date(iv.scheduled_start).getTime();
  const end = new Date(iv.scheduled_end).getTime();
  const opensAt = new Date(start - OPEN_MINUTES_BEFORE * 60000);
  return { opensAt, isOpen: now >= opensAt.getTime() && now < end, isOver: now >= end };
}

// ---------- Agency routes ----------

router.get('/interviews/:id/room', requireAgency, wrap(async (req, res) => {
  const { data: iv } = await supabase
    .from('interviews')
    .select('id, title, scheduled_start, scheduled_end, status, max_participants')
    .eq('id', req.params.id).maybeSingle();
  if (!iv) return res.status(404).json({ error: 'Interview not found' });

  const { data: parts, error } = await supabase
    .from('interview_participants')
    .select('id, display_name, status, admitted_at, joined_at, left_at, join_requests(invitations(invitee_role))')
    .eq('interview_id', iv.id)
    .order('display_name');
  if (error) throw error;

  const w = windowState(iv);
  res.json({
    interview: { ...iv, window_open: w.isOpen, opens_at: w.opensAt.toISOString() },
    participants: parts.map((p) => ({
      id: p.id,
      display_name: p.display_name,
      status: p.status,
      admitted: !!p.admitted_at,
      joined_at: p.joined_at,
      left_at: p.left_at,
      role: one(one(p.join_requests)?.invitations)?.invitee_role || null
    }))
  });
}));

// Start the interview (first time) and get a host token
router.post('/interviews/:id/join-as-host', requireAgency, wrap(async (req, res) => {
  const { data: iv } = await supabase
    .from('interviews')
    .select('id, status, scheduled_start, scheduled_end, livekit_room_name')
    .eq('id', req.params.id).maybeSingle();
  if (!iv) return res.status(404).json({ error: 'Interview not found' });
  if (!ACTIVE.includes(iv.status)) {
    return res.status(409).json({ error: 'This interview is not active.' });
  }

  const w = windowState(iv);
  if (!w.isOpen) {
    return res.status(409).json({
      error: w.isOver
        ? 'The scheduled time for this interview has passed.'
        : 'The room is not open yet. It opens 30 minutes before the start time.'
    });
  }

  if (iv.status !== 'live') {
    const { error } = await supabase
      .from('interviews')
            .update({
        status: 'live',
        host_user_id: req.agent.id,
        host_left_at: new Date().toISOString()
      })
      .eq('id', iv.id).in('status', ['scheduled', 'open']);
    if (error) throw error;
    await logEvent(iv.id, 'agency', req.agent.id, 'interview_started');
  }

  const token = await makeToken({
    identity: 'agency-' + req.agent.id,
    name: req.agent.full_name,
    room: iv.livekit_room_name,
    host: true
  });
  res.json({ token, url: process.env.LIVEKIT_URL });
}));

router.post('/interviews/:id/participants/:pid/admit', requireAgency, wrap(async (req, res) => {
  const { data: p } = await supabase
    .from('interview_participants')
    .select('id, interview_id, status, admitted_at, interviews(status)')
    .eq('id', req.params.pid).eq('interview_id', req.params.id).maybeSingle();
  if (!p) return res.status(404).json({ error: 'Participant not found' });
  if (p.status === 'removed') {
    return res.status(409).json({ error: 'This participant was removed.' });
  }
  if (!ACTIVE.includes(one(p.interviews)?.status)) {
    return res.status(409).json({ error: 'This interview is not active.' });
  }

  if (!p.admitted_at) {
    const { error } = await supabase
      .from('interview_participants')
      .update({ admitted_at: new Date().toISOString() }).eq('id', p.id);
    if (error) throw error;
    await logEvent(p.interview_id, 'agency', req.agent.id, 'participant_admitted',
      { participant_id: p.id });
  }
  res.json({ ok: true });
}));

// ---------- Public route (invitation token) ----------

router.get('/invite/:token/room-state', pollLimiter, wrap(async (req, res) => {
  const bad = () =>
    res.status(404).json({ error: 'This invitation is invalid or has expired.' });
  const t = req.params.token;
  if (!t || t.length > 100) return bad();

  const { data: inv } = await supabase
    .from('invitations').select('id, interview_id, status')
    .eq('token_hash', hash(t)).maybeSingle();
  if (!inv || inv.status === 'revoked') return bad();

  const { data: iv } = await supabase
    .from('interviews')
    .select('id, title, scheduled_start, scheduled_end, status, livekit_room_name')
    .eq('id', inv.interview_id).single();
  if (!iv) return bad();

  const info = {
    title: iv.title,
    scheduled_start: iv.scheduled_start,
    scheduled_end: iv.scheduled_end
  };
  const w = windowState(iv);
  if (['ended', 'cancelled'].includes(iv.status) || w.isOver) {
    return res.json({ state: 'ended', interview: info });
  }

  const { data: jr } = await supabase
    .from('join_requests').select('id')
    .eq('invitation_id', inv.id).eq('status', 'approved').maybeSingle();
  if (!jr) return res.json({ state: 'not_approved', interview: info });

  const { data: p } = await supabase
    .from('interview_participants')
    .select('id, display_name, participant_identity, status, admitted_at')
    .eq('join_request_id', jr.id).maybeSingle();
  if (!p) return res.json({ state: 'not_approved', interview: info });
  if (p.status === 'removed') return res.json({ state: 'removed', interview: info });

  if (!w.isOpen) {
    return res.json({ state: 'not_open', opens_at: w.opensAt.toISOString(), interview: info });
  }

  if (p.status === 'approved') {
    await supabase.from('interview_participants')
      .update({ status: 'waiting' }).eq('id', p.id).eq('status', 'approved');
  }

  if (p.admitted_at && iv.status === 'live') {
    const token = await makeToken({
      identity: p.participant_identity,
      name: p.display_name,
      room: iv.livekit_room_name,
      metadata: JSON.stringify({ role: 'participant' })
    });
    return res.json({ state: 'admitted', token, url: process.env.LIVEKIT_URL, interview: info });
  }

  res.json({ state: 'waiting', host_started: iv.status === 'live', interview: info });
}));

export default router;
