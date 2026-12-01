'use client';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { Card, Spinner } from '@/components/ui';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';

function V() {
  const token = useSearchParams().get('token');
  const { refresh } = useAuth();
  const [state, setState] = useState<'busy' | 'ok' | string>('busy');
  useEffect(() => {
    if (!token) return setState('Missing token');
    api('/auth/verify-email', { method: 'POST', body: { token } }).then(() => { setState('ok'); void refresh(); }).catch((e) => setState((e as Error).message));
  }, [token, refresh]);
  return (
    <div className="mx-auto max-w-md py-10">
      <Card>
        {state === 'busy' ? <Spinner label="Verifying…" /> : state === 'ok' ? <p>✅ Email verified. <Link href="/dashboard" className="text-brand underline">Go to dashboard</Link></p> : <p className="text-danger">{state}</p>}
      </Card>
    </div>
  );
}
export default function Page() { return <Suspense><V /></Suspense>; }
