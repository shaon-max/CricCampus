'use client';
import Link from 'next/link';
import { AlertCircle, Building2, Pencil, Trophy } from 'lucide-react';
import { Bars } from '@/components/charts';
import { MatchCard, type MatchListItem } from '@/components/cricket';
import { Avatar, Badge, Card, LinkButton, PageHeader, RequireLogin, Spinner, StatCard } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { fmtDate, n, titleCase } from '@/lib/format';
import { useApi } from '@/lib/hooks';

interface Dash {
  player: { cricketId: string; displayName: string; photoUrl: string | null; playingRole: string | null } | null;
  summary: null | { career: { matches: number; runs: number; wickets: number; battingAverage: number | null; strikeRate: number | null; economy: number | null; highestScore: number; bestFigures: string | null }; ratings: Record<string, { rating: number; qualified: boolean }>; form: { formIndex: number | null; trend: { label: string } } | null; rankings: { overall: { rank: number; of: number } | null }; recent: { matchId: string; slug: string; date: string; opponent: string; batting: { runs: number; balls: number } | null; bowling: { wickets: number; runs: number } | null }[]; achievements: { id: string; title: string; achievedAt: string }[] };
  teams: { id: string; name: string; institution: { name: string } }[];
  upcoming: MatchListItem[]; scoring: MatchListItem[]; pendingInvitations: number;
  managedInstitutions: { id: string; name: string; slug: string; verificationStatus: string }[];
  managedTournaments: { id: string; name: string; slug: string; status: string }[];
  pendingCorrections: number;
}

