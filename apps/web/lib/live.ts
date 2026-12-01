'use client';
import { useEffect, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import { api } from './api';

const WS_URL = process.env.NEXT_PUBLIC_WS_URL || (typeof window !== 'undefined' ? `${window.location.protocol}//${window.location.hostname}:4000` : 'http://localhost:4000');

export type ConnState = 'connecting' | 'live' | 'reconnecting' | 'offline-polling';

/**
 * Subscribes to a match room. Socket.IO handles automatic reconnection with backoff;
 * on (re)join the server pushes a fresh snapshot (resync). While disconnected we fall
 * back to cheap ETag-style polling (?v=version → {unchanged:true}).
 */
export function useLiveMatch<T>(slug: string, onUpdate: (u: { version: number; status: string; snapshot: T; lastBall?: { label: string | null; index: number; commentary: { en: string; bn: string } | null } | null }) => void, onCommentary?: (c: unknown) => void) {
  const [state, setState] = useState<ConnState>('connecting');
  const version = useRef<number>(-1);
  const cb = useRef(onUpdate);
  const cc = useRef(onCommentary);
  cb.current = onUpdate;
  cc.current = onCommentary;

  useEffect(() => {
    let socket: Socket | null = null;
    let poll: ReturnType<typeof setInterval> | null = null;
    const startPolling = () => {
      if (poll) return;
      setState('offline-polling');
      poll = setInterval(async () => {
        try {
          const r = await api<{ unchanged?: boolean; version: number; status: string; snapshot: T }>(`/public/matches/${slug}/snapshot?v=${version.current}`);
          if (!r.unchanged) {
            version.current = r.version;
            cb.current(r);
          }
        } catch {
          /* still offline */
        }
      }, 10_000);
    };
    const stopPolling = () => {
      if (poll) clearInterval(poll);
      poll = null;
    };
    socket = io(`${WS_URL}/live`, { withCredentials: true, transports: ['websocket', 'polling'], reconnectionDelay: 1000, reconnectionDelayMax: 10_000 });
    const join = () =>
      socket!.emit('join', { slug }, (ack: { ok: boolean; version: number; snapshot: { version: number; status: string; snapshot: T } | null }) => {
        if (ack?.ok) {
          setState('live');
          stopPolling();
          if (ack.snapshot && ack.snapshot.version !== version.current) {
            version.current = ack.snapshot.version;
            cb.current(ack.snapshot);
          }
        }
      });
    socket.on('connect', join);
    socket.on('disconnect', () => {
      setState('reconnecting');
      setTimeout(() => socket && !socket.connected && startPolling(), 4000);
    });
    socket.on('connect_error', () => {
      setState('reconnecting');
      setTimeout(() => socket && !socket.connected && startPolling(), 4000);
    });
    socket.on('update', (u: { version: number; status: string; snapshot: T }) => {
      if (u.version <= version.current) return;
      version.current = u.version;
      cb.current(u);
    });
    socket.on('commentary', (c: unknown) => cc.current?.(c));
    return () => {
      stopPolling();
      socket?.emit('leave');
      socket?.disconnect();
    };
  }, [slug]);
  return { state, setVersion: (v: number) => (version.current = v) };
}
