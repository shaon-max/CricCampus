'use client';
import Link from 'next/link';
import { useState } from 'react';
import { Badge, Button, Card, Empty, PageHeader, Spinner, Tabs } from '@/components/ui';
import { api } from '@/lib/api';
import { fmtDate, titleCase } from '@/lib/format';
import { useApi } from '@/lib/hooks';
import { useToast } from '@/lib/toast';

export default function TournamentApprovals() {
  const toast = useToast();
  const [status, setStatus] = useState('PENDING_APPROVAL');
  const { data, reload } = useApi<{ id: string; slug: string; name: string; category: string; level: string; format: string; startsOn: string; hostInstitution: { name: string } | null; district: { name: string } | null; division: string | null; organizer: { username: string; fullName: string }; _count: { teams: number; matches: number } }[]>(`/admin/tournaments?status=${status}`, [status]);
  return (
    <div>
      <PageHeader title="Tournament Approval Center" subtitle="Approve district, divisional and national competitions (and any institution event awaiting review). Monitor active tournaments." />
      <Tabs className="mb-4 w-fit" value={status} onChange={setStatus} tabs={['PENDING_APPROVAL', 'REGISTRATION_OPEN', 'ONGOING', 'COMPLETED', 'CANCELLED'].map((s) => ({ id: s, label: titleCase(s) }))} />
      {!data ? <Spinner /> : !data.length ? <Empty title="Nothing here" /> : (
        <div className="space-y-3">
          {data.map((t) => (
            <Card key={t.id}>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <Link href={`/tournaments/${t.slug}`} className="text-lg font-bold hover:text-brand">{t.name}</Link>
                  <p className="text-xs text-muted">{titleCase(t.category)} · {titleCase(t.level)} · {titleCase(t.format)} · {t.hostInstitution?.name ?? t.district?.name ?? (t.division ? titleCase(t.division) : 'National')} · starts {fmtDate(t.startsOn)} · by {t.organizer.fullName} (@{t.organizer.username})</p>
                  <div className="mt-1 flex gap-1"><Badge>{t._count.teams} teams</Badge><Badge>{t._count.matches} matches</Badge></div>
                </div>
                {status === 'PENDING_APPROVAL' && (
                  <div className="flex gap-2">
                    <Button size="sm" onClick={async () => { try { await api(`/tournaments/${t.id}/approve`, { method: 'POST' }); toast('Approved — registration is open'); reload(); } catch (e) { toast((e as Error).message, 'err'); } }}>Approve</Button>
                    <Button size="sm" variant="outline" onClick={async () => { const reason = prompt('What should the organiser change?'); if (!reason) return; await api(`/tournaments/${t.id}/reject`, { method: 'POST', body: { reason } }); toast('Sent back to organiser'); reload(); }}>Request changes</Button>
                  </div>
                )}
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