export default function Dashboard() {
  const { me, ready } = useAuth();
  const { data, loading } = useApi<Dash>(ready && me ? '/dashboard/me' : null, [ready, me?.id]);
  if (ready && !me) return <RequireLogin>{null}</RequireLogin>;
  if (loading || !data || !me) return <Spinner />;
  const s = data.summary;
  const chart = (s?.recent ?? []).slice().reverse().map((r) => ({ match: fmtDate(r.date, { day: '2-digit', month: 'short' }), runs: r.batting?.runs ?? 0, wickets: r.bowling?.wickets ?? 0 }));
  return (
    <div>
      <PageHeader kicker="Player dashboard" title={<span className="flex items-center gap-3"><Avatar src={data.player?.photoUrl} name={me.fullName} size={44} /> Hi, {me.fullName.split(' ')[0]}</span>} subtitle={data.player ? `${data.player.cricketId} · ${titleCase(data.player.playingRole) || 'Set your playing role'}` : undefined} actions={<><LinkButton href="/me/identity" variant="secondary">My Cricket ID</LinkButton><LinkButton href="/matches/new">+ New match</LinkButton></>} />
      {!me.emailVerified && <div className="mb-4 flex items-center gap-2 rounded-2xl border border-amber-500/40 bg-amber-500/10 p-3 text-sm"><AlertCircle className="h-4 w-4" /> Please verify your email address. <Link className="font-semibold underline" href="/me/profile">Resend link</Link></div>}
      {!me.player?.affiliation && <div className="mb-4 flex flex-wrap items-center gap-2 rounded-2xl border border-sky-500/40 bg-sky-500/10 p-3 text-sm"><Building2 className="h-4 w-4" /> You have not joined an institution yet. {me.pendingJoinRequests.length ? `Request pending with ${me.pendingJoinRequests[0].institution.name}.` : <Link className="font-semibold underline" href="/me/profile#institution">Join with a code or request</Link>}</div>}
      {(data.pendingInvitations > 0 || data.pendingCorrections > 0) && (
        <div className="mb-4 flex flex-wrap gap-2">
          {data.pendingInvitations > 0 && <LinkButton href="/teams?tab=invitations" variant="outline">{data.pendingInvitations} team invitation(s)</LinkButton>}
          {data.pendingCorrections > 0 && <LinkButton href="/admin/corrections" variant="outline">{data.pendingCorrections} score correction(s) to review</LinkButton>}
        </div>
      )}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4 lg:grid-cols-6">
        <StatCard label="Overall rating" value={s?.ratings.OVERALL ? s.ratings.OVERALL.rating.toFixed(1) : '—'} sub={s?.ratings.OVERALL && !s.ratings.OVERALL.qualified ? 'provisional' : undefined} />
        <StatCard label="National rank" value={s?.rankings.overall ? `#${s.rankings.overall.rank}` : '—'} sub={s?.rankings.overall ? `of ${s.rankings.overall.of}` : 'needs 3+ matches'} />
        <StatCard label="Matches" value={s?.career.matches ?? 0} />
        <StatCard label="Runs" value={s?.career.runs ?? 0} sub={`HS ${s?.career.highestScore ?? 0} · SR ${n(s?.career.strikeRate ?? null)}`} />
        <StatCard label="Wickets" value={s?.career.wickets ?? 0} sub={`Best ${s?.career.bestFigures ?? '—'} · Econ ${n(s?.career.economy ?? null)}`} />
        <StatCard label="Form" value={s?.form?.formIndex ?? '—'} sub={titleCase(s?.form?.trend.label)} />
      </div>
      <div className="mt-6 grid gap-6 lg:grid-cols-[1.4fr_1fr]">
        <Card title="Recent performances" action={<Link href="/me/analytics" className="text-xs text-brand">Full analytics →</Link>}>
          {chart.length ? <Bars data={chart} x="match" bars={[{ key: 'runs', name: 'Runs' }, { key: 'wickets', name: 'Wickets', color: '#0ea5e9' }]} /> : <p className="text-sm text-muted">Play a verified match to see your performance graphs.</p>}
        </Card>
        <Card title="Achievements" action={<Link href="/me/achievements" className="text-xs text-brand">All →</Link>}>
          <ul className="space-y-2 text-sm">{s?.achievements.slice(0, 6).map((a) => <li key={a.id} className="flex justify-between gap-2"><span>🏅 {a.title}</span><span className="shrink-0 text-xs text-muted">{fmtDate(a.achievedAt)}</span></li>)}</ul>
          {!s?.achievements.length && <p className="text-sm text-muted">No achievements yet.</p>}
        </Card>
      </div>
      {data.scoring.length > 0 && (
        <section className="mt-8">
          <h2 className="mb-3 flex items-center gap-2 text-lg font-extrabold"><Pencil className="h-5 w-5 text-brand" /> Matches you score</h2>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{data.scoring.map((m) => <div key={m.id} className="space-y-1"><MatchCard m={m} /><Link href={`/matches/${m.id}/score`} className="block text-center text-xs font-semibold text-brand">Open scoring console →</Link></div>)}</div>
        </section>
      )}
      <section className="mt-8">
        <h2 className="mb-3 text-lg font-extrabold">Upcoming & live for your teams</h2>
        {data.upcoming.length ? <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{data.upcoming.map((m) => <MatchCard key={m.id} m={m} />)}</div> : <p className="text-sm text-muted">No upcoming matches.</p>}
      </section>
      <div className="mt-8 grid gap-4 md:grid-cols-3">
        <Card title="My teams" action={<Link href="/teams" className="text-xs text-brand">Manage →</Link>}><ul className="space-y-1 text-sm">{data.teams.map((t) => <li key={t.id}><Link href={`/teams/${t.id}`} className="hover:text-brand">{t.name}</Link> <span className="text-xs text-muted">{t.institution.name}</span></li>)}{!data.teams.length && <li className="text-muted">No teams yet</li>}</ul></Card>
        <Card title="Institutions I manage"><ul className="space-y-1 text-sm">{data.managedInstitutions.map((i) => <li key={i.id} className="flex justify-between"><Link href={`/manage/institutions/${i.id}`} className="hover:text-brand">{i.name}</Link><Badge tone={i.verificationStatus === 'VERIFIED' ? 'green' : 'amber'}>{i.verificationStatus}</Badge></li>)}{!data.managedInstitutions.length && <li className="text-muted">None · <Link className="text-brand" href="/institutions/new">register one</Link></li>}</ul></Card>
        <Card title="Tournaments I organise" action={<Link href="/tournaments/new" className="text-xs text-brand">+ New</Link>}><ul className="space-y-1 text-sm">{data.managedTournaments.map((t) => <li key={t.id} className="flex justify-between"><Link href={`/tournaments/${t.slug}`} className="hover:text-brand"><Trophy className="mr-1 inline h-3.5 w-3.5 text-amber-500" />{t.name}</Link><Badge>{titleCase(t.status)}</Badge></li>)}{!data.managedTournaments.length && <li className="text-muted">None</li>}</ul></Card>
      </div>
    </div>
  );
}
