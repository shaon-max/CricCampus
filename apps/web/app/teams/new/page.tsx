'use client';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button, Card, Field, Input, PageHeader, RequireLogin, Select } from '@/components/ui';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useApi } from '@/lib/hooks';
import { useToast } from '@/lib/toast';

export default function NewTeam() {
  const { me, ready } = useAuth();
  const router = useRouter();
  const toast = useToast();
  const instIds = [...new Set([me?.player?.affiliation?.institutionId, ...(me?.roles.map((r) => r.institution?.id) ?? [])].filter(Boolean))] as string[];
  const [f, setF] = useState({ institutionId: instIds[0] ?? '', name: '', shortName: '', scope: 'INSTITUTION', departmentId: '', hostelId: '' });
  const { data: inst } = useApi<{ name: string; departments: { id: string; name: string }[]; hostels: { id: string; name: string }[] }>(f.institutionId ? `/institutions/${f.institutionId}` : null, [f.institutionId]);
  const { data: insts } = useApi<{ id: string; name: string }[]>('/institutions');
  if (ready && !me) return <RequireLogin>{null}</RequireLogin>;
  return (
    <div className="mx-auto max-w-xl">
      <PageHeader title="Create a team" subtitle="You become the captain. Teams belong to an institution; hall and department teams can enter Hall Fest and inter-department tournaments." />
      <Card>
        <div className="grid gap-3">
          <Field label="Institution" hint="You must be a member"><Select value={f.institutionId} onChange={(e) => setF({ ...f, institutionId: e.target.value })}><option value="">Select…</option>{insts?.filter((i) => instIds.includes(i.id)).map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}</Select></Field>
          <Field label="Team name"><Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
          <Field label="Short name (≤6)"><Input maxLength={6} value={f.shortName} onChange={(e) => setF({ ...f, shortName: e.target.value })} /></Field>
          <Field label="Represents"><Select value={f.scope} onChange={(e) => setF({ ...f, scope: e.target.value })}><option value="INSTITUTION">The whole institution</option><option value="DEPARTMENT">A department</option><option value="HOSTEL">A hall / hostel</option><option value="MIXED">Mixed / friends</option></Select></Field>
          {f.scope === 'DEPARTMENT' && <Field label="Department"><Select value={f.departmentId} onChange={(e) => setF({ ...f, departmentId: e.target.value })}><option value="">Select…</option>{inst?.departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</Select></Field>}
          {f.scope === 'HOSTEL' && <Field label="Hall / hostel"><Select value={f.hostelId} onChange={(e) => setF({ ...f, hostelId: e.target.value })}><option value="">Select…</option>{inst?.hostels.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</Select></Field>}
        </div>
        {!instIds.length && <p className="mt-3 text-sm text-danger">Join an institution first (Profile → Institution).</p>}
        <Button className="mt-4 w-full" disabled={!f.institutionId || f.name.length < 2} onClick={async () => { try { const t = await api<{ id: string }>('/teams', { method: 'POST', body: Object.fromEntries(Object.entries(f).filter(([, v]) => v !== '')) }); toast('Team created'); router.push(`/teams/${t.id}`); } catch (e) { toast((e as Error).message, 'err'); } }}>Create team</Button>
      </Card>
    </div>
  );
}
