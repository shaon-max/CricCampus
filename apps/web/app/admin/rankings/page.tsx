'use client';
import { useEffect, useState } from 'react';
import { Badge, Button, Card, Field, Input, PageHeader, Spinner, Table, Td, Textarea } from '@/components/ui';
import { api } from '@/lib/api';
import { fmtDateTime } from '@/lib/format';
import { useApi } from '@/lib/hooks';
import { useToast } from '@/lib/toast';

interface F { id: string; version: number; description: string; isActive: boolean; createdAt: string; config: Record<string, unknown> }

export default function RankingAdmin() {
  const toast = useToast();
  const { data, reload } = useApi<{ formulas: F[]; defaults: Record<string, unknown> }>('/admin/rating-formulas');
  const cats = useApi<{ key: string; name: string; metric: string; minMatches: number; minInnings: number; maxEntries: number; isActive: boolean }[]>('/rankings/categories');
  const snaps = useApi<{ id: string; generatedAt: string; category: { name: string }; _count: { entries: number } }[]>('/rankings-snapshots');
  const [cfg, setCfg] = useState('');
  const [desc, setDesc] = useState('');
  useEffect(() => {
    const active = data?.formulas.find((f) => f.isActive);
    if (active && !cfg) setCfg(JSON.stringify({ ...data!.defaults, ...active.config, version: undefined }, null, 2));
  }, [data, cfg]);
  if (!data) return <Spinner />;
  const run = async (fn: () => Promise<unknown>, msg: string) => { try { await fn(); toast(msg); reload(); snaps.reload(); cats.reload(); } catch (e) { toast((e as Error).message, 'err'); } };
  return (
    <div className="space-y-6">
      <PageHeader title="Ranking Management" subtitle="Configure the rating formula (versioned), qualification thresholds, and publish immutable ranking snapshots. Every change is audited and triggers a background recalculation." />
      <Card title="Rating formula versions" padded={false}>
        <Table head={['Version', 'Description', 'Created', 'Status', '']}>{data.formulas.map((f) => <tr key={f.id}><Td left className="font-bold">v{f.version}</Td><Td left>{f.description}</Td><Td>{fmtDateTime(f.createdAt)}</Td><Td>{f.isActive ? <Badge tone="green">Active</Badge> : '—'}</Td><Td>{!f.isActive && <Button size="sm" onClick={() => confirm(`Activate v${f.version}? All player ratings will be recalculated.`) && run(() => api(`/admin/rating-formulas/${f.id}/activate`, { method: 'POST' }), 'Activated — recalculation queued')}>Activate</Button>}</Td></tr>)}</Table>
      </Card>
      <Card title="Create a new formula version">
        <Field label="Description"><Input value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="e.g. Increase shrinkage for small samples" /></Field>
        <Field label="Configuration (JSON)" className="mt-3" hint="shrinkageK, recencyHalfLifeDays, consistencyWeight, priors, scales, qualification, weights"><Textarea rows={18} className="font-mono text-xs" value={cfg} onChange={(e) => setCfg(e.target.value)} /></Field>
        <Button className="mt-3" disabled={desc.length < 3} onClick={() => { let parsed: Record<string, unknown>; try { parsed = JSON.parse(cfg); } catch { toast('Invalid JSON', 'err'); return; } delete parsed.version; run(() => api('/admin/rating-formulas', { method: 'POST', body: { description: desc, config: parsed } }), 'New version saved (not active yet)'); }}>Save as new version</Button>
      </Card>
      <Card title="Ranking categories & qualification" padded={false}>
        <Table head={['Category', 'Metric', 'Min matches', 'Min innings', 'Max entries', 'Active', '']}>
          {cats.data?.map((c) => <CatRow key={c.key} c={c} onSave={(body) => run(() => api(`/admin/ranking-categories/${c.key}`, { method: 'POST', body }), 'Category updated')} />)}
        </Table>
      </Card>
      <Card title="Snapshots & recalculation">
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => run(() => api('/admin/rankings/snapshots', { method: 'POST', body: {} }), 'Snapshot job queued')}>Publish national snapshot now</Button>
          <Button variant="secondary" onClick={() => run(() => api('/admin/rankings/recalculate', { method: 'POST' }), 'Recalculation queued')}>Recalculate all ratings</Button>
        </div>
        <p className="mt-2 text-xs text-muted">A national snapshot is also published automatically every night at 02:30 (Asia/Dhaka).</p>
        <ul className="mt-4 max-h-72 space-y-1 overflow-y-auto text-sm">{snaps.data?.map((s) => <li key={s.id}>{fmtDateTime(s.generatedAt)} · {s.category.name} · {s._count.entries} entries</li>)}</ul>
      </Card>
    </div>
  );
}

function CatRow({ c, onSave }: { c: { key: string; name: string; metric: string; minMatches: number; minInnings: number; maxEntries: number; isActive: boolean }; onSave: (b: Record<string, unknown>) => void }) {
  const [f, setF] = useState(c);
  return (
    <tr>
      <Td left className="font-semibold">{c.name}</Td><Td className="font-mono text-xs">{c.metric}</Td>
      <Td><Input type="number" className="w-20 py-1" value={f.minMatches} onChange={(e) => setF({ ...f, minMatches: Number(e.target.value) })} /></Td>
      <Td><Input type="number" className="w-20 py-1" value={f.minInnings} onChange={(e) => setF({ ...f, minInnings: Number(e.target.value) })} /></Td>
      <Td><Input type="number" className="w-20 py-1" value={f.maxEntries} onChange={(e) => setF({ ...f, maxEntries: Number(e.target.value) })} /></Td>
      <Td><input type="checkbox" checked={f.isActive} onChange={(e) => setF({ ...f, isActive: e.target.checked })} /></Td>
      <Td><Button size="sm" variant="outline" onClick={() => onSave({ minMatches: f.minMatches, minInnings: f.minInnings, maxEntries: f.maxEntries, isActive: f.isActive })}>Save</Button></Td>
    </tr>
  );
}
