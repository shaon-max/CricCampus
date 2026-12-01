'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button, Card, Field, Input, Select } from '@/components/ui';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useApi } from '@/lib/hooks';
import { useToast } from '@/lib/toast';

interface Inst { id: string; name: string; type: string }
interface InstDetail { departments: { id: string; name: string }[]; hostels: { id: string; name: string }[] }

export default function Register() {
  const router = useRouter();
  const toast = useToast();
  const { refresh } = useAuth();
  const [f, setF] = useState({ fullName: '', username: '', email: '', password: '', phone: '', mode: 'code' as 'code' | 'request' | 'later', inviteCode: '', institutionId: '', departmentId: '', hostelId: '', batch: '', studentId: '', playingRole: 'ALL_ROUNDER', battingStyle: 'RIGHT_HANDED', bowlingStyle: 'MEDIUM' });
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });
  const { data: insts } = useApi<Inst[]>('/institutions');
  const { data: detail } = useApi<InstDetail>(f.mode === 'request' && f.institutionId ? `/institutions/${f.institutionId}` : null, [f.institutionId]);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    setBusy(true);
    try {
      const body: Record<string, string | undefined> = {
        fullName: f.fullName, username: f.username, email: f.email, password: f.password, phone: f.phone || undefined,
        playingRole: f.playingRole, battingStyle: f.battingStyle, bowlingStyle: f.bowlingStyle,
        studentId: f.studentId || undefined, batch: f.batch || undefined,
      };
      if (f.mode === 'code' && f.inviteCode) body.inviteCode = f.inviteCode;
      if (f.mode === 'request' && f.institutionId) Object.assign(body, { institutionId: f.institutionId });
      const r = await api<{ devVerificationUrl?: string }>('/auth/register', { method: 'POST', body });
      await refresh();
      toast('Welcome to CricCampus! Your Cricket ID is ready.');
      if (r.devVerificationUrl) console.info('Email verification link (dev):', r.devVerificationUrl);
      router.push('/me/identity');
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="mx-auto max-w-2xl py-6">
      <Card>
        <h1 className="text-2xl font-black">Create your Cricket ID</h1>
        <p className="mb-6 text-sm text-muted">One permanent identity for your whole campus cricket career. It stays the same if you change institution.</p>
        <form onSubmit={submit} className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Full name"><Input value={f.fullName} onChange={set('fullName')} required minLength={2} /></Field>
            <Field label="Username" hint="Letters, numbers and _"><Input value={f.username} onChange={set('username')} required pattern="[A-Za-z0-9_]{3,30}" /></Field>
            <Field label="Email"><Input type="email" value={f.email} onChange={set('email')} required /></Field>
            <Field label="Phone (optional)"><Input value={f.phone} onChange={set('phone')} placeholder="01XXXXXXXXX" /></Field>
            <Field label="Password" hint="At least 8 characters with a letter and a number" className="sm:col-span-2"><Input type="password" autoComplete="new-password" value={f.password} onChange={set('password')} required minLength={8} /></Field>
          </div>
          <fieldset className="rounded-2xl border border-line p-4">
            <legend className="px-2 text-sm font-bold">Cricket profile</legend>
            <div className="grid gap-4 sm:grid-cols-3">
              <Field label="Playing role"><Select value={f.playingRole} onChange={set('playingRole')}><option value="BATTER">Batter</option><option value="BOWLER">Bowler</option><option value="ALL_ROUNDER">All-rounder</option><option value="WICKETKEEPER">Wicketkeeper</option></Select></Field>
              <Field label="Batting"><Select value={f.battingStyle} onChange={set('battingStyle')}><option value="RIGHT_HANDED">Right-handed</option><option value="LEFT_HANDED">Left-handed</option></Select></Field>
              <Field label="Bowling"><Select value={f.bowlingStyle} onChange={set('bowlingStyle')}><option value="PACE">Pace</option><option value="MEDIUM">Medium</option><option value="SPIN">Spin</option><option value="OTHER">Other</option><option value="NONE">Doesn’t bowl</option></Select></Field>
            </div>
          </fieldset>
          <fieldset className="rounded-2xl border border-line p-4">
            <legend className="px-2 text-sm font-bold">Institution</legend>
            <div className="mb-4 flex flex-wrap gap-2 text-sm">
              {([['code', 'I have an invitation code'], ['request', 'Request to join'], ['later', 'Skip for now']] as const).map(([k, l]) => (
                <button type="button" key={k} onClick={() => setF({ ...f, mode: k })} className={`rounded-xl px-3 py-1.5 font-semibold ${f.mode === k ? 'bg-brand-strong text-white' : 'bg-surface-2'}`}>{l}</button>
              ))}
            </div>
            {f.mode === 'code' && <Field label="Invitation code" hint="Ask your institution admin, hall or club for the code"><Input value={f.inviteCode} onChange={set('inviteCode')} placeholder="e.g. PADMA2026" className="uppercase" /></Field>}
            {f.mode === 'request' && (
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Institution" className="sm:col-span-2"><Select value={f.institutionId} onChange={set('institutionId')} required><option value="">Select…</option>{insts?.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}</Select></Field>
                {detail && detail.departments.length > 0 && <Field label="Department (optional)"><Select value={f.departmentId} onChange={set('departmentId')}><option value="">—</option>{detail.departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</Select></Field>}
                {detail && detail.hostels.length > 0 && <Field label="Hall / hostel (optional)"><Select value={f.hostelId} onChange={set('hostelId')}><option value="">—</option>{detail.hostels.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</Select></Field>}
              </div>
            )}
            {f.mode !== 'later' && (
              <div className="mt-4 grid gap-4 sm:grid-cols-2">
                <Field label="Student ID (optional, private)" hint="Prevents duplicate profiles. Never shown publicly."><Input value={f.studentId} onChange={set('studentId')} /></Field>
                <Field label="Batch / year (optional)"><Input value={f.batch} onChange={set('batch')} placeholder="2023" /></Field>
              </div>
            )}
          </fieldset>
          {err && <p className="text-sm text-danger">{err}</p>}
          <Button type="submit" loading={busy} size="lg" className="w-full">Create account & Cricket ID</Button>
          <p className="text-center text-sm text-muted">Already registered? <Link href="/login" className="text-brand">Log in</Link></p>
        </form>
      </Card>
    </div>
  );
}
