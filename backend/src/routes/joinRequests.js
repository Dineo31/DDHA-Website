import { Router } from 'express';
import crypto from 'node:crypto';
import { supabase } from '../supabase.js';
import { requireAgency } from '../middleware/auth.js';
import { makeLimiter } from '../middleware/publicLimiter.js';

const router = Router();
const LIVE_STATES = ['scheduled', 'open', 'live'];

// Change this string whenever the wording of the recording notice changes
const CONSENT_POLICY_VERSION = '2026-12-v1';

const publicLimiter = makeLimiter(30);

const wrap = (fn) => (req, res) =>
  fn(req, res).catch((err) => {
    console.error('joinRequests route error:', err);
    res.status(500).json({ error: 'Server error' });
  });

const hash = (t) => crypto.createHash('sha256').update(t).digest('hex');
const invalid = (res) =>
  res.status(404).json({ error: 'This invitation is invalid or has expired.' });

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

async function resolveInvitation(token) {
  if (!token || token.length > 100) return null;
  const { data: inv } = await supabase
    .from('invitations')
    .select('id, interview_id, status, expires_at')
    .eq('token_hash', hash(token)).maybeSingle();
  if (!inv) return null;
  if (['revoked', 'expired'].includes(inv.status) ||
      new Date(inv.expires_at) <= new Date()) return null;

  const { data: iv } = await supabase
    .from('interviews').select('id, status').eq('id', inv.interview_id).single();
  if (!iv || !LIVE_STATES.includes(iv.status)) return null;
  return { inv, iv };
}

// ---------- Public routes (invitation token) ----------

// Where does this invitation's request stand?
router.get('/invite/:token/request', publicLimiter, wrap(async (req, res) => {
  const found = await resolveInvitation(req.params.token);
  if (!found) return invalid(res);

  const { data } = await supabase
    .from('join_requests').select('status')
    .eq('invitation_id', found.inv.id)
    .order('requested_at', { ascending: false })
    .limit(1).maybeSingle();
  res.json({ request: data ? { status: data.status } : null });
}));

// Request entry (requires recording consent)
router.post('/invite/:token/request', publicLimiter, wrap(async (req, res) => {
  const found = await resolveInvitation(req.params.token);
  if (!found) return invalid(res);
  const { inv } = found;

  if (req.body.consent !== true) {
    return res.status(400).json({ error: 'You must accept the recording notice to join.' });
  }
  const name = String(req.body.display_name || '').replace(/\s+/g, ' ').trim();
  if (name.length < 2 || name.length > 60) {
    return res.status(400).json({ error: 'Please enter your full name (2 to 60 characters).' });
  }

  const { data: existing } = await supabase
    .from('join_requests').select('id, status').eq('invitation_id', inv.id);
  if ((existing || []).some((r) => r.status === 'rejected')) {
    return res.status(403).json({ error: 'Your request was declined. Please contact the Agency.' });
  }
  const active = (existing || []).find((r) => ['pending', 'approved'].includes(r.status));
  if (active) return res.json({ request: { status: active.status } });

  const { data: jr, error } = await supabase
    .from('join_requests')
    .insert({ interview_id: inv.interview_id, invitation_id: inv.id, display_name: name })
    .select('id').single();
  if (error) {
    if (error.code === '23505') return res.json({ request: { status: 'pending' } });
    throw error;
  }

  const { error: cErr } = await supabase
    .from('consent_records')
    .insert({ join_request_id: jr.id, policy_version: CONSENT_POLICY_VERSION, accepted: true });
  if (cErr) {
    await supabase.from('join_requests').update({ status: 'cancelled' }).eq('id', jr.id);
    throw cErr;
  }

  await logEvent(inv.interview_id, 'participant', null, 'join_requested', { request_id: jr.id });
  await logEvent(inv.interview_id, 'participant', null, 'consent_accepted',
    { request_id: jr.id, policy_version: CONSENT_POLICY_VERSION });
  res.status(201).json({ request: { status: 'pending' } });
}));

// ---------- Agency routes ----------

