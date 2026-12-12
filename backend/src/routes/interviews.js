import { Router } from 'express';
import crypto from 'node:crypto';
import { supabase } from '../supabase.js';
import { requireAgency } from '../middleware/auth.js';

const router = Router();
router.use(requireAgency);

const EDITABLE = ['scheduled', 'open'];
const OPEN_MINUTES_BEFORE = 30;

const wrap = (fn) => (req, res) =>
  fn(req, res).catch((err) => {
    console.error('interviews route error:', err);
    res.status(500).json({ error: 'Server error' });
  });

function validate(body, { checkFuture = true } = {}) {
  const errors = [];
  const title = String(body.title || '').trim();
  if (!title || title.length > 150) errors.push('Title is required (max 150 characters).');

  const description = String(body.description || '').trim().slice(0, 1000);

  const start = new Date(body.scheduled_start);
  const end = new Date(body.scheduled_end);
  if (isNaN(start) || isNaN(end)) errors.push('Date and times are required.');
  else {
    if (checkFuture && start <= new Date()) errors.push('Start time must be in the future.');
    if (end <= start) errors.push('End time must be after the start time.');
  }

  const max = Number(body.max_participants);
  if (!Number.isInteger(max) || max < 2 || max > 20) {
    errors.push('Maximum participants must be between 2 and 20 (including the Agency host).');
  }

  if (errors.length) return { errors };
  return {
    values: {
      title,
      description,
      scheduled_start: start.toISOString(),
      scheduled_end: end.toISOString(),
      max_participants: max
    }
  };
}

// Logging must never be able to break the action it is recording
async function logEvent(interviewId, agentId, type, data = {}) {
  try {
    const { error } = await supabase.from('interview_events').insert({
      interview_id: interviewId,
      actor_type: 'agency',
      actor_id: agentId,
      event_type: type,
      event_data: data
    });
    if (error) console.error('event log failed:', error.message);
  } catch (err) {
    console.error('event log failed:', err.message);
  }
}

function withOpenFlag(iv) {
  const now = Date.now();
  const opensAt = new Date(iv.scheduled_start).getTime() - OPEN_MINUTES_BEFORE * 60000;
  const endsAt = new Date(iv.scheduled_end).getTime();
  return { ...iv, open_now: iv.status !== 'cancelled' && now >= opensAt && now < endsAt };
}

// List upcoming interviews
router.get('/', wrap(async (req, res) => {
  const { data, error } = await supabase
    .from('interviews')
    .select('*')
    .in('status', ['scheduled', 'open', 'live'])
    .order('scheduled_start', { ascending: true });
  if (error) throw error;
  res.json({ interviews: data.map(withOpenFlag) });
}));

// Get one interview
router.get('/:id', wrap(async (req, res) => {
  const { data } = await supabase
    .from('interviews').select('*').eq('id', req.params.id).maybeSingle();
  if (!data) return res.status(404).json({ error: 'Interview not found' });
  res.json({ interview: withOpenFlag(data) });
}));

// Create
router.post('/', wrap(async (req, res) => {
  const { values, errors } = validate(req.body);
  if (errors) return res.status(400).json({ error: errors.join(' ') });

  const { data, error } = await supabase
    .from('interviews')
    .insert({
      ...values,
      host_user_id: req.agent.id,
      created_by: req.agent.id,
      livekit_room_name: 'ddha-' + crypto.randomUUID()
    })
    .select()
    .single();
  if (error) throw error;

  await logEvent(data.id, req.agent.id, 'interview_created', { title: data.title });
  res.status(201).json({ interview: data });
}));

// Edit
router.patch('/:id', wrap(async (req, res) => {
  const { data: existing } = await supabase
    .from('interviews').select('id, status, scheduled_start').eq('id', req.params.id).maybeSingle();
  if (!existing) return res.status(404).json({ error: 'Interview not found' });
  if (!EDITABLE.includes(existing.status)) {
    return res.status(409).json({ error: 'This interview can no longer be edited.' });
  }

  const startChanged =
    new Date(req.body.scheduled_start).getTime() !== new Date(existing.scheduled_start).getTime();
  const { values, errors } = validate(req.body, { checkFuture: startChanged });
  if (errors) return res.status(400).json({ error: errors.join(' ') });

  const { data, error } = await supabase
    .from('interviews').update(values).eq('id', existing.id).select().single();
  if (error) throw error;

  // Keep invitation expiry in step with the interview's end time
  await supabase.from('invitations')
    .update({ expires_at: values.scheduled_end })
    .eq('interview_id', existing.id)
    .in('status', ['pending', 'opened']);

  await logEvent(existing.id, req.agent.id, 'interview_updated', values);
  res.json({ interview: data });
}));

// Cancel
router.post('/:id/cancel', wrap(async (req, res) => {
  const { data: existing } = await supabase
    .from('interviews').select('id, status').eq('id', req.params.id).maybeSingle();
  if (!existing) return res.status(404).json({ error: 'Interview not found' });
  if (!EDITABLE.includes(existing.status)) {
    return res.status(409).json({ error: 'This interview can no longer be cancelled.' });
  }

  const { error } = await supabase
    .from('interviews').update({ status: 'cancelled' }).eq('id', existing.id);
  if (error) throw error;

  await logEvent(existing.id, req.agent.id, 'interview_cancelled');
  res.json({ ok: true });
}));

export default router;
