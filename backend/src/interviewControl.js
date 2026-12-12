import { RoomServiceClient, EgressClient } from 'livekit-server-sdk';
import { supabase } from './supabase.js';

export function roomClient() {
  const url = process.env.LIVEKIT_URL
    .replace(/^wss:/, 'https:')
    .replace(/^ws:/, 'http:');
  return new RoomServiceClient(
    url, process.env.LIVEKIT_API_KEY, process.env.LIVEKIT_API_SECRET);
}

export async function logEvent(interviewId, actorType, actorId, type, data = {}) {
  const { error } = await supabase.from('interview_events').insert({
    interview_id: interviewId,
    actor_type: actorType,
    actor_id: actorId,
    event_type: type,
    event_data: data
  });
  if (error) console.error('event log failed:', error.message);
}

export async function hostIsPresent(roomName) {
  try {
    const people = await roomClient().listParticipants(roomName);
    return people.some((p) => p.identity.startsWith('agency-'));
  } catch {
    return false;
  }
}

// Ends a live interview and closes the room for everyone
export async function endInterview(iv, reason, actorType = 'system', actorId = null) {
  const { data: updated, error } = await supabase
    .from('interviews')
    .update({ status: 'ended' })
    .eq('id', iv.id).eq('status', 'live')
    .select('id');
  if (error) throw error;
  if (!updated?.length) return false;

  // Stop any running recording first, so the file is finalised cleanly
  try {
    const { data: recs } = await supabase
      .from('recordings').select('livekit_egress_id')
      .eq('interview_id', iv.id)
      .in('status', ['starting', 'recording'])
      .not('livekit_egress_id', 'is', null);
    if (recs?.length) {
      const url = process.env.LIVEKIT_URL.replace(/^wss:/, 'https:').replace(/^ws:/, 'http:');
      const egress = new EgressClient(
        url, process.env.LIVEKIT_API_KEY, process.env.LIVEKIT_API_SECRET);
      for (const r of recs) {
        try { await egress.stopEgress(r.livekit_egress_id); }
        catch (err) { console.error('stopEgress failed:', err.message); }
      }
    }
  } catch (err) {
    console.error('stopping recordings failed:', err.message);
  }

  try {
    await roomClient().deleteRoom(iv.livekit_room_name);
  } catch (err) {
    console.error('deleteRoom failed:', err.message);
  }
  await logEvent(iv.id, actorType, actorId, 'interview_ended', { reason });
  return true;
}
