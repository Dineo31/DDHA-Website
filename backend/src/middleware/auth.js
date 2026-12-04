import { supabase } from '../supabase.js';

export async function requireAgency(req, res, next) {
  try {
    const token = (req.headers.authorization || '').replace(/^Bearer /, '');
    if (!token) return res.status(401).json({ error: 'Not signed in' });

    const { data, error } = await supabase.auth.getUser(token);
    if (error || !data?.user) {
      console.error('getUser failed:', error?.message);
      return res.status(401).json({ error: 'Invalid session' });
    }

    const { data: agent, error: agentError } = await supabase
      .from('agency_users')
      .select('id, full_name, role, active')
      .eq('id', data.user.id)
      .single();

    if (agentError) {
      console.error('agency lookup failed:', agentError.code, agentError.message);
    }

    if (!agent || !agent.active) {
      return res.status(403).json({ error: 'Not authorised' });
    }

    req.agent = agent;
    next();
  } catch (err) {
    console.error('requireAgency crashed:', err);
    res.status(500).json({ error: 'Server error' });
  }
}
