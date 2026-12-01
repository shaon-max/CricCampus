'use client';
import Link from 'next/link';
import { Button, Card, cx, Empty, PageHeader, RequireLogin, Spinner } from '@/components/ui';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { timeAgo } from '@/lib/format';
import { useApi } from '@/lib/hooks';

export default function Notifications() {
  const { me, ready, refresh } = useAuth();
  const { data, reload } = useApi<{ id: string; title: string; body: string; link: string | null; readAt: string | null; createdAt: string }[]>(me ? '/users/me/notifications' : null, [me?.id]);
  if (ready && !me) return <RequireLogin>{null}</RequireLogin>;
  if (!data) return <Spinner />;
  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader title="Notifications" actions={<Button variant="secondary" onClick={async () => { await api('/users/me/notifications/read', { method: 'POST', body: {} }); reload(); refresh(); }}>Mark all read</Button>} />
      {data.length ? (
        <Card padded={false}>
          <ul className="divide-y divide-line">
            {data.map((n) => (
              <li key={n.id} className={cx('px-5 py-3', !n.readAt && 'bg-brand-soft/40')}>
                <div className="flex justify-between gap-3"><b className="text-sm">{n.title}</b><span className="shrink-0 text-xs text-muted">{timeAgo(n.createdAt)}</span></div>
                <p className="text-sm text-muted">{n.body}</p>
                {n.link && <Link href={n.link} onClick={() => api('/users/me/notifications/read', { method: 'POST', body: { ids: [n.id] } })} className="text-xs font-semibold text-brand">Open →</Link>}
              </li>
            ))}
          </ul>
        </Card>
      ) : <Empty title="You're all caught up" />}
    </div>
  );
}
