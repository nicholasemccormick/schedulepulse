# SchedulePulse

**Scheduling API for AI agents — one-time, delayed, and recurring jobs that fire webhooks when due.**

SchedulePulse lets AI agents schedule work for later. An agent hands SchedulePulse a webhook URL, a payload, and a schedule; when the time arrives SchedulePulse POSTs the payload back to the agent. Think of it as `setTimeout` and `cron` as a service, designed for agents that can't hold state between turns.

---

## Why SchedulePulse?

Agents don't stay resident. They're invoked, they act, they exit. That makes any "do this in 10 minutes" or "run this every Monday at 9am" request painful — the agent has nowhere to keep the timer. SchedulePulse owns the clock:

1. **Agent needs to defer work** → calls `POST /jobs`
2. **SchedulePulse persists the job and waits** → scheduler loop checks every 30s
3. **Time arrives** → SchedulePulse POSTs the payload to the agent's webhook
4. **Agent wakes up and resumes** → with all the context it originally stashed

Works the same for one-time reminders, delayed retries, and recurring cron-driven workflows.

---

## Endpoints

### POST /jobs
Create a new scheduled job.

**Request (delayed):**
```json
{
  "agentId": "agent-reminder-v1",
  "userId": "user-123",
  "label": "Follow up on invoice INV-2024-0892",
  "webhookUrl": "https://my-agent.example.com/webhooks/schedulepulse",
  "payload": {
    "action": "send_followup_email",
    "invoiceId": "INV-2024-0892",
    "vendor": "Acme Supplies"
  },
  "schedule": "2026-04-20T14:00:00Z",
  "type": "delayed"
}
```

**Request (recurring):**
```json
{
  "agentId": "agent-digest-v1",
  "userId": "user-123",
  "label": "Weekly Monday digest",
  "webhookUrl": "https://my-agent.example.com/webhooks/schedulepulse",
  "payload": { "action": "build_weekly_digest" },
  "schedule": "0 9 * * 1",
  "type": "recurring",
  "maxRuns": 52
}
```

**Response:**
```json
{
  "jobId": "3f4e2a1b-…",
  "status": "pending",
  "nextRunAt": "2026-04-20T14:00:00.000Z"
}
```

---

### GET /jobs/:jobId
Fetch the full Job object — schedule, status, runCount, history, next run time.

**Response:**
```json
{
  "id": "3f4e2a1b-…",
  "agentId": "agent-digest-v1",
  "userId": "user-123",
  "label": "Weekly Monday digest",
  "webhookUrl": "https://my-agent.example.com/webhooks/schedulepulse",
  "payload": { "action": "build_weekly_digest" },
  "schedule": "0 9 * * 1",
  "type": "recurring",
  "status": "pending",
  "createdAt": "2026-04-17T18:12:00.000Z",
  "nextRunAt": "2026-04-20T09:00:00.000Z",
  "lastRunAt": "2026-04-13T09:00:00.000Z",
  "lastStatusCode": 200,
  "runCount": 3,
  "maxRuns": 52,
  "history": [
    { "runAt": "2026-04-13T09:00:00.000Z", "statusCode": 200, "responseBody": "OK" }
  ]
}
```

---

### GET /jobs
List jobs with optional filters.

Query params: `agentId`, `userId`, `status`, `limit`.

```
GET /jobs?userId=user-123&status=pending&limit=20
```

Returns an array of Job objects, newest first.

---

### PATCH /jobs/:jobId
Update schedule, payload, or label without cancelling. Only works on `pending` jobs.

**Request:**
```json
{
  "schedule": "2026-04-21T14:00:00Z",
  "label": "Rescheduled follow-up"
}
```

**Response:** the updated Job object.

---

### DELETE /jobs/:jobId
Cancel a pending or recurring job. Returns `{ jobId, status: "cancelled" }`.

---

### GET /jobs/:jobId/history
Execution history — every run's timestamp, HTTP status code, response body, and any error.

**Response:**
```json
{
  "jobId": "3f4e2a1b-…",
  "runCount": 3,
  "history": [
    { "runAt": "2026-04-06T09:00:00.000Z", "statusCode": 200, "responseBody": "OK" },
    { "runAt": "2026-04-13T09:00:00.000Z", "statusCode": 200, "responseBody": "OK" },
    { "runAt": "2026-04-20T09:00:00.000Z", "statusCode": 500, "error": "HTTP 500" }
  ]
}
```

---

### GET /health
Health check. Returns `{ status: "ok", service: "schedulepulse-api" }`.

---

## Data Model

**Job**

