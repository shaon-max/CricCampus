'use client';
import { useState } from 'react';
import { Bars } from '@/components/charts';
import { PlayerAnalytics } from '@/components/PlayerAnalytics';
import { Badge, Card, PageHeader, RequireLogin, Spinner, Tabs, Table, Td } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { fmtDate, n } from '@/lib/format';
import { useApi } from '@/lib/hooks';

interface Dev {
  disclaimer: string; strengths: string[]; improve: string[];
  insights: { kind: 'MEASURED' | 'INFERRED'; metric: string; message: string }[];
  goals: { metric: string; current: number; target: number }[];
  milestones: { id: string; title: string; achievedAt: string }[];
  careerProgress: { season: string; matches: number; runs: number; wickets: number; strikeRate: number | null; economy: number | null }[];
  recentChanges: { recent: Record<string, number | null>; earlier: Record<string, number | null> };
}

export default function MyAnalytics() {
  const { me, ready } = useAuth();
  const [tab, setTab] = useState<'analytics' | 'development'>('analytics');
  const cid = me?.player?.cricketId;
  const dev = useApi<Dev>(cid && tab === 'development' ? `/players/${cid}/development` : null, [cid, tab]);
  if (ready && !me) return <RequireLogin>{null}</RequireLogin>;
  if (!cid) return <Spinner />;
  return (
    <div>
      <PageHeader kicker="Performance intelligence" title="My performance analytics" />
      <Tabs className="mb-4 w-fit" value={tab} onChange={setTab} tabs={[{ id: 'analytics', label: 'Analytics' }, { id: 'development', label: 'Development plan' }]} />
      {tab === 'analytics' ? <PlayerAnalytics cricketId={cid} /> : !dev.data ? <Spinner /> : (
        <div className="space-y-4">
          <p className="rounded-xl bg-surface-2 p-3 text-xs text-muted">{dev.data.disclaimer}</p>
          <div className="grid gap-4 md:grid-cols-2">
            <Card title="Areas of strength"><ul className="list-disc space-y-1 pl-5 text-sm">{dev.data.strengths.map((s) => <li key={s}>{s}</li>)}{!dev.data.strengths.length && <li className="text-muted">Need more matches</li>}</ul></Card>
            <Card title="Areas to improve"><ul className="list-disc space-y-1 pl-5 text-sm">{dev.data.improve.map((s) => <li key={s}>{s}</li>)}{!dev.data.improve.length && <li className="text-muted">Need more matches</li>}</ul></Card>
          </div>
          <Card title="Insights">
            <ul className="space-y-2">{dev.data.insights.map((i, k) => <li key={k} className="flex gap-2 text-sm"><Badge tone={i.kind === 'MEASURED' ? 'green' : 'amber'}>{i.kind}</Badge><span>{i.message}</span></li>)}</ul>
          </Card>
          <Card title="Suggested statistical goals">
            <div className="space-y-3">
              {dev.data.goals.map((g) => {
                const lowerBetter = g.metric.toLowerCase().includes('economy');
                const pct = lowerBetter ? Math.min(100, (g.target / Math.max(g.current, 0.01)) * 100) : Math.min(100, (g.current / Math.max(g.target, 1)) * 100);
                return (
                  <div key={g.metric}>
                    <div className="flex justify-between text-sm"><span>{g.metric}</span><span className="tabular font-semibold">{n(g.current)} → {n(g.target)}</span></div>
                    <div className="mt-1 h-2 overflow-hidden rounded-full bg-surface-2"><div className="h-full bg-brand" style={{ width: `${pct}%` }} /></div>
                  </div>
                );
              })}
            </div>
          </Card>
          <div className="grid gap-4 md:grid-cols-2">
            <Card title="Recent changes (last 5 vs earlier)" padded={false}>
              <Table head={['', 'Recent', 'Earlier']} dense>{['matches', 'runs', 'strikeRate', 'wickets', 'economy'].map((k) => <tr key={k}><Td left className="capitalize">{k.replace('strikeRate', 'strike rate')}</Td><Td>{n(dev.data!.recentChanges.recent[k])}</Td><Td>{n(dev.data!.recentChanges.earlier[k])}</Td></tr>)}</Table>
            </Card>
            <Card title="Career progress by season"><Bars data={dev.data.careerProgress} x="season" bars={[{ key: 'runs', name: 'Runs' }, { key: 'wickets', name: 'Wickets', color: '#0ea5e9' }]} height={200} /></Card>
          </div>
          <Card title="Personal milestones"><ul className="space-y-1 text-sm">{dev.data.milestones.map((m) => <li key={m.id}>🏅 {m.title} <span className="text-xs text-muted">{fmtDate(m.achievedAt)}</span></li>)}{!dev.data.milestones.length && <li className="text-muted">None yet</li>}</ul></Card>
        </div>
      )}
    </div>
  );
}
