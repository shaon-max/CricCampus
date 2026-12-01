'use client';
import Link from 'next/link';
import { use, useState } from 'react';
import { Trash2, Upload } from 'lucide-react';
import { MatchCard, PlayerPicker, uploadImage, type MatchListItem } from '@/components/cricket';
import { Badge, Button, Card, DemoBadge, ErrorBox, Input, PageHeader, Select, Spinner, StatCard, Table, Td, TeamLogo } from '@/components/ui';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { titleCase } from '@/lib/format';
import { useApi } from '@/lib/hooks';
import { useToast } from '@/lib/toast';

interface TeamD {
  id: string; name: string; shortName: string | null; logoUrl: string | null; scope: string; isDemo: boolean; institution: { id: string; name: string; slug: string }; department: { name: string } | null; hostel: { name: string } | null;
  members: { id: string; role: string; isSubstitute: boolean; player: { id: string; cricketId: string; displayName: string; photoUrl: string | null; playingRole: string | null; isGuest: boolean; hasAccount: boolean } }[];
  record: { played: number; won: number; lost: number; tied: number; noResult: number; winPct: number | null };
  matches: (MatchListItem & { innings: MatchListItem['innings'] })[];
  viewer: { canManage: boolean };
}

export default function TeamPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { me } = useAuth();
  const toast = useToast();
  const { data: t, error, reload } = useApi<TeamD>(`/teams/${id}`, [id, me?.id]);
  const [inviteId, setInviteId] = useState('');
  if (error) return <ErrorBox error={error} />;
  if (!t) return <Spinner />;
  const run = async (fn: () => Promise<unknown>, msg: string) => { try { await fn(); toast(msg); reload(); } catch (e) { toast((e as Error).message, 'err'); } };
  return (
    <div>
      <div className="mb-6 flex items-center gap-4">
        <TeamLogo src={t.logoUrl} name={t.name} size={72} />
        <div className="flex-1"><PageHeader kicker={<span className="flex gap-2">{titleCase(t.scope)} team {t.isDemo && <DemoBadge />}</span>} title={t.name} subtitle={<Link href={`/institutions/${t.institution.slug}`} className="hover:text-brand">{t.institution.name}{t.hostel ? ` · ${t.hostel.name}` : ''}{t.department ? ` · ${t.department.name}` : ''}</Link>} /></div>
        {t.viewer.canManage && <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-surface-2 px-3 py-2 text-sm font-semibold"><Upload className="h-4 w-4" /> Logo<input type="file" accept="image/*" className="hidden" onChange={(e) => e.target.files?.[0] && run(() => uploadImage(`/teams/${id}/logo`, e.target.files![0]), 'Logo updated')} /></label>}
      </div>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        <StatCard label="Played" value={t.record.played} /><StatCard label="Won" value={t.record.won} /><StatCard label="Lost" value={t.record.lost} /><StatCard label="Tied / NR" value={`${t.record.tied} / ${t.record.noResult}`} /><StatCard label="Win %" value={t.record.winPct ?? '—'} />
      </div>
      <div className="mt-6 grid gap-6 lg:grid-cols-[1.3fr_1fr]">
        <Card title={`Squad (${t.members.length})`} padded={false}>
          <Table head={['Player', 'Role', 'Team role', ...(t.viewer.canManage ? [''] : [])]} dense>
            {t.members.map((m) => (
              <tr key={m.id}>
                <Td left><Link className="font-semibold hover:text-brand" href={`/players/${m.player.cricketId}`}>{m.player.displayName}</Link> {m.player.isGuest && <Badge tone="blue">guest</Badge>} {m.isSubstitute && <Badge>sub</Badge>}</Td>
                <Td>{titleCase(m.player.playingRole)}</Td>
                <Td>{t.viewer.canManage ? <Select className="w-36 py-1 text-xs" value={m.role} onChange={(e) => run(() => api(`/teams/${id}/members/${m.player.id}`, { method: 'PATCH', body: { role: e.target.value } }), 'Role updated')}><option value="CAPTAIN">Captain</option><option value="VICE_CAPTAIN">Vice-captain</option><option value="PLAYER">Player</option></Select> : m.role === 'PLAYER' ? '' : <Badge tone="green">{titleCase(m.role)}</Badge>}</Td>
                {t.viewer.canManage && <Td><div className="flex justify-end gap-2"><button className="text-xs text-muted" onClick={() => run(() => api(`/teams/${id}/members/${m.player.id}`, { method: 'PATCH', body: { isSubstitute: !m.isSubstitute } }), 'Updated')}>{m.isSubstitute ? 'make regular' : 'make sub'}</button><button className="text-danger" aria-label="Remove" onClick={() => confirm(`Remove ${m.player.displayName}?`) && run(() => api(`/teams/${id}/members/${m.player.id}`, { method: 'DELETE' }), 'Removed')}><Trash2 className="h-4 w-4" /></button></div></Td>}
              </tr>
            ))}
          </Table>
          {t.viewer.canManage && (
            <div className="space-y-3 border-t border-line p-4">
              <div><p className="mb-1 text-xs font-bold text-muted">Add a member of {t.institution.name}</p><PlayerPicker institutionId={t.institution.id} exclude={t.members.map((m) => m.player.id)} onPick={(p) => run(() => api(`/teams/${id}/members`, { method: 'POST', body: { playerId: p.id } }), `${p.displayName} added`)} /></div>
              <div><p className="mb-1 text-xs font-bold text-muted">Or invite by Cricket ID (they accept from their account)</p><div className="flex gap-2"><Input value={inviteId} onChange={(e) => setInviteId(e.target.value)} placeholder="CC-BD-2026-000123" /><Button disabled={!inviteId} onClick={() => run(async () => { await api(`/teams/${id}/invitations`, { method: 'POST', body: { cricketId: inviteId } }); setInviteId(''); }, 'Invitation sent')}>Invite</Button></div></div>
              <p className="text-xs text-muted">Need a player without an account? Institution admins can add guest players. <Link className="text-brand" href={`/manage/institutions/${t.institution.id}?tab=members`}>Manage members</Link></p>
            </div>
          )}
        </Card>
        <div>
          <h2 className="mb-3 font-bold">Match record</h2>
          <div className="space-y-3">{t.matches.slice(0, 10).map((m) => <MatchCard key={m.id} m={m} compact />)}{!t.matches.length && <p className="text-sm text-muted">No matches yet.</p>}</div>
          {me && t.members.some((m) => m.player.id === me.player?.id) && !t.viewer.canManage && <Button variant="outline" className="mt-4" onClick={() => confirm('Leave this team?') && run(() => api(`/teams/${id}/members/${me.player!.id}`, { method: 'DELETE' }), 'You left the team')}>Leave team</Button>}
        </div>
      </div>
    </div>
  );
}
