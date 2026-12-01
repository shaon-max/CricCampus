'use client';
import { useState } from 'react';
import { Bars, LineSeries } from './charts';
import { Card, Empty, ErrorBox, Select, Spinner, StatCard, Table, Td } from './ui';
import { fmtDate, n, titleCase } from '@/lib/format';
import { useApi } from '@/lib/hooks';

interface Analytics {
  career: { matches: number; boundaryPct: number | null; dotPct: number | null; bowlingDotPct: number | null; boundaryConcededPct: number | null; strikeRate: number | null; economy: number | null };
  series: { date: string; opponent: string; runs: number | null; balls: number | null; strikeRate: number | null; wickets: number | null; economy: number | null; impact: { batting: number; bowling: number; fielding: number; total: number } | null }[];
  seasons: { season: string; matches: number; runs: number; wickets: number; strikeRate: number | null; economy: number | null; battingAverage: number | null }[];
  intelligence: null | { consistencyScore: number | null; matchImpactScore: number; recentFormIndex: number | null; performanceTrend: { label: string; slope: number | null }; battingContribution: number; bowlingContribution: number; fieldingContribution: number; allRoundPerformanceIndex: number };
  bowlingByOver: { over: number; balls: number; runs: number; wickets: number; economy: number | null }[];
  ratingProgression: { category: string; rating: number; at: string }[];
  seasonsAvailable: string[];
}

export function PlayerAnalytics({ cricketId }: { cricketId: string }) {
  const [season, setSeason] = useState('');
  const { data: a, error, loading, reload } = useApi<Analytics>(`/players/${cricketId}/analytics${season ? `?season=${season}` : ''}`, [season]);
  if (loading && !a) return <Spinner />;
  if (error) return <ErrorBox error={error} retry={reload} />;
  if (!a) return null;
  if (!a.career.matches) return <Empty title="No verified matches yet">Analytics are built from finalized match records only.</Empty>;
  const series = a.series.map((s, i) => ({ ...s, label: `${i + 1}`, match: `${fmtDate(s.date, { day: '2-digit', month: 'short' })} v ${s.opponent}`, impact: s.impact?.total ?? null }));
  const prog = a.ratingProgression.filter((r) => r.category === 'OVERALL').map((r) => ({ date: fmtDate(r.at, { day: '2-digit', month: 'short' }), rating: r.rating }));
  const intel = a.intelligence;
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs text-muted"><b>Measured</b> values come straight from verified scorecards. Index scores are statistical summaries, not judgements of technique.</p>
        <Select value={season} onChange={(e) => setSeason(e.target.value)} className="w-40"><option value="">All seasons</option>{a.seasonsAvailable.map((s) => <option key={s} value={s}>{s}</option>)}</Select>
      </div>
      {intel && (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <StatCard label="Consistency score" value={intel.consistencyScore ?? '—'} sub="0–100, needs ≥3 matches" />
          <StatCard label="Match impact score" value={intel.matchImpactScore} sub="avg impact points / match" />
          <StatCard label="Recent form index" value={intel.recentFormIndex ?? '—'} sub="last 5 vs career (100 = par)" />
          <StatCard label="Performance trend" value={titleCase(intel.performanceTrend.label)} sub={intel.performanceTrend.slope !== null ? `slope ${intel.performanceTrend.slope}/match` : ''} />
          <StatCard label="Batting contribution" value={`${intel.battingContribution}%`} sub="share of total impact" />
          <StatCard label="Bowling contribution" value={`${intel.bowlingContribution}%`} />
          <StatCard label="Fielding contribution" value={`${intel.fieldingContribution}%`} />
          <StatCard label="All-round index" value={intel.allRoundPerformanceIndex} sub="geometric mean bat × bowl" />
        </div>
      )}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <StatCard label="Boundary %" value={n(a.career.boundaryPct)} />
        <StatCard label="Dot ball % (batting)" value={n(a.career.dotPct)} />
        <StatCard label="Dot ball % (bowling)" value={n(a.career.bowlingDotPct)} />
        <StatCard label="Boundary conceded %" value={n(a.career.boundaryConcededPct)} />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Runs across matches"><Bars data={series} x="label" bars={[{ key: 'runs', name: 'Runs' }]} /></Card>
        <Card title="Wickets across matches"><Bars data={series} x="label" bars={[{ key: 'wickets', name: 'Wickets', color: '#0ea5e9' }]} /></Card>
        <Card title="Batting strike rate trend"><LineSeries data={series} x="label" lines={[{ key: 'strikeRate', name: 'Strike rate' }]} /></Card>
        <Card title="Bowling economy trend"><LineSeries data={series} x="label" lines={[{ key: 'economy', name: 'Economy', color: '#f59e0b' }]} /></Card>
        <Card title="Match impact (recent form)"><LineSeries data={series} x="label" lines={[{ key: 'impact', name: 'Impact', color: '#a855f7' }]} /></Card>
        <Card title="Overall rating progression">{prog.length ? <LineSeries data={prog} x="date" lines={[{ key: 'rating', name: 'Rating', color: '#22c55e' }]} /> : <p className="text-sm text-muted">No rating history yet</p>}</Card>
        <Card title="Over-by-over bowling (runs & wickets by over number)">{a.bowlingByOver.length ? <Bars data={a.bowlingByOver} x="over" bars={[{ key: 'runs', name: 'Runs conceded', color: '#ef4444' }, { key: 'wickets', name: 'Wickets', color: '#22c55e' }]} /> : <p className="text-sm text-muted">Has not bowled</p>}</Card>
        <Card title="Season-wise statistics" padded={false}>
          <Table head={['Season', 'M', 'Runs', 'Avg', 'SR', 'Wkts', 'Econ']} dense>
            {a.seasons.map((s) => <tr key={s.season}><Td left className="font-semibold">{s.season}</Td><Td>{s.matches}</Td><Td>{s.runs}</Td><Td>{n(s.battingAverage)}</Td><Td>{n(s.strikeRate)}</Td><Td>{s.wickets}</Td><Td>{n(s.economy)}</Td></tr>)}
          </Table>
        </Card>
      </div>
    </div>
  );
}
