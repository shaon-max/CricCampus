'use client';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { DIVISIONS, PlayerLeaderboard, RankDelta, RatingBreakdown, type PlayerEntry } from '@/components/cricket';
import { Card, Empty, ErrorBox, Field, Input, Modal, PageHeader, Select, Spinner, Table, Td, TeamLogo } from '@/components/ui';
import { qs } from '@/lib/api';
import { fmtDateTime, titleCase } from '@/lib/format';
import { useApi } from '@/lib/hooks';

const CATS = [
  ['NATIONAL_TOP_OVERALL', 'Overall'], ['NATIONAL_TOP_BATTERS', 'Batters'], ['NATIONAL_TOP_BOWLERS', 'Bowlers'], ['NATIONAL_TOP_ALL_ROUNDERS', 'All-rounders'],
  ['BEST_FIELDERS', 'Fielders'], ['MOST_CONSISTENT', 'Most consistent'], ['RISING_STARS', 'Rising stars'], ['EMERGING_PLAYERS', 'Emerging'],
  ['TOP_TEAMS', 'Teams'], ['TOP_UNIVERSITIES', 'Universities'], ['TOP_COLLEGES', 'Colleges'], ['TOP_SCHOOLS', 'Schools'], ['TOP_HALLS', 'Halls'], ['TOP_HOSTELS', 'Hostels'], ['TOP_DEPARTMENTS', 'Departments'],
  ['CUSTOM', 'Custom stats'],
] as const;
const CUSTOM_METRICS = [['runs', 'Top run scorers'], ['wickets', 'Top wicket takers'], ['strikeRate', 'Highest strike rate'], ['economy', 'Best economy'], ['battingAverage', 'Best batting average'], ['sixes', 'Most sixes'], ['fielding', 'Fielding dismissals']] as const;

interface Res {
  category?: { name: string; entityType: string; minMatches: number };
  explanation?: string;
  qualification?: { minMatches: number; minInnings: number; minOvers: number };
  totalQualified?: number;
  lastSnapshotAt?: string | null;
  entries: (PlayerEntry & { teamId?: string; id?: string; logoUrl?: string | null; played?: number; won?: number; lost?: number; points?: number; nrr?: number; winPct?: number; score?: number; topPlayersAvg?: number; qualifiedPlayers?: number; teamWinPct?: number | null; institution?: { name: string; slug: string } | null })[];
}

