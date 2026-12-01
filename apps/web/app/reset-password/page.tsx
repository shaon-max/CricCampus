'use client';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { Button, Card, Field, Input } from '@/components/ui';
import { api } from '@/lib/api';

function Form() {
  const token = useSearchParams().get('token') ?? '';
  const [pw, setPw] = useState('');
  const [ok, setOk] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <div className="mx-auto max-w-md py-10">
      <Card>
        <h1 className="text-2xl font-black">Choose a new password</h1>
        {ok ? <p className="mt-4 text-sm">Password updated. All other sessions were signed out. <Link href="/login" className="text-brand underline">Log in</Link></p> : (
          <form className="mt-4 space-y-4" onSubmit={async (e) => {
            e.preventDefault(); setBusy(true); setErr(null);
            try { await api('/auth/reset-password', { method: 'POST', body: { token, password: pw } }); setOk(true); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
          }}>
            <Field label="New password" hint="At least 8 characters with a letter and a number"><Input type="password" value={pw} onChange={(e) => setPw(e.target.value)} required minLength={8} /></Field>
            {!token && <p className="text-sm text-danger">Missing reset token — open the link from your email.</p>}
            {err && <p className="text-sm text-danger">{err}</p>}
            <Button loading={busy} disabled={!token} className="w-full">Update password</Button>
          </form>
        )}
      </Card>
    </div>
  );
}
export default function Page() { return <Suspense><Form /></Suspense>; }
