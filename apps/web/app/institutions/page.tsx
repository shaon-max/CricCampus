'use client';
import Link from 'next/link';
import { useState } from 'react';
import { BadgeCheck } from 'lucide-react';
import { DIVISIONS, INSTITUTION_TYPES } from '@/components/cricket';
import { Badge, Card, DemoBadge, Empty, Input, LinkButton, PageHeader, Select, Spinner, TeamLogo } from '@/components/ui';
import { qs } from '@/lib/api';
import { titleCase } from '@/lib/format';
import { useApi, useDebounced } from '@/lib/hooks';

interface Inst { id: string; slug: string; name: string; shortName: string | null; logoUrl: string | null; type: string; verificationStatus: string; isDemo: boolean; district: { name: string; division: string } | null; playerCount: number; _count: { teams: number; matches: number } }

export default function Directory() {
  const [q, setQ] = useState('');
  const [type, setType] = useState('');
  const [division, setDivision] = useState('');
  const dq = useDebounced(q);
  const { data, loading } = useApi<Inst[]>(`/institutions${qs({ q: dq, type, division })}`, [dq, type, division]);
  return (
    <div>
      <PageHeader kicker="Institution directory" title="Universities, colleges, schools & clubs" subtitle="Find your institution and join with an invitation code or a membership request." actions={<LinkButton href="/institutions/new">Register institution</LinkButton>} />
      <Card className="mb-4">
        <div className="grid gap-3 sm:grid-cols-3">
          <Input placeholder="Search…" value={q} onChange={(e) => setQ(e.target.value)} />
          <Select value={type} onChange={(e) => setType(e.target.value)}><option value="">All types</option>{INSTITUTION_TYPES.map((t) => <option key={t} value={t}>{titleCase(t)}</option>)}</Select>
          <Select value={division} onChange={(e) => setDivision(e.target.value)}><option value="">All divisions</option>{DIVISIONS.map((d) => <option key={d} value={d}>{titleCase(d)}</option>)}</Select>
        </div>
      </Card>
      {loading ? <Spinner /> : data?.length ? (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {data.map((i) => (
            <Link key={i.id} href={`/institutions/${i.slug}`} className="rounded-2xl border border-line bg-surface p-4 hover:border-brand/50">
              <div className="flex items-center gap-3">
                <TeamLogo src={i.logoUrl} name={i.shortName ?? i.name} size={48} />
                <div className="min-w-0">
                  <div className="flex items-center gap-1 font-bold"><span className="truncate">{i.name}</span>{i.verificationStatus === 'VERIFIED' && <BadgeCheck className="h-4 w-4 shrink-0 text-sky-500" />}</div>
                  <div className="text-xs text-muted">{titleCase(i.type)}{i.district ? ` · ${i.district.name}, ${titleCase(i.district.division)}` : ''}</div>
                </div>
              </div>
              <div className="mt-3 flex flex-wrap gap-2 text-xs"><Badge>{i.playerCount} players</Badge><Badge>{i._count.teams} teams</Badge><Badge>{i._count.matches} matches</Badge>{i.verificationStatus !== 'VERIFIED' && <Badge tone="amber">{titleCase(i.verificationStatus)}</Badge>}{i.isDemo && <DemoBadge />}</div>
            </Link>
          ))}
        </div>
      ) : <Empty title="No institutions found" />}
    </div>
  );
}
