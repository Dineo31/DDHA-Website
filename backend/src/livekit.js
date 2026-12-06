import { AccessToken } from 'livekit-server-sdk';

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
  at.addGrant({
    roomJoin: true,
    room,
    canPublish: true,
    canSubscribe: true,
    canPublishData: host
  });
  return at.toJwt();
}