function Rankings() {
  const sp = useSearchParams();
  const [cat, setCat] = useState<string>(sp.get('cat') ?? 'NATIONAL_TOP_OVERALL');
  const [metric, setMetric] = useState('runs');
  const [f, setF] = useState({ division: '', institutionType: '', institutionId: '', season: '', tournamentId: '', from: '', to: '', minMatches: '' });
  const [explain, setExplain] = useState<PlayerEntry | null>(null);
  const { data: insts } = useApi<{ id: string; name: string }[]>('/institutions');
  const { data: tours } = useApi<{ id: string; name: string }[]>('/tournaments');
  const filters = { division: f.division, institutionType: f.institutionType, institutionId: f.institutionId, season: f.season, tournamentId: f.tournamentId, from: f.from, to: f.to, minMatches: f.minMatches };
  const path = cat === 'CUSTOM' ? `/leaderboards${qs({ metric, ...filters })}` : `/rankings/${cat}${qs(filters)}`;
  const { data, loading, error, reload } = useApi<Res>(path, [path]);
  const isPlayer = cat === 'CUSTOM' || cat.startsWith('NATIONAL') || ['BEST_FIELDERS', 'MOST_CONSISTENT', 'RISING_STARS', 'EMERGING_PLAYERS'].includes(cat);
  const valueLabel = cat === 'CUSTOM' ? CUSTOM_METRICS.find((m) => m[0] === metric)![1].replace(/^(Top|Highest|Best|Most) /, '') : cat === 'RISING_STARS' ? 'Δ rating (90d)' : cat === 'MOST_CONSISTENT' ? 'Consistency' : cat === 'BEST_FIELDERS' ? 'Dismissals' : 'Rating';
  const scope = f.division ? `${titleCase(f.division)} division` : f.institutionId ? insts?.find((i) => i.id === f.institutionId)?.name : 'Bangladesh';
  return (
    <div>
      <PageHeader kicker="National Campus Cricket Ranking" title={`${CATS.find((c) => c[0] === cat)?.[1]} — ${scope}`} subtitle="Calculated only from verified (finalized) matches, with minimum qualification and small-sample adjustment. Tap a rating to see exactly how it was calculated." actions={<Link href="/methodology" className="text-sm font-semibold text-brand">Methodology →</Link>} />
      <div className="scroll-thin mb-4 flex gap-1 overflow-x-auto pb-1">
        {CATS.map(([k, l]) => (
          <button key={k} onClick={() => setCat(k)} className={`whitespace-nowrap rounded-full px-3 py-1.5 text-sm font-semibold ${cat === k ? 'bg-brand-strong text-white' : 'bg-surface-2 text-muted hover:text-ink'}`}>{l}</button>
        ))}
      </div>
      <Card className="mb-4">
        <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
          {cat === 'CUSTOM' && <Field label="Statistic"><Select value={metric} onChange={(e) => setMetric(e.target.value)}>{CUSTOM_METRICS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>}
          <Field label="Division"><Select value={f.division} onChange={(e) => setF({ ...f, division: e.target.value })}><option value="">National</option>{DIVISIONS.map((d) => <option key={d} value={d}>{titleCase(d)}</option>)}</Select></Field>
          {isPlayer && <Field label="Institution type"><Select value={f.institutionType} onChange={(e) => setF({ ...f, institutionType: e.target.value })}><option value="">All</option><option value="UNIVERSITY">University</option><option value="COLLEGE">College</option><option value="SCHOOL">School</option></Select></Field>}
          <Field label="Institution"><Select value={f.institutionId} onChange={(e) => setF({ ...f, institutionId: e.target.value })}><option value="">All</option>{insts?.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}</Select></Field>
          <Field label="Tournament"><Select value={f.tournamentId} onChange={(e) => setF({ ...f, tournamentId: e.target.value })}><option value="">All</option>{tours?.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</Select></Field>
          <Field label="Season (year)"><Input value={f.season} onChange={(e) => setF({ ...f, season: e.target.value })} placeholder="2026" /></Field>
          <Field label="From"><Input type="date" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} /></Field>
          <Field label="To"><Input type="date" value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} /></Field>
          <Field label="Min matches"><Input type="number" min={1} value={f.minMatches} onChange={(e) => setF({ ...f, minMatches: e.target.value })} placeholder="default" /></Field>
        </div>
      </Card>
      {loading ? <Spinner /> : error ? <ErrorBox error={error} retry={reload} /> : !data?.entries.length ? (
        <Empty title="No qualified entries for these filters">Rankings need finalized matches and minimum participation. Try widening the filters.</Empty>
      ) : (
        <Card padded={false}>
          <div className="flex flex-wrap justify-between gap-2 border-b border-line px-4 py-2 text-xs text-muted">
            <span>{data.explanation ?? (data.qualification ? `Qualification: ≥${data.qualification.minMatches} matches${data.qualification.minInnings ? `, ≥${data.qualification.minInnings} innings` : ''}${data.qualification.minOvers ? `, ≥${data.qualification.minOvers} overs` : ''} · ${data.totalQualified} qualified` : '')}</span>
            {data.lastSnapshotAt && <span>Movement vs snapshot of {fmtDateTime(data.lastSnapshotAt)}</span>}
          </div>
          {isPlayer ? (
            <PlayerLeaderboard entries={data.entries} valueLabel={valueLabel} showDelta={cat !== 'CUSTOM'} explain={(e) => e.detail.breakdown ? setExplain(e) : undefined} />
          ) : cat === 'TOP_TEAMS' ? (
            <Table head={['#', 'Team', 'P', 'W', 'L', 'Pts', 'NRR', 'Win %']}>
              {data.entries.map((e) => (
                <tr key={e.teamId}><Td left><div className="flex items-center gap-1"><b>{e.rank}</b><RankDelta rank={e.rank} previous={e.previousRank} /></div></Td><Td left><Link href={`/teams/${e.teamId}`} className="flex items-center gap-2 font-semibold hover:text-brand"><TeamLogo src={e.logoUrl} name={e.name} size={28} />{e.name}<span className="text-xs font-normal text-muted">{e.institution?.name}</span></Link></Td><Td>{e.played}</Td><Td>{e.won}</Td><Td>{e.lost}</Td><Td className="font-bold">{e.points}</Td><Td>{e.nrr?.toFixed(3)}</Td><Td>{e.winPct}</Td></tr>
              ))}
            </Table>
          ) : (
            <Table head={['#', 'Name', 'Qualified players', 'Top-5 avg rating', 'Team win %', 'Score']}>
              {data.entries.map((e) => (
                <tr key={e.id}><Td left><div className="flex items-center gap-1"><b>{e.rank}</b><RankDelta rank={e.rank} previous={e.previousRank} /></div></Td><Td left className="font-semibold">{cat === 'TOP_UNIVERSITIES' || cat === 'TOP_COLLEGES' || cat === 'TOP_SCHOOLS' ? <Link className="hover:text-brand" href={`/institutions/${e.institution?.slug ?? ''}`}>{e.name}</Link> : <>{e.name} <span className="text-xs font-normal text-muted">{e.institution?.name}</span></>}</Td><Td>{e.qualifiedPlayers}</Td><Td>{e.topPlayersAvg}</Td><Td>{e.teamWinPct ?? '—'}</Td><Td className="text-base font-black">{e.score}</Td></tr>
              ))}
            </Table>
          )}
        </Card>
      )}
      <Modal open={!!explain} onClose={() => setExplain(null)} title={`Why ${explain?.name} is ranked #${explain?.rank}`}>
        {explain?.detail.breakdown ? <RatingBreakdown b={explain.detail.breakdown as Record<string, unknown>} /> : null}
      </Modal>
    </div>
  );
}
export default function Page() { return <Suspense><Rankings /></Suspense>; }
