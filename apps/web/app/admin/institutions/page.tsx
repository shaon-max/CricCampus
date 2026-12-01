'use client';
import Link from 'next/link';
import { useState } from 'react';
import { Badge, Button, Card, Empty, PageHeader, Spinner, Tabs } from '@/components/ui';
import { api } from '@/lib/api';
import { fmtDate, titleCase } from '@/lib/format';
import { useApi } from '@/lib/hooks';
import { useToast } from '@/lib/toast';

interface I { id: string; slug: string; name: string; type: string; verificationStatus: string; createdAt: string; website: string | null; district: { name: string } | null; verifications: { id: string; documentUrl: string | null; notes: string | null; status: string; createdAt: string }[]; roles: { user: { username: string; email: string; fullName: string } }[]; _count: { teams: number; matches: number; affiliations: number } }

export default function VerificationCenter() {
  const toast = useToast();
  const [status, setStatus] = useState('PENDING');
  const { data, reload } = useApi<I[]>(`/admin/institutions?status=${status}`, [status]);
  const act = async (id: string, action: string) => {
    const notes = action === 'verify' ? undefined : prompt(`Reason to ${action}:`) ?? undefined;
    if (action !== 'verify' && notes === undefined) return;
    try { await api(`/admin/institutions/${id}/${action}`, { method: 'POST', body: { notes } }); toast(`Institution ${action === 'verify' || action === 'reinstate' ? 'verified' : action + 'ed'}`); reload(); } catch (e) { toast((e as Error).message, 'err'); }
  };
  return (
    <div>
      <PageHeader title="Institution Verification Center" subtitle="Verify genuine institutions, reject fakes, suspend abusive ones. Suspended institutions disappear from public listings and cannot register players or teams for events." />
      <Tabs className="mb-4 w-fit" value={status} onChange={setStatus} tabs={['PENDING', 'VERIFIED', 'REJECTED', 'SUSPENDED'].map((s) => ({ id: s, label: titleCase(s) }))} />
      {!data ? <Spinner /> : !data.length ? <Empty title="Nothing here" /> : (
        <div className="space-y-3">
          {data.map((i) => (
            <Card key={i.id}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <Link href={`/institutions/${i.slug}`} className="text-lg font-bold hover:text-brand">{i.name}</Link> <Badge>{titleCase(i.type)}</Badge>
                  <p className="text-xs text-muted">{i.district?.name ?? 'No district'} · registered {fmtDate(i.createdAt)} · {i._count.affiliations} players · {i._count.teams} teams · {i._count.matches} matches{i.website ? ` · ${i.website}` : ''}</p>
                  <p className="text-xs text-muted">Admins: {i.roles.map((r) => `${r.user.fullName} <${r.user.email}>`).join(', ') || '—'}</p>
                  {i.verifications.map((v) => <p key={v.id} className="mt-1 rounded-lg bg-surface-2 p-2 text-xs">{titleCase(v.status)} submission {fmtDate(v.createdAt)}: {v.notes ?? ''} {v.documentUrl && <a className="text-brand underline" href={v.documentUrl} target="_blank" rel="noreferrer">document</a>}</p>)}
                </div>
                <div className="flex flex-wrap gap-2">
                  {i.verificationStatus !== 'VERIFIED' && i.verificationStatus !== 'SUSPENDED' && <Button size="sm" onClick={() => act(i.id, 'verify')}>Verify</Button>}
                  {i.verificationStatus === 'PENDING' && <Button size="sm" variant="outline" onClick={() => act(i.id, 'reject')}>Reject</Button>}
                  {i.verificationStatus !== 'SUSPENDED' && <Button size="sm" variant="danger" onClick={() => act(i.id, 'suspend')}>Suspend</Button>}
                  {i.verificationStatus === 'SUSPENDED' && <Button size="sm" onClick={() => act(i.id, 'reinstate')}>Reinstate</Button>}
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
