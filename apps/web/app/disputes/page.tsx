'use client';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { Badge, Button, Card, Field, Input, PageHeader, RequireLogin, Select, Spinner, Textarea } from '@/components/ui';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { fmtDateTime, titleCase } from '@/lib/format';
import { useApi } from '@/lib/hooks';
import { useToast } from '@/lib/toast';

function Disputes() {
  const sp = useSearchParams();
  const { me, ready } = useAuth();
  const toast = useToast();
  const [f, setF] = useState({ type: 'WRONG_SCORE', matchId: sp.get('match') ?? '', cricketId: sp.get('player') ?? '', description: '' });
  const { data, reload } = useApi<{ id: string; type: string; status: string; description: string; resolution: string | null; createdAt: string; match: { publicSlug: string; teamANameSnapshot: string; teamBNameSnapshot: string } | null; player: { cricketId: string; displayName: string } | null }[]>(me ? '/disputes' : null, [me?.id]);
  if (ready && !me) return <RequireLogin>{null}</RequireLogin>;
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader kicker="Integrity" title="Reports & disputes" subtitle="Report a wrong score, a fake match, a duplicate or impersonated player, or an ineligible player. Admins investigate every report." />
      <Card title="File a report">
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Type"><Select value={f.type} onChange={(e) => setF({ ...f, type: e.target.value })}>{['WRONG_SCORE', 'FAKE_MATCH', 'DUPLICATE_PLAYER', 'IDENTITY_CLAIM', 'INELIGIBLE_PLAYER', 'OTHER'].map((t) => <option key={t} value={t}>{titleCase(t)}</option>)}</Select></Field>
          <Field label="Match link / slug (optional)"><Input value={f.matchId} onChange={(e) => setF({ ...f, matchId: e.target.value.split('/').pop() ?? '' })} /></Field>
          <Field label="Cricket ID (optional)"><Input value={f.cricketId} onChange={(e) => setF({ ...f, cricketId: e.target.value })} /></Field>
          <Field label="Description" className="sm:col-span-3"><Textarea value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} placeholder="What happened? Include over/ball numbers if relevant." /></Field>
        </div>
        <Button className="mt-3" disabled={f.description.length < 10} onClick={async () => { try { await api('/disputes', { method: 'POST', body: { type: f.type, matchId: f.matchId || undefined, cricketId: f.cricketId || undefined, description: f.description } }); toast('Report filed'); setF({ ...f, description: '' }); reload(); } catch (e) { toast((e as Error).message, 'err'); } }}>Submit report</Button>
      </Card>
      <h2 className="mb-3 mt-6 font-bold">Reports visible to you</h2>
      {!data ? <Spinner /> : (
        <div className="space-y-3">
          {data.map((d) => (
            <Card key={d.id}>
              <div className="flex flex-wrap items-center gap-2"><Badge tone={d.status === 'RESOLVED' ? 'green' : d.status === 'DISMISSED' ? 'neutral' : 'amber'}>{d.status}</Badge><b className="text-sm">{titleCase(d.type)}</b><span className="text-xs text-muted">{fmtDateTime(d.createdAt)}</span></div>
              <p className="mt-2 text-sm">{d.description}</p>
              {d.match && <Link className="text-xs text-brand" href={`/match/live/${d.match.publicSlug}`}>{d.match.teamANameSnapshot} vs {d.match.teamBNameSnapshot}</Link>}
              {d.player && <Link className="ml-3 text-xs text-brand" href={`/players/${d.player.cricketId}`}>{d.player.displayName}</Link>}
              {d.resolution && <p className="mt-2 rounded-xl bg-surface-2 p-2 text-xs"><b>Resolution:</b> {d.resolution}</p>}
            </Card>
          ))}
          {!data.length && <p className="text-sm text-muted">No reports.</p>}
        </div>
      )}
    </div>
  );
}
export default function Page() { return <Suspense><Disputes /></Suspense>; }
