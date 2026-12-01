'use client';
import Link from 'next/link';
import { Activity, Award, BarChart3, CalendarCheck2, IdCard, QrCode, Radio, ShieldCheck, Trophy, Users } from 'lucide-react';
import { MatchCard, type MatchListItem, type PlayerEntry } from '@/components/cricket';
import { Avatar, Badge, Card, DemoBadge, Empty, LinkButton, Section, Spinner, StatCard, TeamLogo } from '@/components/ui';
import { useApi } from '@/lib/hooks';
import { useI18n } from '@/lib/i18n';
import { fmtDate, titleCase } from '@/lib/format';

interface Platform {
  totals: { players: number; institutions: number; teams: number; matches: number; live: number; upcoming: number; tournaments: number };
  liveMatches: MatchListItem[];
  upcomingMatches: MatchListItem[];
  recentResults: MatchListItem[];
  featuredTournaments: { id: string; slug: string; name: string; category: string; status: string; startsOn: string; isDemo: boolean; hostInstitution: { name: string } | null; _count: { teams: number; matches: number } }[];
  topPlayers: PlayerEntry[];
  trendingTeams: { id?: string; name?: string; logoUrl?: string | null; institution?: { name: string }; winsLast30Days: number }[];
  institutions: { id: string; name: string; slug: string; shortName: string | null; logoUrl: string | null; type: string; _count: { teams: number; matches: number; affiliations: number } }[];
}

