'use client';
import Link from 'next/link';
import { useState } from 'react';
import { Avatar, Card, Empty, Input, PageHeader, Select, Spinner } from '@/components/ui';
import { qs } from '@/lib/api';
import { titleCase } from '@/lib/format';
import { useApi, useDebounced } from '@/lib/hooks';

export default function Players() {
  const [q, setQ] = useState('');
  const [role, setRole] = useState('');
  const [inst, setInst] = useState('');
  const dq = useDebounced(q);
  const { data: insts } = useApi<{ id: string; name: string }[]>('/institutions');
  const { data, loading } = useApi<{ id: string; cricketId: string; displayName: string; photoUrl: string | null; playingRole: string | null; isGuest: boolean; institution: { name: string } | null; overallRating: number | null }[]>(`/players${qs({ q: dq, role, institutionId: inst, take: 60 })}`, [dq, role, inst]);
  return (
    <div>
      <PageHeader kicker="Public player profiles" title="Players" subtitle="Search by name or Cricket ID (e.g. CC-BD-2026-000001). Only public profiles are listed." />
      <Card className="mb-4">
        <div className="grid gap-3 sm:grid-cols-3">
          <Input placeholder="Name or Cricket ID…" value={q} onChange={(e) => setQ(e.target.value)} />
          <Select value={role} onChange={(e) => setRole(e.target.value)}><option value="">All roles</option><option value="BATTER">Batter</option><option value="BOWLER">Bowler</option><option value="ALL_ROUNDER">All-rounder</option><option value="WICKETKEEPER">Wicketkeeper</option></Select>
          <Select value={inst} onChange={(e) => setInst(e.target.value)}><option value="">All institutions</option>{insts?.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}</Select>
        </div>
      </Card>
      {loading ? <Spinner /> : data?.length ? (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {data.map((p) => (
            <Link key={p.id} href={`/players/${p.cricketId}`} className="flex items-center gap-3 rounded-2xl border border-line bg-surface p-3 hover:border-brand/50">
              <Avatar src={p.photoUrl} name={p.displayName} size={44} />
              <div className="min-w-0 flex-1">
                <div className="truncate font-semibold">{p.displayName}</div>
                <div className="font-mono text-xs text-brand">{p.cricketId}</div>
                <div className="truncate text-xs text-muted">{titleCase(p.playingRole)}{p.institution ? ` · ${p.institution.name}` : ''}</div>
              </div>
              {p.overallRating !== null && <div className="tabular text-lg font-black text-amber-500">{Math.round(p.overallRating)}</div>}
            </Link>
          ))}
        </div>
      ) : <Empty title="No players found" />}
    </div>
  );
}
