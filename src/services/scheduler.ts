// ─────────────────────────────────────────────────────────────────────────────
// SchedulePulse Scheduler
//
// A background loop that runs every SCHEDULER_TICK_MS (default 30s), finds all
// pending jobs whose nextRunAt <= now(), fires their webhooks, and updates
// their status/history/nextRunAt.
//
// Supports three job types:
//   - one-time : fires once, then status = 'completed'
//   - delayed  : same as one-time (fires once after a delay)
//   - recurring: schedule is a cron expression; nextRunAt is recomputed after
//                each run. Respects maxRuns if provided.
// ─────────────────────────────────────────────────────────────────────────────

import cron from 'node-cron';
import { store } from '../db/store';
import { Job } from '../types';
import { executeWebhook } from './executor';

const DEFAULT_TICK_MS = 30_000;

function tickMs(): number {
  const raw = process.env['SCHEDULER_TICK_MS'];
  if (!raw) return DEFAULT_TICK_MS;
  const parsed = parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : DEFAULT_TICK_MS;
}

/**
 * Compute the next run time for a recurring job using the cron schedule.
 * Returns null if the schedule is invalid.
 *
 * We keep it simple and accurate enough for a 30-second tick: walk forward in
 * 1-minute increments from `from` until we find a minute that matches the
 * cron expression, up to a cap of 366 days.
 */
export function computeNextCronRun(cronExpr: string, from: Date): Date | null {
  if (!cron.validate(cronExpr)) return null;

  const parts = cronExpr.trim().split(/\s+/);
  if (parts.length !== 5 && parts.length !== 6) return null;

  // Normalize to the 5-field form (minute hour dom month dow) for our matcher.
  const [minuteF, hourF, domF, monthF, dowF] = parts.length === 6 ? parts.slice(1) : parts;

  function matchField(field: string, value: number, min: number, max: number): boolean {
    if (field === '*') return true;
    return field.split(',').some(piece => {
      // step: */n or a-b/n
      let step = 1;
      let rangePart = piece;
      const stepIdx = piece.indexOf('/');
      if (stepIdx >= 0) {
        step     = parseInt(piece.slice(stepIdx + 1), 10);
        rangePart = piece.slice(0, stepIdx);
        if (!Number.isFinite(step) || step <= 0) return false;
      }

      let lo = min;
      let hi = max;
      if (rangePart !== '*' && rangePart !== '') {
        const dashIdx = rangePart.indexOf('-');
        if (dashIdx >= 0) {
          lo = parseInt(rangePart.slice(0, dashIdx), 10);
          hi = parseInt(rangePart.slice(dashIdx + 1), 10);
        } else {
          lo = parseInt(rangePart, 10);
          hi = lo;
        }
        if (!Number.isFinite(lo) || !Number.isFinite(hi)) return false;
      }

      if (value < lo || value > hi) return false;
      return ((value - lo) % step) === 0;
    });
  }

  // Start at the next minute boundary after `from`.
  const candidate = new Date(from.getTime());
  candidate.setSeconds(0, 0);
  candidate.setMinutes(candidate.getMinutes() + 1);

  const capMs = 366 * 24 * 60 * 60 * 1000;
  const limit = from.getTime() + capMs;

  while (candidate.getTime() <= limit) {
    const minute = candidate.getMinutes();
    const hour   = candidate.getHours();
    const dom    = candidate.getDate();
    const month  = candidate.getMonth() + 1;
    const dow    = candidate.getDay();

    if (
      matchField(minuteF!, minute, 0, 59) &&
      matchField(hourF!,   hour,   0, 23) &&
      matchField(domF!,    dom,    1, 31) &&
      matchField(monthF!,  month,  1, 12) &&
      matchField(dowF!,    dow,    0, 6)
    ) {
      return candidate;
    }
    candidate.setMinutes(candidate.getMinutes() + 1);
  }

  return null;
}

async function runJob(job: Job): Promise<void> {
  // Mark running so a slow tick doesn't double-fire the same job.
  job.status = 'running';
  store.set(job);

  const run = await executeWebhook(job);

  job.runCount      = job.runCount + 1;
  job.lastRunAt     = run.runAt;
  job.lastStatusCode = run.statusCode;
  job.history.push(run);
  // keep history bounded
  if (job.history.length > 100) {
    job.history = job.history.slice(-100);
  }

  const succeeded = run.statusCode >= 200 && run.statusCode < 300;

  if (job.type === 'recurring') {
    if (job.maxRuns !== undefined && job.runCount >= job.maxRuns) {
      job.status = succeeded ? 'completed' : 'failed';
    } else {
      const next = computeNextCronRun(job.schedule, new Date());
      if (next) {
        job.nextRunAt = next.toISOString();
        job.status    = 'pending';
      } else {
        job.status = 'failed';
      }
    }
  } else {
    // one-time / delayed — fire once
    job.status = succeeded ? 'completed' : 'failed';
  }

  store.set(job);
}

export function startScheduler(): NodeJS.Timeout {
  const interval = tickMs();
  process.stderr.write(`SchedulePulse scheduler started (tick=${interval}ms)\n`);

  return setInterval(async () => {
    const now = new Date();
    const due = store.listDue(now);
    if (due.length > 0) {
      process.stderr.write(`Scheduler checking ${due.length} due job(s) at ${now.toISOString()}\n`);
    } else {
      process.stderr.write(`Scheduler tick at ${now.toISOString()} — no due jobs\n`);
    }
    for (const job of due) {
      void runJob(job).catch(err => {
        process.stderr.write(`Job ${job.id} failed: ${err instanceof Error ? err.message : String(err)}\n`);
      });
    }
  }, interval);
}