export default function Home() {
  const { t, num } = useI18n();
  const { data, loading } = useApi<Platform>('/dashboard/platform');
  const hero = data?.liveMatches[0] ?? data?.recentResults[0];
  return (
    <div className="-mt-6">
      {/* 1. Hero */}
      <section className="pitch-stripes relative -mx-4 overflow-hidden border-b border-line px-4 pb-12 pt-12 sm:-mx-6 sm:px-6">
        <div className="pointer-events-none absolute -right-40 -top-40 h-[28rem] w-[28rem] rounded-full bg-brand/10 blur-3xl" />
        <div className="relative mx-auto grid max-w-7xl items-center gap-10 lg:grid-cols-[1.15fr_1fr]">
          <div>
            <Badge tone="green" className="mb-4">🇧🇩 {t('tagline')}</Badge>
            <h1 className="text-4xl font-black leading-[1.05] tracking-tight sm:text-5xl lg:text-6xl">{t('hero.title')}</h1>
            <p className="mt-5 max-w-xl text-base text-muted sm:text-lg">{t('hero.sub')}</p>
            <div className="mt-7 flex flex-wrap gap-3">
              <LinkButton href="/register" size="lg"><IdCard className="h-5 w-5" /> {t('hero.cta')}</LinkButton>
              <LinkButton href="/live" size="lg" variant="outline"><Radio className="h-5 w-5" /> {t('hero.cta2')}</LinkButton>
            </div>
            {data && (
              <dl className="mt-8 grid max-w-lg grid-cols-4 gap-4">
                {[[t('stats.players'), data.totals.players], [t('stats.institutions'), data.totals.institutions], [t('stats.teams'), data.totals.teams], [t('stats.matches'), data.totals.matches]].map(([k, v]) => (
                  <div key={String(k)}>
                    <dt className="text-[11px] font-semibold uppercase tracking-wider text-muted">{k}</dt>
                    <dd className="tabular text-2xl font-black">{num(v as number)}</dd>
                  </div>
                ))}
              </dl>
            )}
          </div>
          {/* 2. Live match preview */}
          <div>
            <div className="mb-2 flex items-center justify-between text-xs font-bold uppercase tracking-widest text-muted">
              <span>{data?.liveMatches.length ? `${t('stats.live')} · ${data.totals.live}` : 'Latest result'}</span>
              <Link href="/live" className="text-brand">{t('common.viewAll')} →</Link>
            </div>
            {loading ? <Spinner /> : hero ? <MatchCard m={hero} /> : <Empty title="No matches yet">Create a match to see it here.</Empty>}
            {data && data.liveMatches.length > 1 && <div className="mt-3 grid gap-3 sm:grid-cols-2">{data.liveMatches.slice(1, 3).map((m) => <MatchCard key={m.id} m={m} compact />)}</div>}
          </div>
        </div>
      </section>

      <div className="pt-10">
        {/* 3. Featured tournaments */}
        <Section title="Featured tournaments" action={<Link href="/tournaments" className="text-sm font-semibold text-brand">{t('common.viewAll')} →</Link>}>
          {data && data.featuredTournaments.length ? (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {data.featuredTournaments.map((tt) => (
                <Link key={tt.id} href={`/tournaments/${tt.slug}`} className="group rounded-2xl border border-line bg-surface p-5 transition hover:border-brand/50">
                  <div className="flex items-start justify-between gap-2">
                    <Trophy className="h-8 w-8 text-amber-500" />
                    <div className="flex gap-1">{tt.isDemo && <DemoBadge />}<Badge tone={tt.status === 'ONGOING' ? 'green' : tt.status === 'COMPLETED' ? 'neutral' : 'blue'}>{titleCase(tt.status)}</Badge></div>
                  </div>
                  <h3 className="mt-3 font-bold group-hover:text-brand">{tt.name}</h3>
                  <p className="mt-1 text-xs text-muted">{titleCase(tt.category)} · {tt.hostInstitution?.name ?? 'Open'} · from {fmtDate(tt.startsOn)}</p>
                  <p className="mt-3 text-xs font-semibold text-muted">{tt._count.teams} teams · {tt._count.matches} matches</p>
                </Link>
              ))}
            </div>
          ) : !loading && <Empty title="No tournaments yet" />}
        </Section>

        {/* 4. Top players */}
        <Section title="Top-rated players" action={<Link href="/rankings" className="text-sm font-semibold text-brand">National rankings →</Link>}>
          {data && data.topPlayers.length ? (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {data.topPlayers.slice(0, 8).map((p) => (
                <Link key={p.playerId} href={`/players/${p.cricketId}`} className="flex items-center gap-3 rounded-2xl border border-line bg-surface p-3 hover:border-brand/50">
                  <div className="tabular w-6 text-center text-lg font-black text-brand">{p.rank}</div>
                  <Avatar src={p.photoUrl} name={p.name} size={42} />
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-semibold">{p.name}</div>
                    <div className="truncate text-xs text-muted">{p.institution?.name ?? titleCase(p.playingRole)}</div>
                  </div>
                  <div className="tabular text-xl font-black text-amber-500">{Math.round(p.value)}</div>
                </Link>
              ))}
            </div>
          ) : !loading && <Empty title="Rankings appear after verified matches">Ratings are only calculated from finalized match results.</Empty>}
        </Section>

        {/* 5. Institution showcase */}
        <Section title="Institutions on CricCampus" action={<Link href="/institutions" className="text-sm font-semibold text-brand">Directory →</Link>}>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {data?.institutions.map((i) => (
              <Link key={i.id} href={`/institutions/${i.slug}`} className="flex items-center gap-3 rounded-2xl border border-line bg-surface p-4 hover:border-brand/50">
                <TeamLogo src={i.logoUrl} name={i.shortName ?? i.name} size={44} />
                <div className="min-w-0">
                  <div className="truncate font-semibold">{i.name}</div>
                  <div className="text-xs text-muted">{titleCase(i.type)} · {i._count.affiliations} players · {i._count.matches} matches</div>
                </div>
              </Link>
            ))}
          </div>
        </Section>

        {/* 6. Features */}
        <Section title="Everything a campus needs to run cricket">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {[
              [Activity, 'Ball-by-ball scoring', 'Event-sourced engine that follows the Laws: wides, no-balls, free hits, byes, every dismissal, undo and audited corrections.'],
              [Radio, 'Live spectator mode', 'Shareable public links and QR codes. Real-time WebSocket updates that work on slow mobile networks.'],
              [IdCard, 'Digital Cricket ID', 'A permanent CC-BD ID with a QR-verifiable card that follows you across institutions.'],
              [BarChart3, 'Transparent ratings', '0–100 ratings from verified matches with small-sample protection. Every number is explained.'],
              [Trophy, 'Tournaments & Hall Fest', 'Knockout, round robin and group + knockout formats. Automatic fixtures, points tables, NRR and awards.'],
              [Award, 'National rankings', 'Top 100 batters, bowlers and all-rounders, plus top universities, colleges, halls and departments.'],
              [ShieldCheck, 'Trust & integrity', 'Role-based access, institution isolation, approval workflows, dispute handling and full audit trails.'],
              [QrCode, 'Bangla & mobile-first', 'English and Bangla interface, Asia/Dhaka time, low-bandwidth pages and easy sharing.'],
            ].map(([Icon, title, body]) => {
              const I = Icon as typeof Activity;
              return (
                <Card key={String(title)}>
                  <I className="h-7 w-7 text-brand" />
                  <h3 className="mt-3 font-bold">{String(title)}</h3>
                  <p className="mt-1 text-sm text-muted">{String(body)}</p>
                </Card>
              );
            })}
          </div>
        </Section>

        {/* 7. How it works */}
        <Section title="How it works">
          <ol className="grid gap-4 md:grid-cols-4">
            {[
              [Users, 'Join your campus', 'Register, get your Cricket ID and join your university, college, school or hall with an invite code.'],
              [Users, 'Build your team', 'Captains create teams, invite players and pick the playing XI before each match.'],
              [CalendarCheck2, 'Score it live', 'Assigned scorers record every ball. Fans follow along live from the shared link.'],
              [Award, 'Get verified & ranked', 'Admins finalize results. Verified stats update ratings, rankings and awards.'],
            ].map(([Icon, title, body], i) => {
              const I = Icon as typeof Users;
              return (
                <li key={String(title)} className="relative rounded-2xl border border-line bg-surface p-5">
                  <span className="absolute right-4 top-4 text-4xl font-black text-surface-2">{i + 1}</span>
                  <I className="h-6 w-6 text-brand" />
                  <h3 className="mt-3 font-bold">{String(title)}</h3>
                  <p className="mt-1 text-sm text-muted">{String(body)}</p>
                </li>
              );
            })}
          </ol>
        </Section>

        {data && data.upcomingMatches.length > 0 && (
          <Section title={t('common.upcoming')} action={<Link href="/live?tab=upcoming" className="text-sm font-semibold text-brand">{t('common.viewAll')} →</Link>}>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{data.upcomingMatches.slice(0, 3).map((m) => <MatchCard key={m.id} m={m} />)}</div>
          </Section>
        )}

        {/* 8. CTA */}
        <section className="overflow-hidden rounded-3xl bg-navy p-8 text-white sm:p-12">
          <div className="grid items-center gap-6 md:grid-cols-[1fr_auto]">
            <div>
              <h2 className="text-3xl font-black">Bring your campus onto CricCampus</h2>
              <p className="mt-2 max-w-xl text-white/70">Register your institution, invite students with a code and run your next Hall Fest with live scoring, automatic standings and verified records.</p>
            </div>
            <div className="flex flex-wrap gap-3">
              <LinkButton href="/institutions/new" size="lg">Register institution</LinkButton>
              <LinkButton href="/register" size="lg" variant="secondary">Create player ID</LinkButton>
            </div>
          </div>
        </section>
        {data && <p className="mt-6 text-center text-xs text-muted">Platform totals are live: {data.totals.tournaments} active tournaments · {data.totals.upcoming} upcoming matches. Sample records are clearly marked “Demo data”.</p>}
        <div className="hidden"><StatCard label="" value="" /></div>
      </div>
    </div>
  );
}
