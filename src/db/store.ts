import { Job, JobStatus } from '../types';

const db = new Map<string, Job>();

export interface ListFilter {
  agentId?: string;
  userId?: string;
  status?: JobStatus;
  limit?: number;
}

export const store = {
  set(job: Job): void {
    db.set(job.id, job);
  },

  get(id: string): Job | undefined {
    return db.get(id);
  },

  delete(id: string): boolean {
    return db.delete(id);
  },

  list(filter: ListFilter): Job[] {
    const results: Job[] = [];
    for (const job of db.values()) {
      if (filter.agentId && job.agentId !== filter.agentId) continue;
      if (filter.userId  && job.userId  !== filter.userId)  continue;
      if (filter.status  && job.status  !== filter.status)  continue;
      results.push(job);
    }
    results.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    if (filter.limit && filter.limit > 0) {
      return results.slice(0, filter.limit);
    }
    return results;
  },

  listDue(now: Date): Job[] {
    const results: Job[] = [];
    for (const job of db.values()) {
      if (job.status !== 'pending') continue;
      if (new Date(job.nextRunAt).getTime() <= now.getTime()) {
        results.push(job);
      }
    }
    return results;
  },
};
