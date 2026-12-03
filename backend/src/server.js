import express from 'express';
import cors from 'cors';
import { createClient } from '@supabase/supabase-js';

const app = express();
app.use(express.json());

const allowed = (process.env.ALLOWED_ORIGIN || '').split(',').filter(Boolean);
app.use(cors({ origin: allowed }));

app.get('/health', (req, res) => {
  res.json({ ok: true, service: 'ddha-interview' });
});

app.get('/health/db', async (req, res) => {
  try {
    const supabase = createClient(
      process.env.SUPABASE_URL,
      process.env.SUPABASE_SERVICE_ROLE_KEY
    );
    const { error } = await supabase
      .from('interviews')
      .select('*', { count: 'exact', head: true });
    if (error) throw error;
    res.json({ ok: true, database: 'connected' });
  } catch (err) {
    console.error('DB health check failed:', err.message);
    res.status(500).json({ ok: false, database: 'unreachable' });
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log('Listening on ' + PORT));
