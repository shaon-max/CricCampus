'use client';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { Button, Card, Field, Input } from '@/components/ui';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';

function LoginForm() {
  const router = useRouter();
  const sp = useSearchParams();
  const { refresh } = useAuth();
  const [identifier, setId] = useState('');
  const [password, setPw] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      await api('/auth/login', { method: 'POST', body: { identifier, password } });
      await refresh();
      const next = sp.get('next');
      router.push(next && next.startsWith('/') && !next.startsWith('//') ? next : '/dashboard');
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="mx-auto max-w-md py-8">
      <Card>
        <h1 className="text-2xl font-black">Welcome back</h1>
        <p className="mb-6 text-sm text-muted">Log in with your email or username.</p>
        <form onSubmit={submit} className="space-y-4">
          <Field label="Email or username"><Input autoComplete="username" value={identifier} onChange={(e) => setId(e.target.value)} required /></Field>
          <Field label="Password"><Input type="password" autoComplete="current-password" value={password} onChange={(e) => setPw(e.target.value)} required /></Field>
          {err && <p className="text-sm text-danger">{err}</p>}
          <Button type="submit" loading={busy} className="w-full">Log in</Button>
        </form>
        <div className="mt-4 flex justify-between text-sm">
          <Link href="/forgot-password" className="text-brand">Forgot password?</Link>
          <Link href="/register" className="text-brand">Create account</Link>
        </div>
      </Card>
      <Card className="mt-4">
        <p className="text-xs font-bold uppercase tracking-wider text-muted">Demo accounts (local seed only)</p>
        <ul className="mt-2 space-y-1 font-mono text-xs">
          <li>superadmin@criccampus.test · Admin@1234</li>
          <li>admin.padma@criccampus.test · Demo@1234</li>
          <li>organizer / scorer / player @criccampus.test · Demo@1234</li>
        </ul>
      </Card>
    </div>
  );
}
export default function Page() {
  return <Suspense><LoginForm /></Suspense>;
}
