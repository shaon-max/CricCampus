'use client';
import { useRef } from 'react';
import { RefreshCcw } from 'lucide-react';
import { DigitalCard } from '@/components/DigitalCard';
import { ShareBar } from '@/components/share';
import { Button, Card, LinkButton, PageHeader, RequireLogin, Spinner } from '@/components/ui';
import type { Profile } from '../../players/[cricketId]/page';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useApi } from '@/lib/hooks';
import { useToast } from '@/lib/toast';

export default function MyIdentity() {
  const { me, ready } = useAuth();
  const toast = useToast();
  const cardRef = useRef<HTMLDivElement>(null);
  const cid = me?.player?.cricketId;
  const { data: p, reload } = useApi<Profile>(cid ? `/players/${cid}` : null, [cid]);
  const { data: qr, reload: reloadQr } = useApi<{ token: string; verifyUrl: string }>(cid ? '/players/me/qr' : null, [cid]);
  if (ready && !me) return <RequireLogin>{null}</RequireLogin>;
  if (!p || !qr) return <Spinner />;
  return (
    <div>
      <PageHeader kicker="My Cricket Identity" title={p.cricketId} subtitle="Your permanent Cricket ID never changes — even if you move institution, department or hall. Share the card or let organisers scan the QR to verify you." actions={<LinkButton href="/me/profile" variant="secondary">Privacy settings</LinkButton>} />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,560px)_1fr]">
        <div>
          <DigitalCard ref={cardRef} p={p} qrSrc={`/api/players/${p.cricketId}/qr.svg?v=${qr.token.slice(0, 6)}`} />
          <div className="mt-3"><ShareBar path={`/players/${p.cricketId}`} text={`My CricCampus Cricket ID: ${p.cricketId}`} cardRef={cardRef} fileName={`cricket-id-${p.cricketId}`} /></div>
        </div>
        <div className="space-y-4">
          <Card title="Verification QR">
            <p className="text-sm text-muted">The QR opens a verification page showing your photo, name, ID and whether your institution membership is confirmed.</p>
            <p className="mt-2 break-all rounded-xl bg-surface-2 p-2 font-mono text-xs">{qr.verifyUrl}</p>
            <Button variant="outline" className="mt-3" onClick={async () => { if (!confirm('Old printed cards will stop verifying. Continue?')) return; await api('/players/me/qr/regenerate', { method: 'POST' }); toast('New QR issued; old one revoked'); reloadQr(); reload(); }}><RefreshCcw className="h-4 w-4" /> Revoke & regenerate QR</Button>
          </Card>
          <Card title="What is public?">
            <ul className="list-disc space-y-1 pl-5 text-sm">
              <li>Always: name, photo, Cricket ID and verified cricket statistics (if your profile is public).</li>
              <li>Your choice: institution, department, hall and batch.</li>
              <li>Never: email, phone, student ID.</li>
            </ul>
          </Card>
        </div>
      </div>
    </div>
  );
}
