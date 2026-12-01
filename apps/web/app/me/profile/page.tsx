'use client';
import { useEffect, useState } from 'react';
import { Upload } from 'lucide-react';
import { uploadImage } from '@/components/cricket';
import { Avatar, Badge, Button, Card, Field, Input, PageHeader, RequireLogin, Select, Spinner, Textarea, Toggle } from '@/components/ui';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useApi } from '@/lib/hooks';
import { useToast } from '@/lib/toast';

export default function Profile() {
  const { me, ready, refresh } = useAuth();
  const toast = useToast();
  const p = me?.player;
  const [f, setF] = useState({ fullName: '', phone: '', displayName: '', playingRole: '', battingStyle: '', bowlingStyle: '', bio: '', isPublic: true, showInstitution: true, showDepartment: true, showHostel: false, showBatch: false });
  const [aff, setAff] = useState({ departmentId: '', hostelId: '', batch: '', studentId: '' });
  const [join, setJoin] = useState({ inviteCode: '', institutionId: '', studentId: '' });
  const [pw, setPw] = useState({ currentPassword: '', newPassword: '' });
  useEffect(() => {
    if (!me || !p) return;
    setF({ fullName: me.fullName, phone: me.phone ?? '', displayName: p.displayName, playingRole: p.playingRole ?? '', battingStyle: p.battingStyle ?? '', bowlingStyle: p.bowlingStyle ?? '', bio: p.bio ?? '', isPublic: p.isPublic, ...p.privacy });
    if (p.affiliation) setAff({ departmentId: p.affiliation.departmentId ?? '', hostelId: p.affiliation.hostelId ?? '', batch: p.affiliation.batch ?? '', studentId: p.affiliation.studentId ?? '' });
  }, [me, p]);
  const instId = p?.affiliation?.institutionId;
  const { data: inst } = useApi<{ departments: { id: string; name: string }[]; hostels: { id: string; name: string }[] }>(instId ? `/institutions/${instId}` : null, [instId]);
  const { data: insts } = useApi<{ id: string; name: string }[]>('/institutions');
  if (ready && !me) return <RequireLogin>{null}</RequireLogin>;
  if (!me || !p) return <Spinner />;
  const run = async (fn: () => Promise<unknown>, msg: string) => { try { await fn(); toast(msg); await refresh(); } catch (e) { toast((e as Error).message, 'err'); } };
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader kicker={p.cricketId} title="Profile & privacy" subtitle="Your Cricket ID is permanent. Everything else can be updated here." />
      <Card title="Photo & account">
        <div className="flex items-center gap-4">
          <Avatar src={p.photoUrl} name={me.fullName} size={72} />
          <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-surface-2 px-4 py-2 text-sm font-semibold">
            <Upload className="h-4 w-4" /> Upload photo
            <input type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={(e) => e.target.files?.[0] && run(() => uploadImage('/users/me/avatar', e.target.files![0]), 'Photo updated')} />
          </label>
          <span className="text-xs text-muted">PNG, JPEG or WEBP, max 2 MB</span>
        </div>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <Field label="Full name"><Input value={f.fullName} onChange={(e) => setF({ ...f, fullName: e.target.value })} /></Field>
          <Field label="Phone (private)"><Input value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></Field>
          <Field label="Email (private)"><Input value={me.email} disabled /></Field>
          <div className="pt-6">{me.emailVerified ? <Badge tone="green">Email verified</Badge> : <Button size="sm" variant="outline" onClick={() => run(async () => { const r = await api<{ devVerificationUrl?: string }>('/auth/resend-verification', { method: 'POST' }); if (r.devVerificationUrl) window.open(r.devVerificationUrl.replace(/^https?:\/\/[^/]+/, ''), '_blank'); }, 'Verification email sent')}>Resend verification email</Button>}</div>
        </div>
        <Button className="mt-4" onClick={() => run(() => api('/users/me', { method: 'PATCH', body: { fullName: f.fullName, phone: f.phone || null } }), 'Account saved')}>Save account</Button>
      </Card>
      <Card title="Cricket profile">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Display name"><Input value={f.displayName} onChange={(e) => setF({ ...f, displayName: e.target.value })} /></Field>
          <Field label="Playing role"><Select value={f.playingRole} onChange={(e) => setF({ ...f, playingRole: e.target.value })}><option value="">—</option><option value="BATTER">Batter</option><option value="BOWLER">Bowler</option><option value="ALL_ROUNDER">All-rounder</option><option value="WICKETKEEPER">Wicketkeeper</option></Select></Field>
          <Field label="Batting style"><Select value={f.battingStyle} onChange={(e) => setF({ ...f, battingStyle: e.target.value })}><option value="">—</option><option value="RIGHT_HANDED">Right-handed</option><option value="LEFT_HANDED">Left-handed</option></Select></Field>
          <Field label="Bowling style"><Select value={f.bowlingStyle} onChange={(e) => setF({ ...f, bowlingStyle: e.target.value })}><option value="">—</option><option value="PACE">Pace</option><option value="MEDIUM">Medium</option><option value="SPIN">Spin</option><option value="OTHER">Other</option><option value="NONE">None</option></Select></Field>
          <Field label="Short bio" className="sm:col-span-2"><Textarea maxLength={500} value={f.bio} onChange={(e) => setF({ ...f, bio: e.target.value })} /></Field>
        </div>
        <h3 className="mt-4 text-sm font-bold">Privacy</h3>
        <div className="divide-y divide-line">
          <Toggle label="Public profile (stats visible to everyone)" checked={f.isPublic} onChange={(v) => setF({ ...f, isPublic: v })} />
          <Toggle label="Show institution" checked={f.showInstitution} onChange={(v) => setF({ ...f, showInstitution: v })} />
          <Toggle label="Show department" checked={f.showDepartment} onChange={(v) => setF({ ...f, showDepartment: v })} />
          <Toggle label="Show hall / hostel" checked={f.showHostel} onChange={(v) => setF({ ...f, showHostel: v })} />
          <Toggle label="Show batch" checked={f.showBatch} onChange={(v) => setF({ ...f, showBatch: v })} />
        </div>
        <Button className="mt-4" onClick={() => run(() => api('/players/me', { method: 'PATCH', body: { displayName: f.displayName, playingRole: f.playingRole || null, battingStyle: f.battingStyle || null, bowlingStyle: f.bowlingStyle || null, bio: f.bio || null, isPublic: f.isPublic, showInstitution: f.showInstitution, showDepartment: f.showDepartment, showHostel: f.showHostel, showBatch: f.showBatch } }), 'Cricket profile saved')}>Save cricket profile</Button>
      </Card>
      <Card title="Institution" className="scroll-mt-20">
        <div id="institution" />
        {p.affiliation ? (
          <>
            <p className="mb-3 text-sm"><b>{p.affiliation.institution.name}</b> {p.affiliation.verified ? <Badge tone="green">Verified member</Badge> : <Badge tone="amber">Unverified</Badge>}</p>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Department"><Select value={aff.departmentId} onChange={(e) => setAff({ ...aff, departmentId: e.target.value })}><option value="">—</option>{inst?.departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</Select></Field>
              <Field label="Hall / hostel"><Select value={aff.hostelId} onChange={(e) => setAff({ ...aff, hostelId: e.target.value })}><option value="">—</option>{inst?.hostels.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</Select></Field>
              <Field label="Batch"><Input value={aff.batch} onChange={(e) => setAff({ ...aff, batch: e.target.value })} /></Field>
              <Field label="Student ID (private)"><Input value={aff.studentId} onChange={(e) => setAff({ ...aff, studentId: e.target.value })} /></Field>
            </div>
            <div className="mt-4 flex gap-2">
              <Button onClick={() => run(() => api('/players/me/affiliation', { method: 'PATCH', body: { departmentId: aff.departmentId || null, hostelId: aff.hostelId || null, batch: aff.batch || null, studentId: aff.studentId || null } }), 'Affiliation saved')}>Save</Button>
              <Button variant="outline" onClick={() => confirm('Leave this institution? Your Cricket ID and history stay with you.') && run(() => api('/players/me/leave-institution', { method: 'POST' }), 'Left institution')}>Leave institution</Button>
            </div>
          </>
        ) : (
          <div className="grid gap-6 md:grid-cols-2">
            <div>
              <h3 className="mb-2 text-sm font-bold">Join with invitation code</h3>
              <Input value={join.inviteCode} onChange={(e) => setJoin({ ...join, inviteCode: e.target.value })} placeholder="e.g. PADMA2026" className="uppercase" />
              <Button className="mt-2" disabled={!join.inviteCode} onClick={() => run(() => api('/institutions/join', { method: 'POST', body: { inviteCode: join.inviteCode, studentId: join.studentId || undefined } }), 'Joined institution')}>Join</Button>
            </div>
            <div>
              <h3 className="mb-2 text-sm font-bold">Request to join</h3>
              <Select value={join.institutionId} onChange={(e) => setJoin({ ...join, institutionId: e.target.value })}><option value="">Select institution…</option>{insts?.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}</Select>
              <Input className="mt-2" value={join.studentId} onChange={(e) => setJoin({ ...join, studentId: e.target.value })} placeholder="Student ID (optional)" />
              <Button className="mt-2" disabled={!join.institutionId} onClick={() => run(() => api(`/institutions/${join.institutionId}/join-requests`, { method: 'POST', body: { studentId: join.studentId || undefined } }), 'Request sent to the institution admins')}>Send request</Button>
            </div>
            {me.pendingJoinRequests.length > 0 && <p className="text-sm text-muted md:col-span-2">Pending: {me.pendingJoinRequests.map((r) => r.institution.name).join(', ')}</p>}
          </div>
        )}
      </Card>
      <Card title="Change password">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Current password"><Input type="password" value={pw.currentPassword} onChange={(e) => setPw({ ...pw, currentPassword: e.target.value })} /></Field>
          <Field label="New password"><Input type="password" value={pw.newPassword} onChange={(e) => setPw({ ...pw, newPassword: e.target.value })} /></Field>
        </div>
        <Button className="mt-4" variant="secondary" onClick={() => run(async () => { await api('/auth/change-password', { method: 'POST', body: pw }); setPw({ currentPassword: '', newPassword: '' }); }, 'Password changed')}>Change password</Button>
      </Card>
    </div>
  );
}
