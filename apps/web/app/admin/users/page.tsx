'use client';
import { useState } from 'react';
import { Badge, Button, Card, Input, PageHeader, Select, Spinner, Table, Td } from '@/components/ui';
import { api } from '@/lib/api';
import { fmtDate, titleCase } from '@/lib/format';
import { useApi, useDebounced } from '@/lib/hooks';
import { useToast } from '@/lib/toast';

interface U { id: string; username: string; email: string; fullName: string; isActive: boolean; createdAt: string; lastLoginAt: string | null; emailVerifiedAt: string | null; roles: { id: string; role: string; institution: { name: string } | null }[]; player: { cricketId: string } | null }

export default function Users() {
  const toast = useToast();
  const [q, setQ] = useState('');
  const dq = useDebounced(q);
  const { data, reload } = useApi<U[]>(`/admin/users?q=${encodeURIComponent(dq)}`, [dq]);
  const run = async (fn: () => Promise<unknown>, msg: string) => { try { await fn(); toast(msg); reload(); } catch (e) { toast((e as Error).message, 'err'); } };
  return (
    <div>
      <PageHeader title="Users & global roles" subtitle="Grant platform-wide roles, revoke roles and disable abusive accounts. Institution-scoped roles are managed by each institution’s admins." />
      <Input className="mb-4 max-w-md" placeholder="Search username, email or name…" value={q} onChange={(e) => setQ(e.target.value)} />
      {!data ? <Spinner /> : (
        <Card padded={false}>
          <Table head={['User', 'Roles', 'Joined', 'Status', 'Actions']}>
            {data.map((u) => (
              <tr key={u.id}>
                <Td left><div className="font-semibold">{u.fullName}</div><div className="text-xs text-muted">@{u.username} · {u.email} · {u.player?.cricketId}</div></Td>
                <Td><div className="flex flex-wrap justify-end gap-1">{u.roles.filter((r) => r.role !== 'PLAYER').map((r) => <button key={r.id} title="Revoke" onClick={() => confirm(`Revoke ${r.role}?`) && run(() => api(`/admin/roles/${r.id}/revoke`, { method: 'POST' }), 'Role revoked')}><Badge tone="blue">{titleCase(r.role)}{r.institution ? ` · ${r.institution.name.slice(0, 18)}` : ''} ×</Badge></button>)}</div></Td>
                <Td className="text-xs">{fmtDate(u.createdAt)}</Td>
                <Td>{u.isActive ? <Badge tone="green">Active</Badge> : <Badge tone="red">Disabled</Badge>}</Td>
                <Td>
                  <div className="flex justify-end gap-2">
                    <Select className="w-36 py-1 text-xs" value="" onChange={(e) => e.target.value && run(() => api(`/admin/users/${u.id}/roles`, { method: 'POST', body: { role: e.target.value } }), 'Role granted')}><option value="">Grant role…</option><option value="SUPER_ADMIN">Super admin</option><option value="TOURNAMENT_ORGANIZER">Organizer (global)</option><option value="MATCH_SCORER">Scorer (global)</option></Select>
                    <Button size="sm" variant={u.isActive ? 'outline' : 'primary'} onClick={() => run(() => api(`/admin/users/${u.id}/${u.isActive ? 'disable' : 'enable'}`, { method: 'POST' }), u.isActive ? 'Disabled' : 'Enabled')}>{u.isActive ? 'Disable' : 'Enable'}</Button>
                  </div>
                </Td>
              </tr>
            ))}
          </Table>
        </Card>
      )}
    </div>
  );
}
