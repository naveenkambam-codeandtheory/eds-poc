import { randomUUID } from 'node:crypto';
import type { Issue } from '../core/types';
import { runScan, type ScanConfig, type ScanProgress, type ScanReport } from './scanner';

export interface Job {
  id: string;
  status: 'running' | 'done' | 'cancelled' | 'failed';
  progress: ScanProgress;
  issues: Issue[];
  report?: ScanReport;
  error?: string;
  listeners: Set<(event: string, data: unknown) => void>;
  controller: AbortController;
}

const jobs = new Map<string, Job>();
const MAX_JOBS = 20;

export function startJob(cfg: ScanConfig): Job {
  if ([...jobs.values()].filter((j) => j.status === 'running').length >= 3) throw new Error('Too many concurrent scans (max 3)');
  const job: Job = { id: randomUUID(), status: 'running', progress: { phase: 'starting', done: 0, total: 0 }, issues: [], listeners: new Set(), controller: new AbortController() };
  jobs.set(job.id, job);
  while (jobs.size > MAX_JOBS) jobs.delete(jobs.keys().next().value as string);
  const emit = (e: string, d: unknown) => job.listeners.forEach((l) => l(e, d));
  runScan(cfg, {
    signal: job.controller.signal,
    onProgress: (p) => { job.progress = p; emit('progress', p); },
    onIssues: (i) => { job.issues.push(...i); emit('issues', i); },
  }).then((r) => {
    job.report = r;
    job.status = r.cancelled ? 'cancelled' : 'done';
    emit('done', { status: job.status, summary: r.summary, durationMs: r.durationMs });
  }).catch((e: Error) => {
    job.status = 'failed';
    job.error = e.message;
    emit('failed', { error: e.message });
  });
  return job;
}

export const getJob = (id: string) => jobs.get(id);
