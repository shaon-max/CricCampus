'use client';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, use, useState } from 'react';
import { Copy, RefreshCcw, Trash2, Upload } from 'lucide-react';
import { uploadImage, UserPicker } from '@/components/cricket';
import { QrImage } from '@/components/share';
import { Badge, Button, Card, ErrorBox, Field, Input, PageHeader, RequireLogin, Select, Spinner, Table, Tabs, Td, TeamLogo, Textarea } from '@/components/ui';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { fmtDateTime, titleCase } from '@/lib/format';
import { useApi } from '@/lib/hooks';
import { useToast } from '@/lib/toast';

type Tab = 'overview' | 'units' | 'requests' | 'members' | 'roles' | 'claims' | 'verification';
interface Detail { id: string; slug: string; name: string; nameBn: string | null; shortName: string | null; logoUrl: string | null; website: string | null; description: string | null; verificationStatus: string; inviteCode?: string; departments: { id: string; name: string }[]; hostels: { id: string; name: string; isHall: boolean }[]; viewer: { isAdmin: boolean } }

function Manage({ id }: { id: string }) {
  const sp = useSearchParams();
  const { me, ready } = useAuth();
  const toast = useToast();
  const [tab, setTab] = useState<Tab>((sp.get('tab') as Tab) ?? 'overview');
  const { data: i, error, reload } = useApi<Detail>(me ? `/institutions/${id}` : null, [me?.id]);
  if (ready && !me) return <RequireLogin>{null}</RequireLogin>;
  if (error) return <ErrorBox error={error} />;
  if (!i) return <Spinner />;
  if (!i.viewer.isAdmin) return <ErrorBox error="You are not an admin of this institution." />;
  const run = async (fn: () => Promise<unknown>, msg: string, after?: () => void) => { try { await fn(); toast(msg); reload(); after?.(); } catch (e) { toast((e as Error).message, 'err'); } };
  const joinUrl = typeof window !== 'undefined' ? `${window.location.origin}/register` : '/register';
  return (
    <div>
      <PageHeader kicker="Institution admin" title={i.name} actions={<><Badge tone={i.verificationStatus === 'VERIFIED' ? 'green' : 'amber'}>{i.verificationStatus}</Badge><Link className="text-sm text-brand" href={`/institutions/${i.slug}`}>Public page →</Link></>} />
      <Tabs className="mb-6 w-fit" value={tab} onChange={setTab} tabs={[{ id: 'overview', label: 'Settings & invites' }, { id: 'units', label: 'Departments & halls' }, { id: 'requests', label: 'Join requests' }, { id: 'members', label: 'Members' }, { id: 'roles', label: 'Roles' }, { id: 'claims', label: 'Identity claims' }, { id: 'verification', label: 'Verification' }]} />
      {tab === 'overview' && (
        <div className="grid gap-6 lg:grid-cols-2">
          <Card title="Invitation code">
            <div className="flex flex-wrap items-center gap-3">
              <code className="rounded-xl bg-surface-2 px-4 py-2 text-2xl font-black tracking-widest">{i.inviteCode}</code>
              <Button size="sm" variant="secondary" onClick={() => { navigator.clipboard.writeText(i.inviteCode ?? ''); toast('Copied'); }}><Copy className="h-4 w-4" /> Copy</Button>
              <Button size="sm" variant="outline" onClick={() => confirm('Old code will stop working. Continue?') && run(() => api(`/institutions/${id}/invite-code/regenerate`, { method: 'POST' }), 'New code generated')}><RefreshCcw className="h-4 w-4" /> Regenerate</Button>
            </div>
            <p className="mt-3 text-sm text-muted">Students enter this code when registering (or from their profile) to join instantly as verified members.</p>
            <div className="mt-3 flex items-center gap-4"><QrImage url={joinUrl} size={120} /><p className="text-xs text-muted">Print this QR with the code on posters for Hall Fest registration desks.</p></div>
          </Card>
          <SettingsCard i={i} onSaved={reload} />
        </div>
      )}
      {tab === 'units' && <Units i={i} run={run} />}
      {tab === 'requests' && <Requests id={id} i={i} />}
      {tab === 'members' && <Members id={id} />}
      {tab === 'roles' && <Roles id={id} />}
      {tab === 'claims' && <Claims id={id} />}
      {tab === 'verification' && <Verification id={id} status={i.verificationStatus} />}
    </div>
  );
}

