'use client';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { Badge, Button, Card, Empty, Input, LinkButton, PageHeader, Spinner, Tabs, TeamLogo } from '@/components/ui';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { titleCase } from '@/lib/format';
import { useApi, useDebounced } from '@/lib/hooks';
import { useToast } from '@/lib/toast';

interface Team { id: string; name: string; logoUrl: string | null; scope: string; isDemo: boolean; institution: { name: string }; department: { name: string } | null; hostel: { name: string } | null; _count: { members: number } }

function Teams() {
  const sp = useSearchParams();
  const { me } = useAuth();
  const toast = useToast();
  const [tab, setTab] = useState<'mine' | 'all' | 'invitations'>((sp.get('tab') as 'mine') ?? (me ? 'mine' : 'all'));
  const [q, setQ] = useState('');
  const dq = useDebounced(q);
  const { data, loading } = useApi<Team[]>(tab === 'invitations' ? null : `/teams?${tab === 'mine' ? 'mine=1' : `q=${encodeURIComponent(dq)}`}`, [tab, dq, me?.id]);
  const inv = useApi<{ id: string; team: { id: string; name: string; institution: { name: string } } }[]>(me && tab === 'invitations' ? '/me/team-invitations' : null, [tab]);
  return (
    <div>
      <PageHeader title="Teams" actions={me && <LinkButton href="/teams/new">+ Create team</LinkButton>} />
      <Tabs className="mb-4 w-fit" value={tab} onChange={setTab} tabs={[...(me ? [{ id: 'mine' as const, label: 'My teams' }] : []), { id: 'all', label: 'All teams' }, ...(me ? [{ id: 'invitations' as const, label: 'Invitations' }] : [])]} />
      {tab === 'all' && <Input className="mb-4 max-w-sm" placeholder="Search teams…" value={q} onChange={(e) => setQ(e.target.value)} />}
      {tab === 'invitations' ? (
        !inv.data ? <Spinner /> : inv.data.length ? (
          <div className="space-y-2">{inv.data.map((i) => (
            <Card key={i.id}><div className="flex flex-wrap items-center justify-between gap-2"><span><b>{i.team.name}</b> <span className="text-sm text-muted">{i.team.institution.name}</span></span><div className="flex gap-2">{(['accept', 'decline'] as const).map((a) => <Button key={a} size="sm" variant={a === 'accept' ? 'primary' : 'outline'} onClick={async () => { try { await api(`/team-invitations/${i.id}/${a}`, { method: 'POST' }); toast(`Invitation ${a}ed`); inv.reload(); } catch (e) { toast((e as Error).message, 'err'); } }}>{titleCase(a)}</Button>)}</div></div></Card>
          ))}</div>
        ) : <Empty title="No pending invitations" />
      ) : loading ? <Spinner /> : data?.length ? (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {data.map((t) => (
            <Link key={t.id} href={`/teams/${t.id}`} className="flex items-center gap-3 rounded-2xl border border-line bg-surface p-4 hover:border-brand/50">
              <TeamLogo src={t.logoUrl} name={t.name} size={44} />
              <div className="min-w-0"><div className="truncate font-bold">{t.name}</div><div className="truncate text-xs text-muted">{t.institution.name}{t.hostel ? ` · ${t.hostel.name}` : t.department ? ` · ${t.department.name}` : ''}</div><div className="mt-1 flex gap-1"><Badge>{titleCase(t.scope)}</Badge><Badge>{t._count.members} players</Badge></div></div>
            </Link>
          ))}
        </div>
      ) : <Empty title="No teams here yet">{me && <Link className="text-brand" href="/teams/new">Create one</Link>}</Empty>}
    </div>
  );
}
export default function Page() { return <Suspense><Teams /></Suspense>; }
