'use client';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useMemo, useState } from 'react';
import { X } from 'lucide-react';
import { LineSeries, PALETTE, RadarCompare } from '@/components/charts';
import { PlayerPicker } from '@/components/cricket';
import { Avatar, Badge, Button, Card, Empty, ErrorBox, PageHeader, Spinner, Table, Td } from '@/components/ui';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { n, titleCase } from '@/lib/format';
import { useApi } from '@/lib/hooks';
import { useToast } from '@/lib/toast';

interface CP {
  cricketId: string; displayName: string; photoUrl: string | null; playingRole: string | null;
  sample: { matches: number; innings: number; overs: string; lowSample: boolean };
  totals: { runs: number; wickets: number; catches: number; runOuts: number; stumpings: number };
  rates: Record<string, number | null>;
  ratings: { batting: number; bowling: number; fielding: number; allRounder: number; overall: number } | null;
  form: number | null; consistency: number | null; trend: { label: string } | null;
  series: { date: string; runs: number | null; wickets: number | null; impact: number | null }[];
}

function Compare() {
  const sp = useSearchParams();
  const router = useRouter();
  const { me } = useAuth();
  const toast = useToast();
  const [ids, setIds] = useState<string[]>((sp.get('ids') ?? '').split(',').filter(Boolean));
  const { data, error, loading } = useApi<{ players: CP[]; note: string }>(ids.length >= 2 ? `/compare?ids=${ids.join(',')}` : null, [ids.join(',')]);
  const setAndPush = (next: string[]) => {
    setIds(next);
    router.replace(`/compare?ids=${next.join(',')}`);
  };
  const radar = useMemo(() => {
    if (!data) return [];
    const dims: [string, (p: CP) => number][] = [['Batting', (p) => p.ratings?.batting ?? 0], ['Bowling', (p) => p.ratings?.bowling ?? 0], ['Fielding', (p) => p.ratings?.fielding ?? 0], ['Consistency', (p) => p.consistency ?? 0], ['Form', (p) => Math.min(100, (p.form ?? 0) / 2)], ['Overall', (p) => p.ratings?.overall ?? 0]];
    return dims.map(([metric, f]) => ({ metric, ...Object.fromEntries(data.players.map((p) => [p.cricketId, Math.round(f(p))])) }));
  }, [data]);
  const series = useMemo(() => {
    if (!data) return [];
    const len = Math.max(...data.players.map((p) => p.series.length));
    return Array.from({ length: len }, (_, i) => ({ match: `${i + 1}`, ...Object.fromEntries(data.players.map((p) => [p.cricketId, p.series[i]?.impact ?? null])) }));
  }, [data]);
  const rows: [string, (p: CP) => string | number][] = [
    ['Matches / innings', (p) => `${p.sample.matches} / ${p.sample.innings}`], ['Total runs', (p) => p.totals.runs], ['Runs per innings', (p) => n(p.rates.runsPerInnings)], ['Batting average', (p) => n(p.rates.battingAverage)], ['Strike rate', (p) => n(p.rates.strikeRate)],
    ['Boundary %', (p) => n(p.rates.boundaryPct)], ['Total wickets', (p) => p.totals.wickets], ['Wickets per match', (p) => n(p.rates.wicketsPerMatch)], ['Economy', (p) => n(p.rates.economy)], ['Bowling average', (p) => n(p.rates.bowlingAverage)],
    ['Fielding dismissals / match', (p) => n(p.rates.dismissalsPerMatch)], ['Overall rating', (p) => p.ratings?.overall ?? '—'], ['Recent form', (p) => p.form ?? '—'], ['Consistency', (p) => p.consistency ?? '—'], ['Trend', (p) => titleCase(p.trend?.label)],
  ];
  return (
    <div>
      <PageHeader kicker="Player comparison" title="Compare players" subtitle="Compare 2–4 players fairly: rates are per innings, per match or per over, and low-sample players are flagged." actions={me && ids.length >= 2 && <Button variant="secondary" onClick={async () => { await api('/me/comparisons', { method: 'POST', body: { playerIds: ids } }); toast('Comparison saved'); }}>Save comparison</Button>} />
      <Card className="mb-4">
        <div className="flex flex-wrap items-center gap-2">
          {ids.map((id, i) => <Badge key={id} className="!normal-case" tone="green"><span style={{ color: PALETTE[i] }}>●</span> {data?.players.find((p) => p.cricketId === id)?.displayName ?? id} <button onClick={() => setAndPush(ids.filter((x) => x !== id))} aria-label="Remove"><X className="h-3 w-3" /></button></Badge>)}
          {ids.length < 4 && <div className="min-w-64 flex-1"><PlayerPicker onPick={(p) => !ids.includes(p.cricketId) && setAndPush([...ids, p.cricketId])} placeholder="Add a player…" /></div>}
        </div>
      </Card>
      {ids.length < 2 ? <Empty title="Pick at least two players">Search by name or Cricket ID above.</Empty> : loading ? <Spinner /> : error ? <ErrorBox error={error} /> : data && (
        <>
          <div className="grid gap-4 lg:grid-cols-2">
            <Card title="Skill profile (0–100)"><RadarCompare data={radar} series={data.players.map((p) => ({ key: p.cricketId, name: p.displayName }))} /></Card>
            <Card title="Match impact — last 15 matches"><LineSeries data={series} x="match" lines={data.players.map((p, i) => ({ key: p.cricketId, name: p.displayName, color: PALETTE[i] }))} height={300} /></Card>
          </div>
          <Card className="mt-4" padded={false}>
            <Table head={['', ...data.players.map((p) => p.displayName)]}>
              <tr><Td left>{''}</Td>{data.players.map((p) => <Td key={p.cricketId}><Link href={`/players/${p.cricketId}`} className="inline-flex items-center gap-2"><Avatar src={p.photoUrl} name={p.displayName} size={28} />{p.sample.lowSample && <Badge tone="amber">low sample</Badge>}</Link></Td>)}</tr>
              {rows.map(([k, f]) => <tr key={k}><Td left className="font-semibold">{k}</Td>{data.players.map((p) => <Td key={p.cricketId}>{f(p)}</Td>)}</tr>)}
            </Table>
            <p className="p-4 text-xs text-muted">{data.note}</p>
          </Card>
        </>
      )}
    </div>
  );
}
export default function Page() { return <Suspense><Compare /></Suspense>; }
