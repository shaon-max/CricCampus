import { Logger } from '@nestjs/common';
import { ConnectedSocket, MessageBody, OnGatewayConnection, SubscribeMessage, WebSocketGateway, WebSocketServer } from '@nestjs/websockets';
import type { Server, Socket } from 'socket.io';
import { config } from '../../config';
import { PrismaService } from '../../prisma/prisma.service';
import { AccessService } from '../../common/access.service';
import { ACCESS_COOKIE, resolveUser } from '../auth/auth.guard';

function cookie(header: string | undefined, name: string) {
  if (!header) return null;
  const m = header.split(';').map((s) => s.trim()).find((s) => s.startsWith(`${name}=`));
  return m ? decodeURIComponent(m.slice(name.length + 1)) : null;
}

/**
 * Spectator real-time channel. Clients `join` a match by public slug; the server checks
 * visibility, joins the room and pushes a fresh snapshot (resync after reconnect).
 * Score writes NEVER go through the socket — only through authenticated REST.
 */
@WebSocketGateway({ namespace: '/live', cors: { origin: config.corsOrigins, credentials: true }, pingInterval: 20_000, pingTimeout: 20_000 })
export class LiveGateway implements OnGatewayConnection {
  @WebSocketServer() server!: Server;
  private readonly log = new Logger('Live');
  /** Set by MatchesModule to avoid a circular import with ScoringService. */
  snapshotProvider?: (matchId: string) => Promise<unknown>;

  constructor(private readonly prisma: PrismaService, private readonly access: AccessService) {}

  handleConnection(client: Socket) {
    client.emit('hello', { ok: true });
  }

  @SubscribeMessage('join')
  async join(@ConnectedSocket() client: Socket, @MessageBody() body: { slug?: string }) {
    const slug = String(body?.slug ?? '');
    const m = await this.prisma.match.findFirst({ where: { OR: [{ publicSlug: slug }, { id: slug }] } });
    if (!m) return { ok: false, error: 'NOT_FOUND' };
    const user = await resolveUser(this.prisma, cookie(client.handshake.headers.cookie, ACCESS_COOKIE));
    if (!(await this.access.canViewMatch(user ?? undefined, m))) return { ok: false, error: 'FORBIDDEN' };
    for (const r of client.rooms) if (r.startsWith('match:')) await client.leave(r);
    await client.join(`match:${m.id}`);
    const snapshot = this.snapshotProvider ? await this.snapshotProvider(m.id) : null;
    return { ok: true, matchId: m.id, version: m.eventVersion, snapshot };
  }

  @SubscribeMessage('leave')
  async leave(@ConnectedSocket() client: Socket) {
    for (const r of client.rooms) if (r.startsWith('match:')) await client.leave(r);
    return { ok: true };
  }

  emitUpdate(matchId: string, payload: unknown) {
    this.server?.to(`match:${matchId}`).emit('update', payload);
  }

  emitCommentary(matchId: string, payload: unknown) {
    this.server?.to(`match:${matchId}`).emit('commentary', payload);
  }

  async stats() {
    if (!this.server) return { connections: 0 };
    const sockets = await this.server.fetchSockets();
    return { connections: sockets.length };
  }
}