router.get('/join-requests', requireAgency, wrap(async (req, res) => {
  const status = ['pending', 'approved', 'rejected'].includes(req.query.status)
    ? req.query.status : 'pending';

  const { data, error } = await supabase
    .from('join_requests')
    .select(`id, display_name, requested_at,
      interviews!inner(id, title, scheduled_start, status),
      invitations(invitee_name, invitee_role),
      consent_records(accepted, accepted_at, policy_version)`)
    .eq('status', status)
    .in('interviews.status', LIVE_STATES)
    .order('requested_at', { ascending: true });
  if (error) throw error;

  res.json({
    requests: data.map((r) => {
      const c = (r.consent_records || [])[0];
      return {
        id: r.id,
        display_name: r.display_name,
        requested_at: r.requested_at,
        interview: {
          id: r.interviews.id,
          title: r.interviews.title,
          scheduled_start: r.interviews.scheduled_start
        },
        invitee: {
          name: r.invitations?.invitee_name,
          role: r.invitations?.invitee_role
        },
        consent: c ? { accepted_at: c.accepted_at, policy_version: c.policy_version } : null
      };
    })
  });
}));

router.post('/join-requests/:id/approve', requireAgency, wrap(async (req, res) => {
  const { data: jr } = await supabase
    .from('join_requests')
    .select('id, interview_id, invitation_id, display_name, status, interviews(status, max_participants)')
    .eq('id', req.params.id).maybeSingle();
  if (!jr) return res.status(404).json({ error: 'Request not found' });
  if (jr.status !== 'pending') {
    return res.status(409).json({ error: 'This request has already been reviewed.' });
  }
  if (!LIVE_STATES.includes(jr.interviews?.status)) {
    return res.status(409).json({ error: 'This interview is no longer active.' });
  }

  // Capacity counts the Agency host plus every approved participant
  const { count } = await supabase
    .from('interview_participants').select('id', { count: 'exact', head: true })
    .eq('interview_id', jr.interview_id).neq('status', 'removed');
  if ((count ?? 0) + 2 > jr.interviews.max_participants) {
    return res.status(409).json({
      error: 'The interview is full. Increase the capacity (Edit) or reject this request.'
    });
  }

  const { data: updated, error } = await supabase
    .from('join_requests')
    .update({ status: 'approved', reviewed_by: req.agent.id, reviewed_at: new Date().toISOString() })
    .eq('id', jr.id).eq('status', 'pending').select('id');
  if (error) throw error;
  if (!updated?.length) {
    return res.status(409).json({ error: 'This request has already been reviewed.' });
  }

  const { error: pErr } = await supabase.from('interview_participants').insert({
    interview_id: jr.interview_id,
    join_request_id: jr.id,
    display_name: jr.display_name,
    participant_identity: 'p-' + crypto.randomUUID()
  });
  if (pErr) {
    await supabase.from('join_requests')
      .update({ status: 'pending', reviewed_by: null, reviewed_at: null }).eq('id', jr.id);
    throw pErr;
  }

  await supabase.from('invitations').update({ status: 'accepted' }).eq('id', jr.invitation_id);
  await logEvent(jr.interview_id, 'agency', req.agent.id, 'join_approved', { request_id: jr.id });
  res.json({ ok: true });
}));

router.post('/join-requests/:id/reject', requireAgency, wrap(async (req, res) => {
  const { data: jr } = await supabase
    .from('join_requests').select('id, interview_id, status')
    .eq('id', req.params.id).maybeSingle();
  if (!jr) return res.status(404).json({ error: 'Request not found' });
  if (jr.status !== 'pending') {
    return res.status(409).json({ error: 'This request has already been reviewed.' });
  }

  const { data: updated, error } = await supabase
    .from('join_requests')
    .update({ status: 'rejected', reviewed_by: req.agent.id, reviewed_at: new Date().toISOString() })
    .eq('id', jr.id).eq('status', 'pending').select('id');
  if (error) throw error;
  if (!updated?.length) {
    return res.status(409).json({ error: 'This request has already been reviewed.' });
  }

  await logEvent(jr.interview_id, 'agency', req.agent.id, 'join_rejected', { request_id: jr.id });
  res.json({ ok: true });
}));

export default router;
