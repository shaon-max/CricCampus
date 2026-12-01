'use client';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { INSTITUTION_TYPES } from '@/components/cricket';
import { Button, Card, Field, Input, PageHeader, RequireLogin, Select, Textarea } from '@/components/ui';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { titleCase } from '@/lib/format';
import { useApi } from '@/lib/hooks';
import { useToast } from '@/lib/toast';

export default function NewInstitution() {
  const { me, ready, refresh } = useAuth();
  const router = useRouter();
  const toast = useToast();
  const { data: districts } = useApi<{ id: string; name: string; division: string }[]>('/districts');
  const [f, setF] = useState({ name: '', nameBn: '', shortName: '', type: 'UNIVERSITY', ownership: 'PUBLIC', districtId: '', website: '', description: '' });
  const [busy, setBusy] = useState(false);
  if (ready && !me) return <RequireLogin>{null}</RequireLogin>;
  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader kicker="Onboarding" title="Register an institution" subtitle="You become its first admin. It is listed immediately as “pending” and becomes eligible for national events after a super admin verifies it." />
      <Card>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Official name" className="sm:col-span-2"><Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
          <Field label="Name in Bangla"><Input value={f.nameBn} onChange={(e) => setF({ ...f, nameBn: e.target.value })} /></Field>
          <Field label="Short name"><Input value={f.shortName} onChange={(e) => setF({ ...f, shortName: e.target.value })} placeholder="e.g. DU" /></Field>
          <Field label="Type"><Select value={f.type} onChange={(e) => setF({ ...f, type: e.target.value })}>{INSTITUTION_TYPES.map((t) => <option key={t} value={t}>{titleCase(t)}</option>)}</Select></Field>
          <Field label="Ownership"><Select value={f.ownership} onChange={(e) => setF({ ...f, ownership: e.target.value })}>{['PUBLIC', 'PRIVATE', 'GOVERNMENT', 'NON_GOVERNMENT'].map((t) => <option key={t} value={t}>{titleCase(t)}</option>)}</Select></Field>
          <Field label="District"><Select value={f.districtId} onChange={(e) => setF({ ...f, districtId: e.target.value })}><option value="">Select…</option>{districts?.map((d) => <option key={d.id} value={d.id}>{d.name} ({titleCase(d.division)})</option>)}</Select></Field>
          <Field label="Website"><Input value={f.website} onChange={(e) => setF({ ...f, website: e.target.value })} placeholder="https://" /></Field>
          <Field label="About" className="sm:col-span-2"><Textarea value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></Field>
        </div>
        <Button className="mt-4 w-full" loading={busy} disabled={f.name.length < 3} onClick={async () => {
          setBusy(true);
          try {
            const body = Object.fromEntries(Object.entries(f).filter(([, v]) => v !== ''));
            const r = await api<{ id: string }>('/institutions', { method: 'POST', body });
            await refresh();
            toast('Institution registered — add departments, halls and invite students');
            router.push(`/manage/institutions/${r.id}`);
          } catch (e) { toast((e as Error).message, 'err'); } finally { setBusy(false); }
        }}>Register institution</Button>
      </Card>
    </div>
  );
}
