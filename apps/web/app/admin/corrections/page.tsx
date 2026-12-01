'use client';
import Link from 'next/link';
import { useState } from 'react';
import { Badge, Button, Card, Empty, PageHeader, Spinner, Tabs } from '@/components/ui';
import { api } from '@/lib/api';
import { fmtDateTime } from '@/lib/format';
import { useApi } from '@/lib/hooks';
import { useToast } from '@/lib/toast';

const describe = (e: Record<string, unknown> | null) => {
  if (!e) return '—';
  const w = e.wicket as { type: string } | undefined;
  return `${e.ballType ?? e.type} · bat ${e.batRuns ?? 0}${e.extraRuns ? ` · extras ${e.extraRuns} ${e.extraKind ?? ''}` : ''}${w ? ` · ${w.type}` : ''}`;
};

export default function Corrections() {
  const toast = useToast();
  const [status, setStatus] = useState('PENDING');
  const { data, reload } = useApi<{ id: string; seq: number; reason: string; status: string; createdAt: string; oldPayload: Record<string, unknown> | null; newPayload: Record<string, unknown> | null; requestedBy: { username: string; fullName: string }; match: { id: string; publicSlug: string; teamANameSnapshot: string; teamBNameSnapshot: string; verificationStatus: string } }[]>(`/corrections?status=${status}`, [status]);
  return (
    <div>
      <PageHeader title="Score corrections" subtitle="Corrections to submitted or finalized matches need a second person’s approval. Approving replays the full match and recalculates statistics, ratings and standings." />
      <Tabs className="mb-4 w-fit" value={status} onChange={setStatus} tabs={['PENDING', 'APPLIED', 'REJECTED'].map((s) => ({ id: s, label: s }))} />
      {!data ? <Spinner /> : !data.length ? <Empty title="No corrections" /> : (
        <div className="space-y-3">{data.map((c) => (
          <Card key={c.id}>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="text-sm">
                <Link href={`/match/live/${c.match.publicSlug}`} className="font-bold hover:text-brand">{c.match.teamANameSnapshot} vs {c.match.teamBNameSnapshot}</Link> <Badge>{c.match.verificationStatus}</Badge>
                <p className="mt-1">Ball #{c.seq}: <span className="text-danger line-through">{describe(c.oldPayload)}</span> → <span className="font-semibold text-brand">{describe(c.newPayload)}</span></p>
                <p className="text-xs text-muted">“{c.reason}” — @{c.requestedBy.username}, {fmtDateTime(c.createdAt)}</p>
              </div>
              {c.status === 'PENDING' ? (
                <div className="flex gap-2">
                  <Button size="sm" onClick={async () => { try { await api(`/corrections/${c.id}/approve`, { method: 'POST' }); toast('Correction applied and stats recalculated'); reload(); } catch (e) { toast((e as Error).message, 'err'); } }}>Approve</Button>
                  <Button size="sm" variant="outline" onClick={async () => { await api(`/corrections/${c.id}/reject`, { method: 'POST' }); toast('Rejected'); reload(); }}>Reject</Button>
                </div>
              ) : <Badge tone={c.status === 'APPLIED' ? 'green' : 'red'}>{c.status}</Badge>}
            </div>
          </Card>
        ))}</div>
      )}
    </div>
  );
}