function SettingsCard({ i, onSaved }: { i: Detail; onSaved: () => void }) {
  const toast = useToast();
  const [f, setF] = useState({ name: i.name, nameBn: i.nameBn ?? '', shortName: i.shortName ?? '', website: i.website ?? '', description: i.description ?? '' });
  return (
    <Card title="Profile">
      <div className="mb-3 flex items-center gap-3">
        <TeamLogo src={i.logoUrl} name={i.shortName ?? i.name} size={56} />
        <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-surface-2 px-3 py-1.5 text-sm font-semibold"><Upload className="h-4 w-4" /> Logo<input type="file" accept="image/*" className="hidden" onChange={async (e) => { if (!e.target.files?.[0]) return; try { await uploadImage(`/institutions/${i.id}/logo`, e.target.files[0]); toast('Logo updated'); onSaved(); } catch (er) { toast((er as Error).message, 'err'); } }} /></label>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Name"><Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
        <Field label="Bangla name"><Input value={f.nameBn} onChange={(e) => setF({ ...f, nameBn: e.target.value })} /></Field>
        <Field label="Short name"><Input value={f.shortName} onChange={(e) => setF({ ...f, shortName: e.target.value })} /></Field>
        <Field label="Website"><Input value={f.website} onChange={(e) => setF({ ...f, website: e.target.value })} /></Field>
        <Field label="About" className="sm:col-span-2"><Textarea value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></Field>
      </div>
      <Button className="mt-3" onClick={async () => { try { await api(`/institutions/${i.id}`, { method: 'PATCH', body: Object.fromEntries(Object.entries(f).filter(([, v]) => v !== '')) }); toast('Saved'); onSaved(); } catch (e) { toast((e as Error).message, 'err'); } }}>Save</Button>
    </Card>
  );
}

function Units({ i, run }: { i: Detail; run: (fn: () => Promise<unknown>, msg: string) => void }) {
  const [dept, setDept] = useState('');
  const [hall, setHall] = useState('');
  const [isHall, setIsHall] = useState(true);
  return (
    <div className="grid gap-6 md:grid-cols-2">
      <Card title="Departments">
        <ul className="mb-3 divide-y divide-line">{i.departments.map((d) => <li key={d.id} className="flex justify-between py-2 text-sm">{d.name}<button className="text-danger" onClick={() => confirm(`Delete ${d.name}?`) && run(() => api(`/departments/${d.id}`, { method: 'DELETE' }), 'Deleted')} aria-label="Delete"><Trash2 className="h-4 w-4" /></button></li>)}</ul>
        <div className="flex gap-2"><Input value={dept} onChange={(e) => setDept(e.target.value)} placeholder="Department name" /><Button disabled={dept.length < 2} onClick={() => { run(() => api(`/institutions/${i.id}/departments`, { method: 'POST', body: { name: dept } }), 'Department added'); setDept(''); }}>Add</Button></div>
      </Card>
      <Card title="Residential halls & hostels">
        <ul className="mb-3 divide-y divide-line">{i.hostels.map((d) => <li key={d.id} className="flex justify-between py-2 text-sm"><span>{d.name} <Badge>{d.isHall ? 'Hall' : 'Hostel'}</Badge></span><button className="text-danger" onClick={() => confirm(`Delete ${d.name}?`) && run(() => api(`/hostels/${d.id}`, { method: 'DELETE' }), 'Deleted')} aria-label="Delete"><Trash2 className="h-4 w-4" /></button></li>)}</ul>
        <div className="flex gap-2"><Input value={hall} onChange={(e) => setHall(e.target.value)} placeholder="Hall / hostel name" /><Select className="w-28" value={isHall ? '1' : '0'} onChange={(e) => setIsHall(e.target.value === '1')}><option value="1">Hall</option><option value="0">Hostel</option></Select><Button disabled={hall.length < 2} onClick={() => { run(() => api(`/institutions/${i.id}/hostels`, { method: 'POST', body: { name: hall, isHall } }), 'Added'); setHall(''); }}>Add</Button></div>
      </Card>
    </div>
  );
}

function Requests({ id, i }: { id: string; i: Detail }) {
  const toast = useToast();
  const { data, reload } = useApi<{ id: string; studentId: string | null; message: string | null; createdAt: string; user: { fullName: string; username: string; email: string; player: { cricketId: string } | null } }[]>(`/institutions/${id}/join-requests`);
  const [pick, setPick] = useState<Record<string, { departmentId?: string; hostelId?: string }>>({});
  if (!data) return <Spinner />;
  return (
    <Card padded={false}>
      {!data.length && <p className="p-5 text-sm text-muted">No pending requests.</p>}
      <ul className="divide-y divide-line">
        {data.map((r) => (
          <li key={r.id} className="grid gap-3 p-4 md:grid-cols-[1fr_auto]">
            <div>
              <div className="font-semibold">{r.user.fullName} <span className="text-xs text-muted">@{r.user.username} · {r.user.email}</span></div>
              <div className="text-xs text-muted">{r.user.player?.cricketId} · Student ID: {r.studentId ?? '—'} · {fmtDateTime(r.createdAt)}</div>
              {r.message && <p className="mt-1 text-sm">“{r.message}”</p>}
              <div className="mt-2 flex flex-wrap gap-2">
                <Select className="w-auto" value={pick[r.id]?.departmentId ?? ''} onChange={(e) => setPick({ ...pick, [r.id]: { ...pick[r.id], departmentId: e.target.value || undefined } })}><option value="">Department…</option>{i.departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</Select>
                <Select className="w-auto" value={pick[r.id]?.hostelId ?? ''} onChange={(e) => setPick({ ...pick, [r.id]: { ...pick[r.id], hostelId: e.target.value || undefined } })}><option value="">Hall…</option>{i.hostels.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</Select>
              </div>
            </div>
            <div className="flex items-start gap-2">
              <Button size="sm" onClick={async () => { try { await api(`/join-requests/${r.id}/approve`, { method: 'POST', body: pick[r.id] ?? {} }); toast('Approved'); reload(); } catch (e) { toast((e as Error).message, 'err'); } }}>Approve</Button>
              <Button size="sm" variant="outline" onClick={async () => { await api(`/join-requests/${r.id}/reject`, { method: 'POST' }); toast('Rejected'); reload(); }}>Reject</Button>
            </div>
          </li>
        ))}
      </ul>
    </Card>
  );
}

function Members({ id }: { id: string }) {
  const [q, setQ] = useState('');
  const { data } = useApi<{ playerId: string; cricketId: string; displayName: string; playingRole: string | null; department?: string; hostel?: string; batch?: string; studentId?: string; isGuest: boolean; verified: boolean; username?: string }[]>(`/institutions/${id}/members${q ? `?q=${encodeURIComponent(q)}` : ''}`, [q]);
  return (
    <Card padded={false}>
      <div className="p-4"><Input placeholder="Search members…" value={q} onChange={(e) => setQ(e.target.value)} /></div>
      {!data ? <Spinner /> : (
        <Table head={['Player', 'Cricket ID', 'Role', 'Dept', 'Hall', 'Batch', 'Student ID', 'Status']} dense>
          {data.map((m) => <tr key={m.playerId}><Td left><Link className="font-semibold hover:text-brand" href={`/players/${m.cricketId}`}>{m.displayName}</Link>{m.username && <span className="ml-1 text-xs text-muted">@{m.username}</span>}</Td><Td className="font-mono text-xs">{m.cricketId}</Td><Td>{titleCase(m.playingRole)}</Td><Td>{m.department ?? '—'}</Td><Td>{m.hostel ?? '—'}</Td><Td>{m.batch ?? '—'}</Td><Td className="font-mono text-xs">{m.studentId ?? '—'}</Td><Td>{m.isGuest ? <Badge tone="blue">Guest</Badge> : m.verified ? <Badge tone="green">Verified</Badge> : <Badge tone="amber">Unverified</Badge>}</Td></tr>)}
        </Table>
      )}
      <AddGuest institutionId={id} />
    </Card>
  );
}

function AddGuest({ institutionId }: { institutionId: string }) {
  const toast = useToast();
  const [name, setName] = useState('');
  const [role, setRole] = useState('ALL_ROUNDER');
  return (
    <div className="border-t border-line p-4">
      <p className="mb-2 text-sm font-bold">Add a guest player (no account)</p>
      <p className="mb-2 text-xs text-muted">Guests get a permanent Cricket ID. They can claim the profile later with your approval.</p>
      <div className="flex flex-wrap gap-2"><Input className="max-w-xs" value={name} onChange={(e) => setName(e.target.value)} placeholder="Full name" /><Select className="w-40" value={role} onChange={(e) => setRole(e.target.value)}><option value="BATTER">Batter</option><option value="BOWLER">Bowler</option><option value="ALL_ROUNDER">All-rounder</option><option value="WICKETKEEPER">Wicketkeeper</option></Select><Button disabled={name.length < 2} onClick={async () => { try { const p = await api<{ cricketId: string }>('/players/guest', { method: 'POST', body: { displayName: name, institutionId, playingRole: role } }); toast(`Created ${p.cricketId}`); setName(''); } catch (e) { toast((e as Error).message, 'err'); } }}>Add guest</Button></div>
    </div>
  );
}

function Roles({ id }: { id: string }) {
  const toast = useToast();
  const { data, reload } = useApi<{ id: string; role: string; user: { id: string; username: string; fullName: string } }[]>(`/institutions/${id}/roles`);
  const [role, setRole] = useState('MATCH_SCORER');
  return (
    <Card title="Role assignments">
      <ul className="mb-4 divide-y divide-line">{data?.map((r) => <li key={r.id} className="flex items-center justify-between py-2 text-sm"><span><Badge>{titleCase(r.role)}</Badge> {r.user.fullName} <span className="text-muted">@{r.user.username}</span></span><button className="text-danger" aria-label="Revoke" onClick={async () => { try { await api(`/institutions/${id}/roles/${r.id}`, { method: 'DELETE' }); toast('Revoked'); reload(); } catch (e) { toast((e as Error).message, 'err'); } }}><Trash2 className="h-4 w-4" /></button></li>)}</ul>
      <div className="grid gap-2 sm:grid-cols-[200px_1fr]">
        <Select value={role} onChange={(e) => setRole(e.target.value)}>{['INSTITUTION_ADMIN', 'TOURNAMENT_ORGANIZER', 'MATCH_SCORER', 'COMMENTATOR', 'TEAM_CAPTAIN'].map((r) => <option key={r} value={r}>{titleCase(r)}</option>)}</Select>
        <UserPicker onPick={async (u) => { try { await api(`/institutions/${id}/roles`, { method: 'POST', body: { userId: u.id, role } }); toast(`${u.fullName} is now ${titleCase(role)}`); reload(); } catch (e) { toast((e as Error).message, 'err'); } }} />
      </div>
      <p className="mt-3 text-xs text-muted">Admins manage only this institution. Organisers create tournaments hosted here. Scorers can score this institution’s matches.</p>
    </Card>
  );
}

function Claims({ id }: { id: string }) {
  const toast = useToast();
  const { data, reload } = useApi<{ id: string; method: string; evidence: string | null; createdAt: string; player: { cricketId: string; displayName: string }; claimant?: { fullName: string; username: string; email: string } }[]>(`/institutions/${id}/claims`);
  if (!data) return <Spinner />;
  return (
    <Card padded={false}>
      {!data.length && <p className="p-5 text-sm text-muted">No pending identity claims.</p>}
      <ul className="divide-y divide-line">{data.map((c) => (
        <li key={c.id} className="flex flex-wrap items-center justify-between gap-3 p-4 text-sm">
          <div><b>{c.claimant?.fullName}</b> (@{c.claimant?.username}) claims guest <Link className="text-brand" href={`/players/${c.player.cricketId}`}>{c.player.displayName} · {c.player.cricketId}</Link><div className="text-xs text-muted">{titleCase(c.method)}: {c.evidence}</div></div>
          <div className="flex gap-2"><Button size="sm" onClick={async () => { try { await api(`/claims/${c.id}/approve`, { method: 'POST' }); toast('Claim approved — accounts linked'); reload(); } catch (e) { toast((e as Error).message, 'err'); } }}>Approve</Button><Button size="sm" variant="outline" onClick={async () => { await api(`/claims/${c.id}/reject`, { method: 'POST' }); reload(); }}>Reject</Button></div>
        </li>
      ))}</ul>
    </Card>
  );
}

function Verification({ id, status }: { id: string; status: string }) {
  const toast = useToast();
  const [f, setF] = useState({ documentUrl: '', notes: '' });
  return (
    <Card title={`Verification status: ${status}`}>
      <p className="mb-3 text-sm text-muted">Verified institutions can enter divisional and national competitions and show a verified badge. Provide a link to an official document (e.g. UGC/board listing, letter from the sports office).</p>
      <div className="grid gap-3"><Field label="Document link"><Input value={f.documentUrl} onChange={(e) => setF({ ...f, documentUrl: e.target.value })} /></Field><Field label="Notes for the reviewer"><Textarea value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></Field></div>
      <Button className="mt-3" disabled={status === 'VERIFIED'} onClick={async () => { try { await api(`/institutions/${id}/verification`, { method: 'POST', body: f }); toast('Submitted for review'); } catch (e) { toast((e as Error).message, 'err'); } }}>Submit for verification</Button>
    </Card>
  );
}

export default function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return <Suspense><Manage id={id} /></Suspense>;
}
