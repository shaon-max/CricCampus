'use client';
import Link from 'next/link';
import { useState } from 'react';
import { Badge, Button, Card, Empty, PageHeader, Select, Spinner, Tabs, Textarea } from '@/components/ui';
import { api } from '@/lib/api';
import { fmtDateTime, titleCase } from '@/lib/format';
import { useApi } from '@/lib/hooks';
import { useToast } from '@/lib/toast';

interface D { id: string; type: string; status: string; description: string; resolution: string | null; createdAt: string; reporter: { username: string; fullName: string }; assignee: { username: string } | null; match: { id: string; publicSlug: string; teamANameSnapshot: string; teamBNameSnapshot: string; verificationStatus: string } | null; player: { cricketId: string; displayName: string } | null }

export default function AdminDisputes() {
  const [status, setStatus] = useState('OPEN');
  const { data, reload } = useApi<D[]>(`/disputes?status=${status}`, [status]);
  return (
    <div>
      <PageHeader title="Match dispute management" subtitle="Investigate reported wrong scores, fake matches, duplicate players and identity claims. Reopen a match from its setup page to exclude it from rankings while under review." />
      <Tabs className="mb-4 w-fit" value={status} onChange={setStatus} tabs={['OPEN', 'UNDER_REVIEW', 'RESOLVED', 'DISMISSED'].map((s) => ({ id: s, label: titleCase(s) }))} />
      {!data ? <Spinner /> : !data.length ? <Empty title="No disputes" /> : <div className="space-y-3">{data.map((d) => <DisputeCard key={d.id} d={d} onDone={reload} />)}</div>}
    </div>
  );
}

function DisputeCard({ d, onDone }: { d: D; onDone: () => void }) {
  const toast = useToast();
  const [st, setSt] = useState(d.status);
  const [res, setRes] = useState(d.resolution ?? '');
  return (
    <Card>
      <div className="flex flex-wrap items-center gap-2"><Badge tone="amber">{titleCase(d.type)}</Badge><span className="text-xs text-muted">by {d.reporter.fullName} (@{d.reporter.username}) · {fmtDateTime(d.createdAt)}</span></div>
      <p className="mt-2 text-sm">{d.description}</p>
      <div className="mt-1 flex flex-wrap gap-3 text-xs">
        {d.match && <><Link className="text-brand" href={`/match/live/${d.match.publicSlug}`}>{d.match.teamANameSnapshot} vs {d.match.teamBNameSnapshot}</Link><Link className="text-brand" href={`/matches/${d.match.id}/setup`}>Match setup / reopen ({d.match.verificationStatus})</Link></>}
        {d.player && <Link className="text-brand" href={`/players/${d.player.cricketId}`}>{d.player.displayName} ({d.player.cricketId})</Link>}
      </div>
      <div className="mt-3 grid gap-2 sm:grid-cols-[160px_1fr_auto]">
        <Select value={st} onChange={(e) => setSt(e.target.value)}>{['OPEN', 'UNDER_REVIEW', 'RESOLVED', 'DISMISSED'].map((s) => <option key={s} value={s}>{titleCase(s)}</option>)}</Select>
        <Textarea rows={1} value={res} onChange={(e) => setRes(e.target.value)} placeholder="Resolution / notes (sent to reporter when resolved)" />
        <Button onClick={async () => { try { await api(`/disputes/${d.id}`, { method: 'PATCH', body: { status: st, resolution: res || undefined } }); toast('Dispute updated'); onDone(); } catch (e) { toast((e as Error).message, 'err'); } }}>Update</Button>
      </div>
    </Card>
  );
}
