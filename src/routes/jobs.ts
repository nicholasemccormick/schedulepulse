import { Router, Request, Response } from 'express';
import { randomUUID } from 'crypto';
import cron from 'node-cron';
import { store } from '../db/store';
import { computeNextCronRun } from '../services/scheduler';
import { CreateJobBody, Job, JobStatus, UpdateJobBody } from '../types';

const router = Router();

const JOB_TYPES   = ['one-time', 'recurring', 'delayed'] as const;
const JOB_STATUSES: JobStatus[] = ['pending', 'running', 'completed', 'failed', 'cancelled'];

function computeNextRunAt(type: CreateJobBody['type'], schedule: string, now: Date): Date | null {
  if (type === 'recurring') {
    return computeNextCronRun(schedule, now);
  }
  // one-time / delayed: schedule must be a parseable ISO datetime
  const parsed = new Date(schedule);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed;
}

// ── POST /jobs — create a new scheduled job ──────────────────────────────────
router.post('/', (req: Request, res: Response) => {
  const body = req.body as CreateJobBody;

  if (!body.agentId || !body.userId || !body.webhookUrl || !body.schedule || !body.type) {
    res.status(400).json({ error: 'agentId, userId, webhookUrl, schedule, and type are required' });
    return;
  }
  if (!JOB_TYPES.includes(body.type)) {
    res.status(400).json({ error: `type must be one of: ${JOB_TYPES.join(', ')}` });
    return;
  }
  if (body.payload === undefined || body.payload === null || typeof body.payload !== 'object') {
    res.status(400).json({ error: 'payload is required and must be an object' });
    return;
  }
  if (body.type === 'recurring' && !cron.validate(body.schedule)) {
    res.status(400).json({ error: 'schedule must be a valid cron expression for recurring jobs' });
    return;
  }
  if (body.maxRuns !== undefined && body.type !== 'recurring') {
    res.status(400).json({ error: 'maxRuns is only valid for recurring jobs' });
    return;
  }

  const now = new Date();
  const nextRunAtDate = computeNextRunAt(body.type, body.schedule, now);
  if (!nextRunAtDate) {
    res.status(400).json({ error: 'schedule could not be parsed into a future run time' });
    return;
  }

  const job: Job = {
    id:         randomUUID(),
    agentId:    body.agentId,
    userId:     body.userId,
    label:      body.label,
    webhookUrl: body.webhookUrl,
    payload:    body.payload,
    schedule:   body.schedule,
    type:       body.type,
    status:     'pending',
    createdAt:  now.toISOString(),
    nextRunAt:  nextRunAtDate.toISOString(),
    runCount:   0,
    maxRuns:    body.maxRuns,
    history:    [],
  };

  store.set(job);

  res.status(201).json({
    jobId:     job.id,
    status:    job.status,
    nextRunAt: job.nextRunAt,
  });
});

// ── GET /jobs — list jobs ────────────────────────────────────────────────────
router.get('/', (req: Request, res: Response) => {
  const agentId = typeof req.query['agentId'] === 'string' ? req.query['agentId'] : undefined;
  const userId  = typeof req.query['userId']  === 'string' ? req.query['userId']  : undefined;
  const statusQ = typeof req.query['status']  === 'string' ? req.query['status']  : undefined;
  const limitQ  = typeof req.query['limit']   === 'string' ? parseInt(req.query['limit'], 10) : undefined;

  let status: JobStatus | undefined;
  if (statusQ !== undefined) {
    if (!JOB_STATUSES.includes(statusQ as JobStatus)) {
      res.status(400).json({ error: `status must be one of: ${JOB_STATUSES.join(', ')}` });
      return;
    }
    status = statusQ as JobStatus;
  }

  const results = store.list({ agentId, userId, status, limit: limitQ });
  res.json(results);
});

// ── GET /jobs/:jobId — get a job ─────────────────────────────────────────────
router.get('/:jobId', (req: Request, res: Response) => {
  const job = store.get(req.params['jobId']!);
  if (!job) {
    res.status(404).json({ error: 'Job not found' });
    return;
  }
  res.json(job);
});

// ── PATCH /jobs/:jobId — update schedule / payload / label ───────────────────
router.patch('/:jobId', (req: Request, res: Response) => {
  const job = store.get(req.params['jobId']!);
  if (!job) {
    res.status(404).json({ error: 'Job not found' });
    return;
  }
  if (job.status !== 'pending') {
    res.status(409).json({ error: `Cannot update a job with status: ${job.status}` });
    return;
  }

  const body = req.body as UpdateJobBody;

  if (body.label !== undefined) {
    job.label = body.label;
  }

  if (body.payload !== undefined) {
    if (typeof body.payload !== 'object' || body.payload === null) {
      res.status(400).json({ error: 'payload must be an object' });
      return;
    }
    job.payload = body.payload;
  }

  if (body.schedule !== undefined) {
    if (job.type === 'recurring' && !cron.validate(body.schedule)) {
      res.status(400).json({ error: 'schedule must be a valid cron expression for recurring jobs' });
      return;
    }
    const next = computeNextRunAt(job.type, body.schedule, new Date());
    if (!next) {
      res.status(400).json({ error: 'schedule could not be parsed into a future run time' });
      return;
    }
    job.schedule  = body.schedule;
    job.nextRunAt = next.toISOString();
  }

  store.set(job);
  res.json(job);
});

// ── DELETE /jobs/:jobId — cancel a job ───────────────────────────────────────
router.delete('/:jobId', (req: Request, res: Response) => {
  const job = store.get(req.params['jobId']!);
  if (!job) {
    res.status(404).json({ error: 'Job not found' });
    return;
  }
  if (job.status === 'completed' || job.status === 'cancelled') {
    res.status(409).json({ error: `Cannot cancel a job with status: ${job.status}` });
    return;
  }
  job.status = 'cancelled';
  store.set(job);
  res.json({ jobId: job.id, status: 'cancelled' });
});

// ── GET /jobs/:jobId/history — execution history ─────────────────────────────
router.get('/:jobId/history', (req: Request, res: Response) => {
  const job = store.get(req.params['jobId']!);
  if (!job) {
    res.status(404).json({ error: 'Job not found' });
    return;
  }
  res.json({
    jobId:    job.id,
    runCount: job.runCount,
    history:  job.history,
  });
});

export default router;
