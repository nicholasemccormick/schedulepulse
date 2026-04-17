export type JobType = 'one-time' | 'recurring' | 'delayed';
export type JobStatus = 'pending' | 'running' | 'completed' | 'failed' | 'cancelled';

export interface JobRun {
  runAt: string;
  statusCode: number;
  responseBody?: string;
  error?: string;
}

export interface Job {
  id: string;
  agentId: string;
  userId: string;
  label?: string;
  webhookUrl: string;
  payload: Record<string, unknown>;
  schedule: string;
  type: JobType;
  status: JobStatus;
  createdAt: string;
  nextRunAt: string;
  lastRunAt?: string;
  lastStatusCode?: number;
  runCount: number;
  maxRuns?: number;
  history: JobRun[];
}

export interface CreateJobBody {
  agentId: string;
  userId: string;
  label?: string;
  webhookUrl: string;
  payload: Record<string, unknown>;
  schedule: string;
  type: JobType;
  maxRuns?: number;
}

export interface UpdateJobBody {
  schedule?: string;
  payload?: Record<string, unknown>;
  label?: string;
}
