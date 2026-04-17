// ─────────────────────────────────────────────────────────────────────────────
// SchedulePulse Webhook Executor
//
// Fires a POST to the job's webhookUrl with the payload as the body.
// Times out after WEBHOOK_TIMEOUT_MS (default 5s) and records a JobRun.
// ─────────────────────────────────────────────────────────────────────────────

import { Job, JobRun } from '../types';

const DEFAULT_TIMEOUT_MS = 5000;

function timeoutMs(): number {
  const raw = process.env['WEBHOOK_TIMEOUT_MS'];
  if (!raw) return DEFAULT_TIMEOUT_MS;
  const parsed = parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : DEFAULT_TIMEOUT_MS;
}

export async function executeWebhook(job: Job): Promise<JobRun> {
  const runAt = new Date().toISOString();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs());

  try {
    const res = await fetch(job.webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        jobId:     job.id,
        agentId:   job.agentId,
        userId:    job.userId,
        label:     job.label,
        type:      job.type,
        runAt,
        runCount:  job.runCount + 1,
        payload:   job.payload,
      }),
      signal: controller.signal,
    });

    const text = await res.text().catch(() => '');
    const run: JobRun = {
      runAt,
      statusCode: res.status,
      responseBody: text.length > 2000 ? text.slice(0, 2000) + '…' : text,
    };
    if (!res.ok) {
      run.error = `HTTP ${res.status}`;
    }
    return run;
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return {
      runAt,
      statusCode: 0,
      error: message,
    };
  } finally {
    clearTimeout(timer);
  }
}
