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

const app = express();
app.set('trust proxy', 1);
app.use(express.json());

const allowed = (process.env.ALLOWED_ORIGIN || '').split(',').filter(Boolean);
app.use(cors({ origin: allowed }));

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

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log('Listening on ' + PORT));
startSweeper();
