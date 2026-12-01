'use client';
import Link from 'next/link';
import { useState } from 'react';
import { ArrowRight, Crown, Trophy } from 'lucide-react';
import { Badge, Card, Empty, LinkButton, PageHeader, Select, Spinner } from '@/components/ui';
import { fmtDate, titleCase } from '@/lib/format';
import { useApi } from '@/lib/hooks';

interface TT { id: string; slug: string; name: string; status: string; level: string; startsOn: string; division: string | null; district: { name: string } | null; _count: { teams: number; matches: number } }
interface C { season: { id: string; name: string } | null; seasons: { id: string; name: string }[]; national: TT[]; divisional: TT[]; district: TT[]; qualifications: { id: string; teamId: string; toTournamentId: string; team?: { name: string; institution: { name: string } } }[]; champions: { tournament: { name: string; slug: string; level: string }; team?: { name: string; institution: { name: string } } }[] }

function Col({ title, items }: { title: string; items: TT[] }) {
  return (
    <div>
      <h3 className="mb-3 text-xs font-bold uppercase tracking-widest text-muted">{title}</h3>
      <div className="space-y-3">
        {items.map((t) => (
          <Link key={t.id} href={`/tournaments/${t.slug}`} className="block rounded-2xl border border-line bg-surface p-4 hover:border-brand/50">
            <div className="flex justify-between gap-2"><b className="text-sm">{t.name}</b><Badge>{titleCase(t.status)}</Badge></div>
            <p className="mt-1 text-xs text-muted">{t.district?.name ?? (t.division ? titleCase(t.division) : 'Bangladesh')} · {fmtDate(t.startsOn)} · {t._count.teams} teams</p>
          </Link>
        ))}
        {!items.length && <p className="text-sm text-muted">None announced</p>}
      </div>
    </div>
  );
}

export default function Championship() {
  const [seasonId, setSeason] = useState('');
  const { data } = useApi<C>(`/championship${seasonId ? `?seasonId=${seasonId}` : ''}`, [seasonId]);
  if (!data) return <Spinner />;
  return (
    <div>
      <PageHeader kicker="National Campus Cricket Championship" title={`Road to the national title${data.season ? ` · ${data.season.name}` : ''}`} subtitle="District and divisional campus competitions feed the National Campus Cricket Championship. Only verified institutions may compete at national level." actions={<><Select className="w-40" value={seasonId} onChange={(e) => setSeason(e.target.value)}><option value="">Current season</option>{data.seasons.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select><LinkButton href="/tournaments/new">Organise a qualifier</LinkButton></>} />
      {data.national.map((n) => (
        <Card key={n.id} className="mb-6 overflow-hidden !border-amber-500/40">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
            <Trophy className="h-14 w-14 text-amber-500" />
            <div className="flex-1"><h2 className="text-2xl font-black">{n.name}</h2><p className="text-sm text-muted">{titleCase(n.status)} · starts {fmtDate(n.startsOn)} · {n._count.teams} teams registered</p></div>
            <LinkButton href={`/tournaments/${n.slug}${n.status === 'REGISTRATION_OPEN' ? '?tab=register' : ''}`}>{n.status === 'REGISTRATION_OPEN' ? 'Register / view' : 'View'} <ArrowRight className="h-4 w-4" /></LinkButton>
          </div>
          {data.qualifications.filter((q) => q.toTournamentId === n.id).length > 0 && <p className="mt-4 text-sm"><b>Qualified so far:</b> {data.qualifications.filter((q) => q.toTournamentId === n.id).map((q) => q.team?.name).join(', ')}</p>}
        </Card>
      ))}
      {!data.national.length && <Empty title="The national championship for this season has not been announced yet" />}
      <div className="mt-6 grid gap-6 md:grid-cols-3">
        <Col title="1 · District qualifiers" items={data.district} />
        <Col title="2 · Divisional championships" items={data.divisional} />
        <div>
          <h3 className="mb-3 text-xs font-bold uppercase tracking-widest text-muted">Champions this season</h3>
          <div className="space-y-2">{data.champions.map((c) => <div key={c.tournament.slug} className="flex items-center gap-3 rounded-2xl border border-line bg-surface p-3"><Crown className="h-5 w-5 text-amber-500" /><div><div className="font-semibold">{c.team?.name}</div><Link href={`/tournaments/${c.tournament.slug}`} className="text-xs text-muted hover:text-brand">{c.tournament.name}</Link></div></div>)}{!data.champions.length && <p className="text-sm text-muted">No champions crowned yet</p>}</div>
        </div>
      </div>
    </div>
  );
}
