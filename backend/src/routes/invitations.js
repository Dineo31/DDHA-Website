import { Router } from 'express';
import crypto from 'node:crypto';
import { supabase } from '../supabase.js';
import { requireAgency } from '../middleware/auth.js';
import { roomClient } from '../interviewControl.js';

const router = Router();
const EDITABLE = ['scheduled', 'open'];

const wrap = (fn) => (req, res) =>
  fn(req, res).catch((err) => {
    console.error('invitations route error:', err);
    res.status(500).json({ error: 'Server error' });
  });

const newToken = () => crypto.randomBytes(32).toString('base64url');
const hash = (t) => crypto.createHash('sha256').update(t).digest('hex');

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

// Simple per-IP limit for the public endpoint (30 requests per minute)
const hits = new Map();
setInterval(() => {
  const now = Date.now();
  for (const [ip, rec] of hits) if (now > rec.reset) hits.delete(ip);
}, 300000).unref();

function publicLimiter(req, res, next) {
  const now = Date.now();
  const rec = hits.get(req.ip) || { count: 0, reset: now + 60000 };
  if (now > rec.reset) { rec.count = 0; rec.reset = now + 60000; }
  rec.count++;
  hits.set(req.ip, rec);
  if (rec.count > 30) {
    return res.status(429).json({ error: 'Too many attempts. Please wait a minute.' });
  }
  next();
}

// ---------- Agency routes ----------

// Create an invitation (the link is returned once and never stored)
router.post('/interviews/:id/invitations', requireAgency, wrap(async (req, res) => {
  const name = String(req.body.invitee_name || '').trim();
  const role = req.body.invitee_role;
  if (!name || name.length > 100) {
    return res.status(400).json({ error: 'Name is required (max 100 characters).' });
  }
  if (!['employer', 'candidate'].includes(role)) {
    return res.status(400).json({ error: 'Role must be employer or candidate.' });
  }

  const { data: iv } = await supabase
    .from('interviews').select('id, status, scheduled_end')
    .eq('id', req.params.id).maybeSingle();
  if (!iv) return res.status(404).json({ error: 'Interview not found' });
  if (!EDITABLE.includes(iv.status)) {
    return res.status(409).json({ error: 'Invitations can no longer be created for this interview.' });
  }

  const token = newToken();
  const { data, error } = await supabase
    .from('invitations')
    .insert({
      interview_id: iv.id,
      invitee_name: name,
      invitee_role: role,
      token_hash: hash(token),
      expires_at: iv.scheduled_end,
      created_by: req.agent.id
    })
    .select('id, invitee_name, invitee_role, status, expires_at')
    .single();
  if (error) throw error;

  await logEvent(iv.id, 'agency', req.agent.id, 'invitation_created',
    { invitation_id: data.id, role });
  res.status(201).json({ invitation: data, token });
}));

// List invitations (never includes links)
router.get('/interviews/:id/invitations', requireAgency, wrap(async (req, res) => {
  const { data, error } = await supabase
    .from('invitations')
    .select('id, invitee_name, invitee_role, status, expires_at, created_at')
    .eq('interview_id', req.params.id)
    .order('created_at', { ascending: true });
  if (error) throw error;

  const now = Date.now();
  res.json({
    invitations: data.map((i) => ({
      ...i,
      effective_status:
        ['pending', 'opened'].includes(i.status) && new Date(i.expires_at).getTime() <= now
          ? 'expired'
          : i.status
    }))
  });
}));

// Revoke
router.post('/invitations/:id/revoke', requireAgency, wrap(async (req, res) => {
  const { data: inv } = await supabase
    .from('invitations').select('id, interview_id, status')
    .eq('id', req.params.id).maybeSingle();
  if (!inv) return res.status(404).json({ error: 'Invitation not found' });

  const { error } = await supabase
    .from('invitations').update({ status: 'revoked' }).eq('id', inv.id);
  if (error) throw error;

  await supabase.from('join_requests')
    .update({ status: 'cancelled' })
    .eq('invitation_id', inv.id)
    .eq('status', 'pending');

  // If this person was already approved, remove them from the interview as well
  const { data: approved } = await supabase
    .from('join_requests').select('id')
    .eq('invitation_id', inv.id).eq('status', 'approved');
  for (const jr of approved || []) {
    const { data: p } = await supabase
      .from('interview_participants')
      .select('id, participant_identity, interviews(livekit_room_name)')
      .eq('join_request_id', jr.id).maybeSingle();
    if (!p) continue;
    await supabase.from('interview_participants')
      .update({ status: 'removed', admitted_at: null, left_at: new Date().toISOString() })
      .eq('id', p.id);
    const room = (Array.isArray(p.interviews) ? p.interviews[0] : p.interviews)?.livekit_room_name;
    try { await roomClient().removeParticipant(room, p.participant_identity); } catch { /* not in the room */ }
  }

  await logEvent(inv.interview_id, 'agency', req.agent.id, 'invitation_revoked',           
    { invitation_id: inv.id });
  res.json({ ok: true });
}));

// Regenerate: new link, old link stops working
router.post('/invitations/:id/regenerate', requireAgency, wrap(async (req, res) => {
  const { data: inv } = await supabase
    .from('invitations').select('id, interview_id, status, interviews(status)')
    .eq('id', req.params.id).maybeSingle();
  if (!inv) return res.status(404).json({ error: 'Invitation not found' });
  if (!['pending', 'opened'].includes(inv.status) ||
      !EDITABLE.includes(inv.interviews?.status)) {
    return res.status(409).json({ error: 'This invitation can no longer be regenerated.' });
  }

  const token = newToken();
  const { error } = await supabase
    .from('invitations')
    .update({ token_hash: hash(token), status: 'pending' })
    .eq('id', inv.id);
  if (error) throw error;

  await logEvent(inv.interview_id, 'agency', req.agent.id, 'invitation_regenerated',
    { invitation_id: inv.id });
  res.json({ token });
}));

// ---------- Public route: check an invitation link ----------
router.get('/invite/:token', publicLimiter, wrap(async (req, res) => {
  const invalid = () =>
    res.status(404).json({ error: 'This invitation is invalid or has expired.' });

  const token = req.params.token;
  if (!token || token.length > 100) return invalid();

  const { data: inv } = await supabase
    .from('invitations')
    .select('id, interview_id, status, expires_at')
    .eq('token_hash', hash(token)).maybeSingle();
  if (!inv) return invalid();
  if (['revoked', 'expired'].includes(inv.status) ||
      new Date(inv.expires_at) <= new Date()) return invalid();

  const { data: iv } = await supabase
    .from('interviews')
    .select('title, scheduled_start, scheduled_end, status')
    .eq('id', inv.interview_id).single();
  if (!iv || !['scheduled', 'open', 'live'].includes(iv.status)) return invalid();

  if (inv.status === 'pending') {
    await supabase.from('invitations')
      .update({ status: 'opened' }).eq('id', inv.id).eq('status', 'pending');
    await logEvent(inv.interview_id, 'participant', null, 'invitation_opened',
      { invitation_id: inv.id });
  }

  // Deliberately no invitee name here: the person confirms it themselves
  res.json({
    interview: {
      title: iv.title,
      scheduled_start: iv.scheduled_start,
      scheduled_end: iv.scheduled_end
    }
  });
}));

export default router;
