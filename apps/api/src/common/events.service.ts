import { Global, Injectable, Logger, Module } from '@nestjs/common';

export type DomainEvent =
  | { type: 'match.finalized'; matchId: string; actorId?: string }
  | { type: 'match.unfinalized'; matchId: string; actorId?: string }
  | { type: 'match.corrected'; matchId: string; actorId?: string };

type Handler = (e: DomainEvent) => Promise<void>;

/**
 * In-process domain event bus (awaited, ordered by priority). Decouples matches from
 * statistics, rankings and tournaments without circular module imports.
 * For multi-instance deployments swap for a queue (BullMQ) with the same contract.
 */
@Injectable()
export class EventsService {
  private readonly log = new Logger('Events');
  private handlers: { priority: number; name: string; fn: Handler }[] = [];

  on(name: string, priority: number, fn: Handler) {
    this.handlers.push({ name, priority, fn });
    this.handlers.sort((a, b) => a.priority - b.priority);
  }

  async emit(e: DomainEvent) {
    for (const h of this.handlers) {
      try {
        await h.fn(e);
      } catch (err) {
        this.log.error(`Handler ${h.name} failed for ${e.type}: ${(err as Error).message}`, (err as Error).stack);
      }
    }
  }
}

@Global()
@Module({ providers: [EventsService], exports: [EventsService] })
export class EventsModule {}
