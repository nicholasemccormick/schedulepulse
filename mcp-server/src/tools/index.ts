import { Tool } from '@modelcontextprotocol/sdk/types.js';
import { client } from '../client';

// ── Tool definitions ──────────────────────────────────────────────────────────

export const tools: Tool[] = [
  {
    name: 'schedule_job',
    description: 'Schedule a new job that will fire a webhook at the given time (one-time, delayed, or recurring).',
    inputSchema: {
      type: 'object',
      properties: {
        agentId:    { type: 'string', description: 'Identifier of the calling agent' },
        userId:     { type: 'string', description: 'User this job belongs to' },
        label:      { type: 'string', description: 'Optional human-readable label for this job' },
        webhookUrl: { type: 'string', description: 'URL to POST to when the job fires' },
        payload:    { type: 'object', description: 'Arbitrary JSON payload the webhook will receive' },
        schedule:   { type: 'string', description: 'ISO datetime for one-time/delayed jobs, cron expression for recurring' },
        type:       { type: 'string', enum: ['one-time', 'recurring', 'delayed'], description: 'Job type' },
        maxRuns:    { type: 'number', description: 'Optional cap on run count — only valid when type=recurring' },
      },
      required: ['agentId', 'userId', 'webhookUrl', 'payload', 'schedule', 'type'],
    },
  },
  {
    name: 'get_job',
    description: 'Get a scheduled job — its status, next run time, run count, and execution history.',
    inputSchema: {
      type: 'object',
      properties: {
        jobId: { type: 'string', description: 'ID of the job to retrieve' },
      },
      required: ['jobId'],
    },
  },
  {
    name: 'list_jobs',
    description: 'List scheduled jobs, optionally filtered by agent, user, status, or limit.',
    inputSchema: {
      type: 'object',
      properties: {
        agentId: { type: 'string', description: 'Filter by agent ID' },
        userId:  { type: 'string', description: 'Filter by user ID' },
        status:  { type: 'string', enum: ['pending', 'running', 'completed', 'failed', 'cancelled'], description: 'Filter by status' },
        limit:   { type: 'number', description: 'Maximum number of jobs to return' },
      },
    },
  },
  {
    name: 'cancel_job',
    description: 'Cancel a scheduled job. The job will not fire again.',
    inputSchema: {
      type: 'object',
      properties: {
        jobId: { type: 'string', description: 'ID of the job to cancel' },
      },
      required: ['jobId'],
    },
  },
  {
    name: 'update_job',
    description: "Update a pending job's schedule, payload, or label without cancelling it.",
    inputSchema: {
      type: 'object',
      properties: {
        jobId:    { type: 'string', description: 'ID of the job to update' },
        schedule: { type: 'string', description: 'New schedule (ISO datetime or cron expression)' },
        payload:  { type: 'object', description: 'New payload' },
        label:    { type: 'string', description: 'New label' },
      },
      required: ['jobId'],
    },
  },
  {
    name: 'get_job_history',
    description: 'Get a job\'s execution history — timestamps, HTTP status codes, response bodies, and errors.',
    inputSchema: {
      type: 'object',
      properties: {
        jobId: { type: 'string', description: 'ID of the job' },
      },
      required: ['jobId'],
    },
  },
];

// ── Tool handlers ─────────────────────────────────────────────────────────────

export async function handleTool(name: string, args: Record<string, unknown>): Promise<unknown> {
  switch (name) {
    case 'schedule_job':
      return client.post('/jobs', args);

    case 'get_job':
      return client.get(`/jobs/${args['jobId']}`);

    case 'list_jobs': {
      const qs = new URLSearchParams();
      if (typeof args['agentId'] === 'string') qs.set('agentId', args['agentId']);
      if (typeof args['userId']  === 'string') qs.set('userId',  args['userId']);
      if (typeof args['status']  === 'string') qs.set('status',  args['status']);
      if (typeof args['limit']   === 'number') qs.set('limit',   String(args['limit']));
      const query = qs.toString();
      return client.get(`/jobs${query ? `?${query}` : ''}`);
    }

    case 'cancel_job':
      return client.delete(`/jobs/${args['jobId']}`);

    case 'update_job': {
      const { jobId, ...body } = args;
      return client.patch(`/jobs/${jobId}`, body);
    }

    case 'get_job_history':
      return client.get(`/jobs/${args['jobId']}/history`);

    default:
      throw new Error(`Unknown tool: ${name}`);
  }
}
