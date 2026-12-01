'use client';
import Link from 'next/link';
import { useState } from 'react';
import { Trophy } from 'lucide-react';
import { Badge, Card, DemoBadge, Empty, LinkButton, PageHeader, Select, Spinner } from '@/components/ui';
import { qs } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { fmtDate, titleCase } from '@/lib/format';
import { useApi } from '@/lib/hooks';

const CATEGORIES = ['HALL_FEST', 'INTER_HALL', 'INTER_DEPARTMENT', 'INTER_COLLEGE', 'INTER_UNIVERSITY', 'INTER_SCHOOL', 'DISTRICT', 'DIVISIONAL', 'NATIONAL_CHAMPIONSHIP', 'FRIENDLY_LEAGUE'];

export default function Tournaments() {
  const { me } = useAuth();
  const [f, setF] = useState({ category: '', level: '', status: '', mine: '' });
  const { data, loading } = useApi<{ id: string; slug: string; name: string; category: string; format: string; level: string; status: string; startsOn: string; isDemo: boolean; hostInstitution: { name: string } | null; district: { name: string } | null; _count: { teams: number; matches: number } }[]>(`/tournaments${qs(f)}`, [JSON.stringify(f)]);
  return (
    <div>
      <PageHeader kicker="Tournament directory" title="Tournaments & Hall Fests" subtitle="From Hall Fest to the National Campus Cricket Championship." actions={<>{me && <LinkButton href="/tournaments/new">+ Create tournament</LinkButton>}<LinkButton href="/championship" variant="secondary">National Championship</LinkButton></>} />
      <Card className="mb-4"><div className="grid gap-3 sm:grid-cols-4">
        <Select value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}><option value="">All categories</option>{CATEGORIES.map((c) => <option key={c} value={c}>{titleCase(c)}</option>)}</Select>
        <Select value={f.level} onChange={(e) => setF({ ...f, level: e.target.value })}><option value="">All levels</option>{['INSTITUTION', 'DISTRICT', 'DIVISION', 'NATIONAL'].map((c) => <option key={c} value={c}>{titleCase(c)}</option>)}</Select>
        <Select value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })}><option value="">Active & completed</option>{['REGISTRATION_OPEN', 'ONGOING', 'COMPLETED'].map((c) => <option key={c} value={c}>{titleCase(c)}</option>)}</Select>
        {me && <Select value={f.mine} onChange={(e) => setF({ ...f, mine: e.target.value })}><option value="">Everyone’s</option><option value="1">I organise (incl. drafts)</option></Select>}
      </div></Card>
      {loading ? <Spinner /> : data?.length ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {data.map((t) => (
            <Link key={t.id} href={`/tournaments/${t.slug}`} className="rounded-2xl border border-line bg-surface p-5 hover:border-brand/50">
              <div className="flex items-start justify-between"><Trophy className="h-8 w-8 text-amber-500" /><div className="flex flex-wrap justify-end gap-1">{t.isDemo && <DemoBadge />}<Badge tone={t.status === 'ONGOING' ? 'green' : t.status === 'REGISTRATION_OPEN' ? 'blue' : 'neutral'}>{titleCase(t.status)}</Badge></div></div>
              <h3 className="mt-3 font-bold">{t.name}</h3>
              <p className="mt-1 text-xs text-muted">{titleCase(t.category)} · {titleCase(t.format)} · {titleCase(t.level)}</p>
              <p className="mt-1 text-xs text-muted">{t.hostInstitution?.name ?? t.district?.name ?? 'Open'} · starts {fmtDate(t.startsOn)}</p>
              <p className="mt-3 text-xs font-semibold">{t._count.teams} teams · {t._count.matches} matches</p>
            </Link>
          ))}
        </div>
      ) : <Empty title="No tournaments match" />}
    </div>
  );
}
