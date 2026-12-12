import { EgressClient, EncodedFileOutput, EncodedFileType } from 'livekit-server-sdk';
import { supabase } from './supabase.js';
import { logEvent } from './interviewControl.js';

const REQUIRED = [
  'RECORDING_S3_ENDPOINT', 'RECORDING_S3_REGION',
  'RECORDING_S3_ACCESS_KEY', 'RECORDING_S3_SECRET', 'RECORDING_S3_BUCKET'
];

function egressClient() {
  const url = process.env.LIVEKIT_URL
    .replace(/^wss:/, 'https:')
    .replace(/^ws:/, 'http:');
  return new EgressClient(
    url, process.env.LIVEKIT_API_KEY, process.env.LIVEKIT_API_SECRET);
}

// Starts an audio-only recording of the whole room. Safe to call more than once.
export async function startRecording(iv, actorType = 'system', actorId = null) {
  const startedAt = new Date().toISOString();
  const path = iv.id + '/' + startedAt.replace(/[:.]/g, '-') + '.ogg';

  const { data: rec, error: insErr } = await supabase
    .from('recordings')
    .insert({
      interview_id: iv.id,
      status: 'starting',
      format: 'ogg',
      storage_path: path,
      started_at: startedAt
    })
    .select('id').single();
  if (insErr) {
    if (insErr.code === '23505') return { ok: true, already: true };
    throw insErr;
  }

  const fail = async (message) => {
    await supabase.from('recordings').update({
      status: 'failed',
      error_message: message.slice(0, 500),
      completed_at: new Date().toISOString()
    }).eq('id', rec.id);
    await logEvent(iv.id, 'system', null, 'recording_failed', { reason: message.slice(0, 200) });
    return { ok: false, message };
  };

  if (REQUIRED.some((k) => !process.env[k])) {
    return fail('Recording storage is not configured on the server.');
  }

  try {
    const output = new EncodedFileOutput({
      fileType: EncodedFileType.OGG,
      filepath: path,
      output: {
        case: 's3',
        value: {
          accessKey: process.env.RECORDING_S3_ACCESS_KEY,
          secret: process.env.RECORDING_S3_SECRET,
          bucket: process.env.RECORDING_S3_BUCKET,
          region: process.env.RECORDING_S3_REGION,
          endpoint: process.env.RECORDING_S3_ENDPOINT,
          forcePathStyle: true
        }
      }
    });

    // audioOnly: true means no video is ever written to the file
    const info = await egressClient().startRoomCompositeEgress(
      iv.livekit_room_name, { file: output }, { audioOnly: true });

    await supabase.from('recordings')
      .update({ livekit_egress_id: info.egressId }).eq('id', rec.id);
    await logEvent(iv.id, actorType, actorId, 'recording_requested');
    return { ok: true };
  } catch (err) {
    console.error('startRecording failed:', err.message);
    return fail('Could not start the recording: ' + err.message);
  }
}

// Safety net: settle recordings whose webhook never arrived, using the storage bucket itself
export async function reconcileRecordings() {
  const { data: recs, error } = await supabase
    .from('recordings')
    .select('id, interview_id, status, storage_path, interviews(status)')
    .in('status', ['starting', 'recording', 'processing']);
  if (error) throw error;

  const bucket = process.env.RECORDING_S3_BUCKET || 'recordings';

  for (const r of recs || []) {
    const interview = Array.isArray(r.interviews) ? r.interviews[0] : r.interviews;
    if (!interview || interview.status === 'live') continue; // still going

    const slash = r.storage_path.lastIndexOf('/');
    const folder = r.storage_path.slice(0, slash);
    const name = r.storage_path.slice(slash + 1);

    const { data: files } = await supabase.storage.from(bucket).list(folder);
    const file = (files || []).find((f) => f.name === name);

    if (file) {
      await supabase.from('recordings').update({
        status: 'completed',
        completed_at: new Date().toISOString(),
        size_bytes: Number(file.metadata?.size || 0) || null
      }).eq('id', r.id).in('status', ['starting', 'recording', 'processing']);
      await logEvent(r.interview_id, 'system', null, 'recording_completed',
        { source: 'storage_check' });
      continue;
    }

    // No file yet: only give up 10 minutes after the interview ended
    const { data: ev } = await supabase
      .from('interview_events').select('created_at')
      .eq('interview_id', r.interview_id).eq('event_type', 'interview_ended')
      .order('created_at', { ascending: false }).limit(1);
    const endedAt = ev?.[0] ? new Date(ev[0].created_at).getTime() : null;
    if (endedAt && Date.now() - endedAt > 10 * 60000) {
      await supabase.from('recordings').update({
        status: 'failed',
        error_message: 'No recording file was found 10 minutes after the interview ended.',
        completed_at: new Date().toISOString()
      }).eq('id', r.id).in('status', ['starting', 'recording', 'processing']);
      await logEvent(r.interview_id, 'system', null, 'recording_failed',
        { source: 'storage_check' });
    }
  }
  }
