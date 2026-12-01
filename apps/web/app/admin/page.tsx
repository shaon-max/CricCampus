'use client';
import Link from 'next/link';
import { Bars } from '@/components/charts';
import { Badge, Card, PageHeader, Spinner, StatCard, Table, Td } from '@/components/ui';
import { fmtDateTime, titleCase } from '@/lib/format';
import { useApi } from '@/lib/hooks';

interface O { totals: Record<string, number>; matchesByStatus: { status: string; count: number }[]; institutionsByType: { type: string; count: number }[]; recentAudit: { id: string; action: string; entityType: string; createdAt: string; actor: { username: string } | null }[]; sockets: { connections: number }; jobs: { id: string; name: string; status: string; queuedAt: string }[] }

export default function AdminOverview() {
  const { data } = useApi<O>('/admin/overview');
  if (!data) return <Spinner />;
  const t = data.totals;
  return (
    <div>
      <PageHeader title="National Administration Dashboard" subtitle="Platform-wide oversight of institutions, tournaments, results and integrity." />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <StatCard label="Users" value={t.users} /><StatCard label="Players" value={t.players} /><StatCard label="Institutions" value={t.institutions} sub={`${t.pendingInst} pending · ${t.suspended} suspended`} /><StatCard label="Teams" value={t.teams} />
        <StatCard label="Matches" value={t.matches} sub={`${t.finalized} finalized`} /><StatCard label="Live now" value={t.live} sub={`${data.sockets.connections} spectator sockets`} /><StatCard label="Active tournaments" value={t.tournaments} /><StatCard label="Live sockets" value={data.sockets.connections} />
      </div>
      <div className="mt-4 grid gap-3 md:grid-cols-4">
        {[['/admin/institutions', 'Institutions to verify', t.pendingInst], ['/admin/tournaments', 'Tournaments to approve', t.pendingTournaments], ['/admin/corrections', 'Score corrections', t.pendingCorrections], ['/admin/disputes', 'Open disputes', t.openDisputes]].map(([h, l, v]) => (
          <Link key={String(h)} href={String(h)} className="rounded-2xl border border-line bg-surface p-4 hover:border-brand/50"><div className="text-xs font-bold uppercase text-muted">{l}</div><div className={`text-3xl font-black ${Number(v) > 0 ? 'text-amber-500' : ''}`}>{v}</div></Link>
        ))}
      </div>
      <div className="mt-6 grid gap-4 lg:grid-cols-2">
        <Card title="Matches by status"><Bars data={data.matchesByStatus.map((m) => ({ ...m, status: titleCase(m.status) }))} x="status" bars={[{ key: 'count', name: 'Matches' }]} height={220} /></Card>
        <Card title="Institutions by type"><Bars data={data.institutionsByType.map((m) => ({ ...m, type: titleCase(m.type) }))} x="type" bars={[{ key: 'count', name: 'Institutions', color: '#0ea5e9' }]} height={220} /></Card>
      </div>
      <Card className="mt-6" title="Recent activity" padded={false} action={<Link href="/admin/monitoring" className="text-xs text-brand">Full audit log →</Link>}>
        <Table head={['When', 'Action', 'Entity', 'By']} dense>{data.recentAudit.map((a) => <tr key={a.id}><Td left className="text-xs text-muted">{fmtDateTime(a.createdAt)}</Td><Td className="font-mono text-xs">{a.action}</Td><Td className="text-xs">{a.entityType}</Td><Td className="text-xs">{a.actor?.username ?? 'system'}</Td></tr>)}</Table>
      </Card>
      {data.jobs.length > 0 && <Card className="mt-6" title="Background jobs"><ul className="space-y-1 text-sm">{data.jobs.map((j) => <li key={j.id}><Badge tone={j.status === 'DONE' ? 'green' : j.status === 'FAILED' ? 'red' : 'amber'}>{j.status}</Badge> {j.name} <span className="text-xs text-muted">{fmtDateTime(j.queuedAt)}</span></li>)}</ul></Card>}
    </div>
  );
}
