'use client';
import Link from 'next/link';
import { use, useState } from 'react';
import { BadgeCheck, Settings } from 'lucide-react';
import { Bars } from '@/components/charts';
import { MatchCard, PlayerLeaderboard, type MatchListItem, type PlayerEntry } from '@/components/cricket';
import { Badge, Button, Card, DemoBadge, ErrorBox, Input, LinkButton, PageHeader, Spinner, StatCard, Table, Td, TeamLogo } from '@/components/ui';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { fmtDate, titleCase } from '@/lib/format';
import { useApi } from '@/lib/hooks';
import { useToast } from '@/lib/toast';

interface Detail { id: string; slug: string; name: string; nameBn: string | null; shortName: string | null; type: string; ownership: string | null; logoUrl: string | null; website: string | null; description: string | null; verificationStatus: string; isDemo: boolean; district: { name: string; division: string } | null; departments: { id: string; name: string }[]; hostels: { id: string; name: string }[]; playerCount: number; teamCount: number; matchCount: number; viewer: { isAdmin: boolean; isMember: boolean } }
interface Dash { stats: { players: number; runs: number; wickets: number; matches: number }; departmentPerformance: { id: string; name: string; players: number; runs: number; wickets: number; matches: number }[]; hostelPerformance: { id: string; name: string; players: number; runs: number; wickets: number; matches: number }[]; teamRankings: { rank: number; teamId: string; name: string; logoUrl: string | null; played: number; won: number; lost: number; points: number; nrr: number }[]; topPlayers: PlayerEntry[]; recentMatches: MatchListItem[]; upcomingMatches: MatchListItem[]; tournaments: { id: string; slug: string; name: string; status: string; startsOn: string }[] }

export default function InstitutionPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = use(params);
  const { me } = useAuth();
  const toast = useToast();
  const { data: i, error, reload } = useApi<Detail>(`/institutions/${slug}`, [slug, me?.id]);
  const { data: d } = useApi<Dash>(i ? `/institutions/${i.id}/dashboard` : null, [i?.id]);
  const [code, setCode] = useState('');
  if (error) return <ErrorBox error={error} />;
  if (!i) return <Spinner />;
  return (
    <div>
      <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-center">
        <TeamLogo src={i.logoUrl} name={i.shortName ?? i.name} size={72} />
        <div className="flex-1">
          <PageHeader kicker={<span className="flex items-center gap-2">{titleCase(i.type)}{i.ownership && ` · ${titleCase(i.ownership)}`} {i.isDemo && <DemoBadge />}</span>} title={<span className="flex items-center gap-2">{i.name}{i.verificationStatus === 'VERIFIED' && <BadgeCheck className="h-6 w-6 text-sky-500" aria-label="Verified institution" />}</span>} subtitle={[i.nameBn, i.district && `${i.district.name}, ${titleCase(i.district.division)}`, i.description].filter(Boolean).join(' · ')} />
        </div>
        <div className="flex flex-wrap gap-2">
          {i.viewer.isAdmin && <LinkButton href={`/manage/institutions/${i.id}`}><Settings className="h-4 w-4" /> Manage</LinkButton>}
          {me && !i.viewer.isMember && <Button variant="secondary" onClick={async () => { try { await api(`/institutions/${i.id}/join-requests`, { method: 'POST', body: {} }); toast('Join request sent'); } catch (e) { toast((e as Error).message, 'err'); } }}>Request to join</Button>}
          {i.viewer.isMember && <Badge tone="green">You are a member</Badge>}
        </div>
      </div>
      {me && !i.viewer.isMember && (
        <Card className="mb-6"><div className="flex flex-wrap items-center gap-2 text-sm">Have an invitation code? <Input className="w-48 uppercase" value={code} onChange={(e) => setCode(e.target.value)} /><Button size="sm" disabled={!code} onClick={async () => { try { await api('/institutions/join', { method: 'POST', body: { inviteCode: code } }); toast('Joined!'); reload(); } catch (e) { toast((e as Error).message, 'err'); } }}>Join</Button></div></Card>
      )}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <StatCard label="Players" value={i.playerCount} /><StatCard label="Teams" value={i.teamCount} /><StatCard label="Matches hosted" value={i.matchCount} /><StatCard label="Verified runs / wickets" value={d ? `${d.stats.runs} / ${d.stats.wickets}` : '—'} />
      </div>
      {!d ? <Spinner /> : (
        <>
          <div className="mt-6 grid gap-4 lg:grid-cols-2">
            <Card title="Department-wise performance">{d.departmentPerformance.length ? <Bars data={d.departmentPerformance} x="name" bars={[{ key: 'runs', name: 'Runs' }, { key: 'wickets', name: 'Wickets', color: '#0ea5e9' }]} /> : <p className="text-sm text-muted">No data yet</p>}</Card>
            <Card title="Hall / hostel-wise performance">{d.hostelPerformance.length ? <Bars data={d.hostelPerformance} x="name" bars={[{ key: 'runs', name: 'Runs' }, { key: 'wickets', name: 'Wickets', color: '#0ea5e9' }]} /> : <p className="text-sm text-muted">No data yet</p>}</Card>
          </div>
          <div className="mt-4 grid gap-4 lg:grid-cols-2">
            <Card title="Team rankings" padded={false}>
              <Table head={['#', 'Team', 'P', 'W', 'Pts', 'NRR']} dense>{d.teamRankings.map((t) => <tr key={t.teamId}><Td left>{t.rank}</Td><Td left><Link href={`/teams/${t.teamId}`} className="flex items-center gap-2 hover:text-brand"><TeamLogo src={t.logoUrl} name={t.name} size={22} />{t.name}</Link></Td><Td>{t.played}</Td><Td>{t.won}</Td><Td className="font-bold">{t.points}</Td><Td>{t.nrr.toFixed(2)}</Td></tr>)}</Table>
            </Card>
            <Card title="Top players" padded={false}>{d.topPlayers.length ? <PlayerLeaderboard entries={d.topPlayers} valueLabel="Rating" /> : <p className="p-5 text-sm text-muted">No qualified players yet</p>}</Card>
          </div>
          <div className="mt-4 grid gap-4 md:grid-cols-3">
            <Card title="Departments"><ul className="space-y-1 text-sm">{i.departments.map((x) => <li key={x.id}>{x.name}</li>)}{!i.departments.length && <li className="text-muted">—</li>}</ul></Card>
            <Card title="Halls & hostels"><ul className="space-y-1 text-sm">{i.hostels.map((x) => <li key={x.id}>{x.name}</li>)}{!i.hostels.length && <li className="text-muted">—</li>}</ul></Card>
            <Card title="Tournaments"><ul className="space-y-1 text-sm">{d.tournaments.map((t) => <li key={t.id} className="flex justify-between gap-2"><Link className="hover:text-brand" href={`/tournaments/${t.slug}`}>{t.name}</Link><Badge>{titleCase(t.status)}</Badge></li>)}{!d.tournaments.length && <li className="text-muted">None yet</li>}</ul></Card>
          </div>
          {d.upcomingMatches.length > 0 && <><h2 className="mb-3 mt-8 text-lg font-extrabold">Upcoming</h2><div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{d.upcomingMatches.map((m) => <MatchCard key={m.id} m={m} />)}</div></>}
          <h2 className="mb-3 mt-8 text-lg font-extrabold">Recent matches</h2>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{d.recentMatches.map((m) => <MatchCard key={m.id} m={m} />)}</div>
          <p className="mt-6 text-xs text-muted">Statistics from finalized matches only · updated {fmtDate(new Date())}</p>
        </>
      )}
    </div>
  );
}
