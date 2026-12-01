'use client';
import Link from 'next/link';
import { useState } from 'react';
import { Badge, Card, Input, PageHeader, Spinner, StatCard, Table, Tabs, Td } from '@/components/ui';
import { fmtDateTime } from '@/lib/format';
import { useApi } from '@/lib/hooks';

export default function Monitoring() {
  const [tab, setTab] = useState<'platform' | 'suspicious' | 'audit'>('platform');
  const [action, setAction] = useState('');
  const mon = useApi<{ uptimeSeconds: number; node: string; memoryMb: { rss: number; heapUsed: number }; dbLatencyMs: number; sockets: { connections: number }; jobs: { id: string; name: string; status: string; queuedAt: string; finishedAt?: string; error?: string; result?: unknown }[]; liveMatches: { publicSlug: string; teamANameSnapshot: string; teamBNameSnapshot: string; eventVersion: number; updatedAt: string }[] }>(tab === 'platform' ? '/admin/monitoring' : null, [tab]);
  const sus = useApi<{ severity: string; kind: string; message: string; link?: string }[]>(tab === 'suspicious' ? '/admin/suspicious' : null, [tab]);
  const audit = useApi<{ id: string; action: string; entityType: string; entityId: string; createdAt: string; ip: string | null; actor: { username: string } | null }[]>(tab === 'audit' ? `/admin/audit?take=300${action ? `&action=${encodeURIComponent(action)}` : ''}` : null, [tab, action]);
  return (
    <div>
      <PageHeader title="Platform monitoring" subtitle="Health, background jobs, suspicious-activity signals and the append-only audit trail." />
      <Tabs className="mb-4 w-fit" value={tab} onChange={setTab} tabs={[{ id: 'platform', label: 'Platform' }, { id: 'suspicious', label: 'Suspicious activity' }, { id: 'audit', label: 'Audit log' }]} />
      {tab === 'platform' && (!mon.data ? <Spinner /> : (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-5"><StatCard label="Uptime" value={`${Math.round(mon.data.uptimeSeconds / 60)} min`} /><StatCard label="DB latency" value={`${mon.data.dbLatencyMs} ms`} /><StatCard label="Memory (RSS)" value={`${mon.data.memoryMb.rss} MB`} /><StatCard label="Live sockets" value={mon.data.sockets.connections} /><StatCard label="Node" value={mon.data.node} /></div>
          <Card className="mt-4" title="Live matches">{mon.data.liveMatches.map((m) => <p key={m.publicSlug} className="text-sm"><Link className="text-brand" href={`/match/live/${m.publicSlug}`}>{m.teamANameSnapshot} vs {m.teamBNameSnapshot}</Link> · v{m.eventVersion} · updated {fmtDateTime(m.updatedAt)}</p>)}{!mon.data.liveMatches.length && <p className="text-sm text-muted">None</p>}</Card>
          <Card className="mt-4" title="Background jobs" padded={false}><Table head={['Job', 'Status', 'Queued', 'Finished', 'Result']} dense>{mon.data.jobs.map((j) => <tr key={j.id}><Td left>{j.name}</Td><Td><Badge tone={j.status === 'DONE' ? 'green' : j.status === 'FAILED' ? 'red' : 'amber'}>{j.status}</Badge></Td><Td className="text-xs">{fmtDateTime(j.queuedAt)}</Td><Td className="text-xs">{j.finishedAt ? fmtDateTime(j.finishedAt) : '—'}</Td><Td className="font-mono text-xs">{j.error ?? JSON.stringify(j.result ?? '')}</Td></tr>)}</Table></Card>
        </>
      ))}
      {tab === 'suspicious' && (!sus.data ? <Spinner /> : (
        <Card padded={false}>
          <p className="p-4 text-xs text-muted">Automated signals for human review — not verdicts. Demo data may trigger some of them.</p>
          <ul className="divide-y divide-line">{sus.data.map((f, i) => <li key={i} className="flex items-start gap-3 px-4 py-2 text-sm"><Badge tone={f.severity === 'HIGH' ? 'red' : f.severity === 'MEDIUM' ? 'amber' : 'neutral'}>{f.severity}</Badge><span className="font-mono text-xs text-muted">{f.kind}</span><span className="flex-1">{f.message}</span>{f.link && <Link className="text-xs text-brand" href={f.link}>open</Link>}</li>)}{!sus.data.length && <li className="p-4 text-sm text-muted">No signals 🎉</li>}</ul>
        </Card>
      ))}
      {tab === 'audit' && (
        <Card padded={false}>
          <div className="p-4"><Input placeholder="Filter by action (e.g. SCORE, MATCH.FINALIZED, ROLE)…" value={action} onChange={(e) => setAction(e.target.value)} /></div>
          {!audit.data ? <Spinner /> : <Table head={['When', 'Action', 'Entity', 'Actor', 'IP']} dense>{audit.data.map((a) => <tr key={a.id}><Td left className="text-xs text-muted">{fmtDateTime(a.createdAt)}</Td><Td className="font-mono text-xs">{a.action}</Td><Td className="text-xs">{a.entityType}:{a.entityId.slice(0, 10)}</Td><Td className="text-xs">{a.actor?.username ?? 'system'}</Td><Td className="text-xs">{a.ip ?? ''}</Td></tr>)}</Table>}
        </Card>
      )}
    </div>
  );
}
