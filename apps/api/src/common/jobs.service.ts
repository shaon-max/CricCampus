import { Global, Injectable, Logger, Module } from '@nestjs/common';
import { randomUUID } from 'node:crypto';

export interface JobRecord { id: string; name: string; status: 'QUEUED' | 'RUNNING' | 'DONE' | 'FAILED'; queuedAt: Date; startedAt?: Date; finishedAt?: Date; result?: unknown; error?: string }

/** Serial background job runner (ranking recalculation, snapshots). Visible in admin monitoring. */
@Injectable()
export class JobsService {
  private readonly log = new Logger('Jobs');
  private jobs: JobRecord[] = [];
  private chain: Promise<unknown> = Promise.resolve();

  enqueue(name: string, fn: () => Promise<unknown>): JobRecord {
    const job: JobRecord = { id: randomUUID(), name, status: 'QUEUED', queuedAt: new Date() };
    this.jobs.unshift(job);
    this.jobs = this.jobs.slice(0, 100);
    this.chain = this.chain.then(async () => {
      job.status = 'RUNNING';
      job.startedAt = new Date();
      try {
        job.result = await fn();
        job.status = 'DONE';
      } catch (e) {
        job.status = 'FAILED';
        job.error = (e as Error).message;
        this.log.error(`${name} failed: ${job.error}`);
      } finally {
        job.finishedAt = new Date();
      }
    });
    return job;
  }

  list() {
    return this.jobs;
  }
}

@Global()
@Module({ providers: [JobsService], exports: [JobsService] })
export class JobsModule {}
