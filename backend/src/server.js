import express from 'express';
import cors from 'cors';
import { supabase } from './supabase.js';
import authRoutes from './routes/auth.js';
import interviewRoutes from './routes/interviews.js';
import invitationRoutes from './routes/invitations.js';
import joinRequestRoutes from './routes/joinRequests.js';
import roomRoutes from './routes/rooms.js';
import hostControlRoutes from './routes/hostControls.js';
import webhookRoutes from './routes/webhooks.js';
import { startSweeper } from './sweeper.js';
import recordingRoutes from './routes/recordings.js';
import recordingsAdminRoutes from './routes/recordingsAdmin.js';
import { makeLimiter } from './middleware/publicLimiter.js';

const app = express();
app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use((req, res, next) => {
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'Cache-Control': 'no-store',
    'X-Frame-Options': 'DENY'
  });
  next();
});
app.use(express.json({ limit: '50kb' }));

const allowed = (process.env.ALLOWED_ORIGIN || '').split(',').filter(Boolean);
app.use(cors({ origin: allowed }));
app.use('/api', makeLimiter(600)); // general abuse limit per visitor
app.get('/health', (req, res) => {
  res.json({ ok: true, service: 'ddha-interview' });
});

app.get('/health/db', async (req, res) => {
  const { error } = await supabase
    .from('interviews')
    .select('*', { count: 'exact', head: true });
  if (error) {
    console.error('DB health check failed:', error.message);
    return res.status(500).json({ ok: false, database: 'unreachable' });
  }
  res.json({ ok: true, database: 'connected' });
});

app.use('/api/auth', authRoutes);
app.use('/api/interviews', interviewRoutes);
app.use('/api', invitationRoutes);
app.use('/api', joinRequestRoutes);
app.use('/api', recordingRoutes);
app.use('/api', recordingsAdminRoutes);
app.use('/api', roomRoutes);
app.use('/api', hostControlRoutes);
app.use('/api', webhookRoutes);

// Unknown addresses and unexpected errors return JSON, never a stack trace or HTML
app.use((req, res) => res.status(404).json({ error: 'Not found' }));
app.use((err, req, res, next) => {
  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Invalid request body' });
  }
  if (err.type === 'entity.too.large') {
    return res.status(413).json({ error: 'Request too large' });
  }
  console.error('unhandled error:', err.message);
  res.status(500).json({ error: 'Server error' });
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log('Listening on ' + PORT));
startSweeper();
process.on('unhandledRejection', (err) => console.error('unhandledRejection:', err));
