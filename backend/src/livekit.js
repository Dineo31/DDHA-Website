import * as LK from 'livekit-server-sdk';

const { AccessToken, TrackSource } = LK;

export async function makeToken({ identity, name, room, host = false, metadata }) {
  const { LIVEKIT_API_KEY, LIVEKIT_API_SECRET } = process.env;
  if (!LIVEKIT_API_KEY || !LIVEKIT_API_SECRET || !process.env.LIVEKIT_URL) {
    throw new Error('LiveKit environment variables are missing');
  }
  const at = new AccessToken(LIVEKIT_API_KEY, LIVEKIT_API_SECRET, {
    identity,
    name,
    ttl: '2h',
    metadata: metadata || (host ? JSON.stringify({ role: 'host' }) : undefined)
  });

  const grant = {
    roomJoin: true,
    room,
    canPublish: true,
    canSubscribe: true,
    canPublishData: host
  };
  // Microphone and camera only (no screen sharing)
  if (TrackSource) {
    grant.canPublishSources = [TrackSource.MICROPHONE, TrackSource.CAMERA];
  }
  at.addGrant(grant);
  return at.toJwt();
}
