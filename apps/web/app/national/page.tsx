'use client';
import Link from 'next/link';
import { MatchCard, type MatchListItem, type PlayerEntry } from '@/components/cricket';
import { Bars } from '@/components/charts';
import { Avatar, Card, PageHeader, Spinner } from '@/components/ui';
import { titleCase } from '@/lib/format';
import { useApi } from '@/lib/hooks';

interface National {
  divisions: { division: string; institutions: number; players: number; verifiedMatches: number }[];
  topBatters: PlayerEntry[]; topBowlers: PlayerEntry[]; topAllRounders: PlayerEntry[];
  topUniversities: { rank: number; id: string; name: string; score: number }[]; topColleges: { rank: number; id: string; name: string; score: number }[];
  topTeams: { rank: number; teamId: string; name: string; points: number; nrr: number; played: number }[];
  recentVerified: MatchListItem[];
}

function Mini({ title, rows, cat }: { title: string; rows: PlayerEntry[]; cat: string }) {
  return (
    <Card title={title} action={<Link href={`/rankings?cat=${cat}`} className="text-xs text-brand">Top 100 →</Link>}>
      <ol className="space-y-2">
        {rows.map((p) => (
          <li key={p.playerId} className="flex items-center gap-3 text-sm">
            <span className="w-4 font-black text-brand">{p.rank}</span>
            <Avatar src={p.photoUrl} name={p.name} size={28} />
            <Link href={`/players/${p.cricketId}`} className="flex-1 truncate font-semibold hover:text-brand">{p.name}</Link>
            <b className="tabular">{p.display}</b>
          </li>
        ))}
        {!rows.length && <li className="text-sm text-muted">No qualified players yet</li>}
      </ol>
    </Card>
  );
}

export default function NationalDashboard() {
  const { data } = useApi<National>('/dashboard/national');
  if (!data) return <Spinner />;
  return (
    <div>
      <PageHeader kicker="Bangladesh" title="National Cricket Dashboard" subtitle="A live picture of campus cricket across all eight divisions — from verified match records only." />
      <Card title="Activity by division" className="mb-6">
        <Bars data={data.divisions.map((d) => ({ ...d, division: titleCase(d.division) }))} x="division" bars={[{ key: 'players', name: 'Players' }, { key: 'verifiedMatches', name: 'Verified matches' }, { key: 'institutions', name: 'Institutions' }]} height={260} />
      </Card>
      <div className="grid gap-4 md:grid-cols-3">
        <Mini title="Top batters" rows={data.topBatters} cat="NATIONAL_TOP_BATTERS" />
        <Mini title="Top bowlers" rows={data.topBowlers} cat="NATIONAL_TOP_BOWLERS" />
        <Mini title="Top all-rounders" rows={data.topAllRounders} cat="NATIONAL_TOP_ALL_ROUNDERS" />
      </div>
      <div className="mt-4 grid gap-4 md:grid-cols-3">
        <Card title="Top universities"><ol className="space-y-2 text-sm">{data.topUniversities.map((u) => <li key={u.id} className="flex justify-between"><span><b className="mr-2 text-brand">{u.rank}</b>{u.name}</span><b>{u.score}</b></li>)}</ol></Card>
        <Card title="Top colleges"><ol className="space-y-2 text-sm">{data.topColleges.map((u) => <li key={u.id} className="flex justify-between"><span><b className="mr-2 text-brand">{u.rank}</b>{u.name}</span><b>{u.score}</b></li>)}{!data.topColleges.length && <li className="text-muted">No qualified colleges yet</li>}</ol></Card>
        <Card title="Top teams"><ol className="space-y-2 text-sm">{data.topTeams.map((t) => <li key={t.teamId} className="flex justify-between"><Link href={`/teams/${t.teamId}`} className="hover:text-brand"><b className="mr-2 text-brand">{t.rank}</b>{t.name}</Link><span className="text-muted">{t.points} pts</span></li>)}</ol></Card>
      </div>
      <h2 className="mb-3 mt-8 text-lg font-extrabold">Recently verified results</h2>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{data.recentVerified.map((m) => <MatchCard key={m.id} m={m} />)}</div>
    </div>
  );
}
