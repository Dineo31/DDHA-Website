import express, { Router } from 'express';
import { WebhookReceiver } from 'livekit-server-sdk';
import { supabase } from '../supabase.js';
import { roomClient, logEvent } from '../interviewControl.js';

const router = Router();
let receiver = null;
const getReceiver = () =>
  (receiver ||= new WebhookReceiver(
    process.env.LIVEKIT_API_KEY, process.env.LIVEKIT_API_SECRET));

async function handle(event) {
  if (!['participant_joined', 'participant_left'].includes(event.event)) return;
  const roomName = event.room?.name;
  const identity = event.participant?.identity;
  if (!roomName || !identity) return;

  const { data: iv } = await supabase
    .from('interviews').select('id, status')
    .eq('livekit_room_name', roomName).maybeSingle();
  if (!iv) return;

  const nowIso = new Date().toISOString();

  // The Agency host
  if (identity.startsWith('agency-')) {
    if (event.event === 'participant_joined') {
      await supabase.from('interviews').update({ host_left_at: null }).eq('id', iv.id);
      await logEvent(iv.id, 'system', null, 'host_connected');
    } else if (iv.status === 'live') {
      await supabase.from('interviews').update({ host_left_at: nowIso }).eq('id', iv.id);
      await logEvent(iv.id, 'system', null, 'host_disconnected');
    }
    return;
  }

  // A participant
  const { data: p } = await supabase
    .from('interview_participants')
    .select('id, status, admitted_at, joined_at')
    .eq('interview_id', iv.id).eq('participant_identity', identity).maybeSingle();

  if (event.event === 'participant_joined') {
    // Safety net: kick anyone who is not currently admitted (for example a removed
    // participant reusing an old token)
    if (!p || p.status === 'removed' || !p.admitted_at) {
      try { await roomClient().removeParticipant(roomName, identity); } catch {}
      await logEvent(iv.id, 'system', null, 'unauthorised_join_blocked');
      return;
    }
    await supabase.from('interview_participants')
      .update({ status: 'connected', joined_at: p.joined_at || nowIso, left_at: null })
      .eq('id', p.id);
    await logEvent(iv.id, 'participant', p.id, 'participant_joined');
  } else if (p && p.status !== 'removed') {
    await supabase.from('interview_participants')
      .update({ status: 'disconnected', left_at: nowIso }).eq('id', p.id);
    await logEvent(iv.id, 'participant', p.id, 'participant_left');
  }
}

router.post('/webhooks/livekit',
  express.raw({ type: '*/*', limit: '1mb' }),
  async (req, res) => {
    let event;
    try {
      event = await getReceiver().receive(req.body.toString('utf8'), req.get('Authorization'));
    } catch (err) {
      console.error('webhook rejected:', err.message);
      return res.status(401).json({ error: 'Invalid webhook' });
    }
    try {
      await handle(event);
    } catch (err) {
      console.error('webhook handler error:', err);
    }
    res.status(200).json({ ok: true });
  });

export default router;