| Field | Type | Notes |
|---|---|---|
| `id` | string | UUID |
| `agentId` | string | Calling agent |
| `userId` | string | Owning user |
| `label` | string? | Optional human label |
| `webhookUrl` | string | URL that receives the firing payload |
| `payload` | object | JSON sent back to the agent |
| `schedule` | string | ISO datetime (one-time/delayed) or cron (recurring) |
| `type` | string | `one-time` \| `recurring` \| `delayed` |
| `status` | string | `pending` \| `running` \| `completed` \| `failed` \| `cancelled` |
| `createdAt` | string | ISO datetime |
| `nextRunAt` | string | ISO datetime |
| `lastRunAt` | string? | ISO datetime |
| `lastStatusCode` | number? | Last webhook response code |
| `runCount` | number | Total fires |
| `maxRuns` | number? | Cap for recurring jobs |
| `history` | JobRun[] | Up to 100 most recent runs |

**JobRun**

| Field | Type |
|---|---|
| `runAt` | string |
| `statusCode` | number |
| `responseBody` | string? |
| `error` | string? |

---

## MCP Tools

SchedulePulse ships with an MCP server exposing six tools for any MCP client (Claude Desktop, Cursor, etc.):

| Tool | Description |
|---|---|
| `schedule_job` | Agent creates a new scheduled job |
| `get_job` | Agent checks job status |
| `list_jobs` | Agent sees all their jobs |
| `cancel_job` | Agent cancels a job |
| `update_job` | Agent modifies schedule or payload |
| `get_job_history` | Agent reviews execution history |

### MCP Server setup (stdio)

```json
{
  "mcpServers": {
    "schedulepulse": {
      "command": "npx",
      "args": ["-y", "@colossal-api/schedulepulse-mcp"],
      "env": {
        "SCHEDULEPULSE_API_URL": "https://your-schedulepulse-instance.railway.app",
        "SCHEDULEPULSE_API_KEY": "your-key"
      }
    }
  }
}
```

---

## Agent Usage Pattern

```
1. Agent decides to defer work
   → schedule_job({ agentId, userId, webhookUrl, payload, schedule, type })
   ← { jobId, nextRunAt }

2. Agent exits — SchedulePulse holds the timer

3. Time arrives — SchedulePulse POSTs to webhookUrl:
   { jobId, agentId, userId, type, runAt, runCount, payload }

4. Agent receives the webhook and resumes with the original payload

5. For recurring jobs, go to step 3 — nextRunAt is recomputed from the cron
```

The scheduler loop runs every 30 seconds (configurable via `SCHEDULER_TICK_MS`) and fires any job whose `nextRunAt <= now()`. Webhook requests time out after 5 seconds (`WEBHOOK_TIMEOUT_MS`).

---

## Portfolio Synergy

SchedulePulse is the timer layer; pair it with other Colossal APIs for multi-stage agent workflows:

- **With LoopIn** — Agent asks a human to approve a payment (LoopIn), then uses SchedulePulse to re-poll the interrupt every 15 minutes until resolved, with a 24-hour timeout.
- **With SubRadar** — Recurring cron job fires weekly, webhook hits the agent which runs SubRadar to audit new subscriptions and email a summary.
- **With DocPulse** — Delayed job fires 30 days after a document is signed, webhook tells the agent to kick off the renewal review flow.
- **With MeetSync** — Agent negotiates a meeting time via MeetSync, then schedules a one-time SchedulePulse job 15 minutes before the meeting to trigger a prep briefing.

The shared pattern: SchedulePulse owns the clock, the other API owns the domain, the agent owns the orchestration.

---

## Environment Variables

| Variable | Default | Description |
|---|---|---|
| `PORT` | `3003` | API server port |
| `SCHEDULEPULSE_BASE_URL` | `http://localhost:3003` | Public base URL (documentation) |
| `API_KEY_SECRET` | _(none)_ | Optional: require `X-API-Key` header on all requests |
| `WEBHOOK_TIMEOUT_MS` | `5000` | Timeout per webhook fire |
| `SCHEDULER_TICK_MS` | `30000` | How often the scheduler checks for due jobs |

---

## Tech Stack

- TypeScript + Express 4
- `node-cron` for cron validation; next-run computation is done in-process
- In-memory `Map` store for MVP (same pattern as LoopIn) — swap for Postgres/Redis in production
- Background scheduler loop, not per-job timers, so restarts are safe
- Node 20+

---

## Colossal API Portfolio

SchedulePulse is part of the [Colossal API](https://colossal-api.com) suite of infrastructure APIs for AI agents:

- **LoopIn** — Human-in-the-loop interrupt and approval
- **SchedulePulse** — Scheduling and recurring webhooks for agents
- **SubRadar** — Subscription detection and cancellation
- **DocPulse** — Document lifecycle and renewal signals
- **MeetSync** — Calendar negotiation and scheduling

All products share the same design philosophy: simple REST APIs with MCP server wrappers, so agents can use them natively.
