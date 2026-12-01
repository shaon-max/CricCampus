'use client';
import Link from 'next/link';
import { use, useRef, useState } from 'react';
import { Award, Lock } from 'lucide-react';
import { RatingBreakdown } from '@/components/cricket';
import { DigitalCard, type CardPlayer } from '@/components/DigitalCard';
import { ShareBar } from '@/components/share';
import { Badge, Button, Card, DemoBadge, Empty, ErrorBox, LinkButton, Modal, PageHeader, Spinner, StatCard, Table, Tabs, Td } from '@/components/ui';
import { PlayerAnalytics } from '@/components/PlayerAnalytics';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { fmtDate, n, titleCase } from '@/lib/format';
import { useApi } from '@/lib/hooks';
import { useToast } from '@/lib/toast';

export interface Profile extends CardPlayer {
  id: string; private?: boolean; isGuest: boolean; isPublic: boolean; bio?: string | null; memberSince?: string;
  viewer: { isOwner: boolean; isAdmin: boolean };
  career?: CardPlayer['career'] & { innings: number; notOuts: number; highestScore: number; highestNotOut: boolean; fours: number; sixes: number; fifties: number; hundreds: number; overs: string; runsConceded: number; maidens: number; bestFigures: string | null; bowlingAverage: number | null; bowlingStrikeRate: number | null; catches: number; runOuts: number; stumpings: number; boundaryPct: number | null; dotPct: number | null };
  ratings?: Record<string, { rating: number; confidence: number; qualified: boolean; breakdown: Record<string, unknown> }>;
  form?: { formIndex: number | null; trend: { label: string; slope: number | null } } | null;
  rankings?: { overall: { rank: number; of: number } | null; batting: { rank: number; of: number } | null; bowling: { rank: number; of: number } | null };
  recent?: { matchId: string; slug: string; date: string; team: string; opponent: string; won: boolean | null; batting: { runs: number; balls: number; out: boolean } | null; bowling: { overs: string; runs: number; wickets: number } | null; fielding: { catches: number; runOuts: number; stumpings: number } }[];
  achievements?: { id: string; code: string; title: string; achievedAt: string }[];
  awards?: { id: string; type: string; tournament: { name: string; slug: string } | null; matchId: string | null; createdAt: string }[];
}

type Tab = 'overview' | 'analytics' | 'matches' | 'achievements' | 'ranking';

