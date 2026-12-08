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
