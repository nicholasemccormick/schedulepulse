#!/usr/bin/env node
// ─────────────────────────────────────────────────────────────────────────────
// SchedulePulse API — scheduling service for AI agents
//
// Environment variables:
//   PORT                     — HTTP port  (default: 3003)
//   SCHEDULEPULSE_BASE_URL   — Public base URL (documentation only)
//   API_KEY_SECRET           — Optional API key to require on all requests
//   WEBHOOK_TIMEOUT_MS       — Webhook fetch timeout (default: 5000)
//   SCHEDULER_TICK_MS        — Scheduler loop interval (default: 30000)
// ─────────────────────────────────────────────────────────────────────────────

import 'dotenv/config';
import express, { Request, Response, NextFunction } from 'express';
import { startScheduler } from './services/scheduler';
import jobsRouter from './routes/jobs';

const app  = express();
const port = parseInt(process.env.PORT || '3003', 10);
const apiKey = process.env['API_KEY_SECRET'];

app.use(express.json());

// ── Optional API key auth ────────────────────────────────────────────────────
if (apiKey) {
  app.use((req: Request, res: Response, next: NextFunction) => {
    if (req.path === '/health' || req.path === '/openapi.json') {
      return next();
    }
    const key = req.headers['x-api-key'];
    if (key !== apiKey) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    next();
  });
}

// ── Routes ───────────────────────────────────────────────────────────────────
app.use('/jobs', jobsRouter);

app.get('/health', (_req: Request, res: Response) => {
  res.json({ status: 'ok', service: 'schedulepulse-api' });
});

// Serve OpenAPI spec
import { readFileSync } from 'fs';
import { join }         from 'path';

app.get('/openapi.json', (_req: Request, res: Response) => {
  try {
    const spec = readFileSync(join(__dirname, '../../openapi.json'), 'utf-8');
    res.json(JSON.parse(spec));
  } catch {
    res.status(500).json({ error: 'OpenAPI spec not found' });
  }
});

// ── Start ────────────────────────────────────────────────────────────────────
app.listen(port, '0.0.0.0', () => {
  console.error(`schedulepulse-api running on port ${port}`);
  startScheduler();
});
