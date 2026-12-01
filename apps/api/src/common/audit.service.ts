import { Global, Injectable, Module } from '@nestjs/common';
import { PrismaService, type Tx } from '../prisma/prisma.service';

@Injectable()
export class AuditService {
  constructor(private readonly prisma: PrismaService) {}

  log(
    entry: { actorId?: string | null; action: string; entityType: string; entityId: string; before?: unknown; after?: unknown; ip?: string | null },
    tx?: Tx,
  ) {
    const db = tx ?? this.prisma;
    return db.auditLog.create({
      data: {
        actorId: entry.actorId ?? null,
        action: entry.action,
        entityType: entry.entityType,
        entityId: entry.entityId,
        before: (entry.before ?? undefined) as never,
        after: (entry.after ?? undefined) as never,
        ip: entry.ip ?? null,
      },
    });
  }
}

@Injectable()
export class NotificationService {
  constructor(private readonly prisma: PrismaService) {}

  async notify(userIds: (string | null | undefined)[], n: { type: string; title: string; body: string; link?: string }) {
    const ids = [...new Set(userIds.filter((x): x is string => !!x))];
    if (!ids.length) return;
    await this.prisma.notification.createMany({ data: ids.map((userId) => ({ userId, ...n })) });
  }
}

@Global()
@Module({ providers: [AuditService, NotificationService], exports: [AuditService, NotificationService] })
export class AuditModule {}
