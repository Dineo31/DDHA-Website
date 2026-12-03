import { Router } from 'express';
import { requireAgency } from '../middleware/auth.js';

const router = Router();

router.get('/me', requireAgency, (req, res) => {
  res.json({ full_name: req.agent.full_name, role: req.agent.role });
});

export default router;
