'use client';
import { useState } from 'react';
import { Button, Card, Field, Input } from '@/components/ui';
import { api } from '@/lib/api';

export default function Forgot() {
  const [email, setEmail] = useState('');
  const [done, setDone] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  return (
    <div className="mx-auto max-w-md py-10">
      <Card>
        <h1 className="text-2xl font-black">Reset your password</h1>
        {done !== null ? (
          <div className="mt-4 space-y-2 text-sm">
            <p>If an account exists for that email, a reset link has been sent. It expires in 1 hour.</p>
            {done && <p className="break-all rounded-xl bg-surface-2 p-3 text-xs">Local development (no SMTP configured): <a className="text-brand underline" href={done}>{done}</a></p>}
          </div>
        ) : (
          <form className="mt-4 space-y-4" onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            try {
              const r = await api<{ devResetUrl?: string }>('/auth/forgot-password', { method: 'POST', body: { email } });
              setDone(r.devResetUrl ? r.devResetUrl.replace(/^https?:\/\/[^/]+/, '') : '');
            } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
          }}>
            <Field label="Email"><Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required /></Field>
            {err && <p className="text-sm text-danger">{err}</p>}
            <Button loading={busy} className="w-full">Send reset link</Button>
          </form>
        )}
      </Card>
    </div>
  );
}