export default function PlayerPage({ params }: { params: Promise<{ cricketId: string }> }) {
  const { cricketId } = use(params);
  const { data: p, error, loading, reload } = useApi<Profile>(`/players/${cricketId}`, [cricketId]);
  const [tab, setTab] = useState<Tab>('overview');
  const [explain, setExplain] = useState<string | null>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const { me } = useAuth();
  const toast = useToast();
  const history = useApi<{ rankings: { category: { key: string; name: string }; rank: number; at: string }[]; ratings: { category: string; rating: number; at: string }[] }>(tab === 'ranking' ? `/rankings/history/${cricketId}` : null, [tab]);
  if (loading) return <Spinner />;
  if (error) return <ErrorBox error={error} retry={reload} />;
  if (!p) return null;
  if (p.private) {
    return <Empty title={`${p.displayName} (${p.cricketId})`} icon={<Lock className="h-8 w-8" />}>This player keeps their profile private.</Empty>;
  }
  const c = p.career!;
  return (
    <div>
      <PageHeader
        kicker={<span className="flex items-center gap-2">Player profile {p.isDemo && <DemoBadge />} {p.isGuest && <Badge tone="blue">Guest profile</Badge>}</span>}
        title={p.displayName}
        subtitle={[titleCase(p.playingRole), p.institution?.name, p.memberSince && `on CricCampus since ${fmtDate(p.memberSince, { month: 'short', year: 'numeric' })}`].filter(Boolean).join(' · ')}
        actions={
          <>
            {p.viewer.isOwner && <LinkButton href="/me/profile" variant="secondary">Edit profile</LinkButton>}
            {p.isGuest && me && !p.viewer.isOwner && <Button variant="outline" onClick={async () => { const ev = prompt('This is a guest profile. If it is you, explain how the institution can verify it (e.g. your student ID):'); if (!ev) return; try { await api(`/players/${p.cricketId}/claim`, { method: 'POST', body: { method: 'STUDENT_ID', evidence: ev } }); toast('Claim submitted to the institution admin'); } catch (e) { toast((e as Error).message, 'err'); } }}>This is me — claim</Button>}
            <LinkButton href={`/compare?ids=${p.cricketId}`} variant="secondary">Compare</LinkButton>
          </>
        }
      />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,560px)_1fr]">
        <div>
          <DigitalCard ref={cardRef} p={p} qrSrc={`/api/players/${p.cricketId}/qr.svg`} />
          <div className="mt-3"><ShareBar path={`/players/${p.cricketId}`} text={`${p.displayName} on CricCampus — ${c.runs} runs, ${c.wickets} wickets`} cardRef={cardRef} fileName={`cricket-id-${p.cricketId}`} /></div>
        </div>
        <div className="grid content-start gap-3 sm:grid-cols-3">
          {(['OVERALL', 'BATTING', 'BOWLING', 'ALL_ROUNDER', 'FIELDING'] as const).map((k) => {
            const r = p.ratings?.[k];
            return (
              <button key={k} onClick={() => r && setExplain(k)} className="text-left" disabled={!r}>
                <StatCard label={`${titleCase(k)} rating`} value={r ? r.rating.toFixed(1) : '—'} sub={r ? (r.qualified ? `confidence ${Math.round(r.confidence * 100)}% · tap to explain` : 'provisional — not enough matches') : 'no data'} />
              </button>
            );
          })}
          <StatCard label="National rank" value={p.rankings?.overall ? `#${p.rankings.overall.rank}` : '—'} sub={p.rankings?.overall ? `of ${p.rankings.overall.of} qualified` : 'not qualified yet'} />
          <StatCard label="Recent form" value={p.form?.formIndex ?? '—'} sub={p.form ? `${titleCase(p.form.trend.label)} (100 = career average)` : ''} />
          <StatCard label="Batting rank" value={p.rankings?.batting ? `#${p.rankings.batting.rank}` : '—'} />
          <StatCard label="Bowling rank" value={p.rankings?.bowling ? `#${p.rankings.bowling.rank}` : '—'} />
        </div>
      </div>
      <Tabs className="mt-8 w-fit" value={tab} onChange={setTab} tabs={[{ id: 'overview', label: 'Career stats' }, { id: 'analytics', label: 'Analytics' }, { id: 'matches', label: 'Match history' }, { id: 'achievements', label: 'Achievements & awards' }, { id: 'ranking', label: 'Ranking history' }]} />
      <div className="mt-4">
        {tab === 'overview' && (
          <div className="grid gap-4 lg:grid-cols-3">
            <Card title="Batting" padded={false}><Table head={['Stat', 'Value']} dense>{[['Matches', c.matches], ['Innings', c.innings], ['Not outs', c.notOuts], ['Runs', c.runs], ['Highest', `${c.highestScore}${c.highestNotOut ? '*' : ''}`], ['Average', n(c.battingAverage)], ['Strike rate', n(c.strikeRate)], ['4s / 6s', `${c.fours} / ${c.sixes}`], ['50s / 100s', `${c.fifties} / ${c.hundreds}`], ['Boundary %', n(c.boundaryPct)], ['Dot %', n(c.dotPct)]].map(([k, v]) => <tr key={String(k)}><Td left>{k}</Td><Td className="font-bold">{v}</Td></tr>)}</Table></Card>
            <Card title="Bowling" padded={false}><Table head={['Stat', 'Value']} dense>{[['Overs', c.overs], ['Runs conceded', c.runsConceded], ['Wickets', c.wickets], ['Best', c.bestFigures ?? '—'], ['Average', n(c.bowlingAverage)], ['Economy', n(c.economy)], ['Strike rate', n(c.bowlingStrikeRate)], ['Maidens', c.maidens]].map(([k, v]) => <tr key={String(k)}><Td left>{k}</Td><Td className="font-bold">{v}</Td></tr>)}</Table></Card>
            <Card title="Fielding" padded={false}><Table head={['Stat', 'Value']} dense>{[['Catches', c.catches], ['Run-outs', c.runOuts], ['Stumpings', c.stumpings]].map(([k, v]) => <tr key={String(k)}><Td left>{k}</Td><Td className="font-bold">{v}</Td></tr>)}</Table>
              <p className="p-4 text-xs text-muted">Statistics include verified (finalized) matches only.</p>
            </Card>
          </div>
        )}
        {tab === 'analytics' && <PlayerAnalytics cricketId={p.cricketId} />}
        {tab === 'matches' && (
          <Card padded={false}>
            <Table head={['Date', 'Match', 'Batting', 'Bowling', 'Fielding', 'Result']}>
              {p.recent?.map((m) => (
                <tr key={m.matchId}><Td left className="text-xs text-muted">{fmtDate(m.date)}</Td><Td left><Link href={`/match/live/${m.slug}`} className="hover:text-brand">{m.team} vs {m.opponent}</Link></Td><Td>{m.batting ? `${m.batting.runs}${m.batting.out ? '' : '*'} (${m.batting.balls})` : '—'}</Td><Td>{m.bowling ? `${m.bowling.wickets}/${m.bowling.runs} (${m.bowling.overs})` : '—'}</Td><Td>{m.fielding.catches + m.fielding.runOuts + m.fielding.stumpings || '—'}</Td><Td>{m.won === null ? '—' : m.won ? <Badge tone="green">Won</Badge> : <Badge tone="red">Lost</Badge>}</Td></tr>
              ))}
            </Table>
            {!p.recent?.length && <p className="p-5 text-sm text-muted">No verified matches yet.</p>}
          </Card>
        )}
        {tab === 'achievements' && (
          <div className="grid gap-4 md:grid-cols-2">
            <Card title="Achievements">
              <ul className="space-y-2">{p.achievements?.map((a) => <li key={a.id} className="flex items-center gap-3 text-sm"><Award className="h-5 w-5 text-amber-500" /><span className="flex-1">{a.title}</span><span className="text-xs text-muted">{fmtDate(a.achievedAt)}</span></li>)}</ul>
              {!p.achievements?.length && <p className="text-sm text-muted">No achievements yet.</p>}
            </Card>
            <Card title="Awards">
              <ul className="space-y-2">{p.awards?.map((a) => <li key={a.id} className="flex items-center justify-between text-sm"><span>🏆 {titleCase(a.type)}</span>{a.tournament ? <Link className="text-xs text-brand" href={`/tournaments/${a.tournament.slug}`}>{a.tournament.name}</Link> : <span className="text-xs text-muted">{fmtDate(a.createdAt)}</span>}</li>)}</ul>
              {!p.awards?.length && <p className="text-sm text-muted">No awards yet.</p>}
            </Card>
          </div>
        )}
        {tab === 'ranking' && (
          <Card title="Published ranking snapshots">
            {history.loading ? <Spinner /> : history.data?.rankings.length ? (
              <Table head={['Date', 'Category', 'Rank']} dense>{history.data.rankings.slice().reverse().map((r, i) => <tr key={i}><Td left>{fmtDate(r.at)}</Td><Td left>{r.category.name}</Td><Td className="font-bold">#{r.rank}</Td></tr>)}</Table>
            ) : <p className="text-sm text-muted">Not yet ranked in a published snapshot (needs minimum qualification).</p>}
          </Card>
        )}
      </div>
      <Modal open={!!explain} onClose={() => setExplain(null)} title={`${titleCase(explain ?? '')} rating — how it was calculated`}>
        {explain && p.ratings?.[explain] && <RatingBreakdown b={p.ratings[explain].breakdown} />}
      </Modal>
    </div>
  );
}
