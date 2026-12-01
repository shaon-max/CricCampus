'use client';
import Link from 'next/link';
import { use } from 'react';
import { BadgeCheck, ShieldAlert } from 'lucide-react';
import { Avatar, Badge, Card, LinkButton, Spinner } from '@/components/ui';
import { fmtDateTime, titleCase } from '@/lib/format';
import { useApi } from '@/lib/hooks';

interface V { valid: boolean; reason?: string; cricketId?: string; displayName?: string; photoUrl?: string | null; playingRole?: string | null; isVerified?: boolean; isGuest?: boolean; accountLinked?: boolean; institution?: { name: string; slug: string; verified: boolean; membershipVerified: boolean } | null; checkedAt?: string }

export default function Verify({ params }: { params: Promise<{ token: string }> }) {
  const { token } = use(params);
  const { data } = useApi<V>(`/verify/${token}`);
  if (!data) return <Spinner label="Verifying Cricket ID…" />;
  if (!data.valid) {
    return (
      <Card className="mx-auto max-w-md text-center">
        <ShieldAlert className="mx-auto h-12 w-12 text-danger" />
        <h1 className="mt-3 text-xl font-black">Not a valid CricCampus ID</h1>
        <p className="mt-2 text-sm text-muted">{data.reason === 'REVOKED' ? `This QR code was revoked by its owner${data.cricketId ? ` (${data.cricketId})` : ''}. Ask them for their current card.` : 'This QR code is not recognised. The card may be fake.'}</p>
      </Card>
    );
  }
  return (
    <Card className="mx-auto max-w-md text-center">
      <BadgeCheck className="mx-auto h-12 w-12 text-brand" />
      <h1 className="mt-2 text-xl font-black">Genuine CricCampus Cricket ID</h1>
      <div className="mt-5 flex flex-col items-center gap-2">
        <Avatar src={data.photoUrl} name={data.displayName!} size={88} />
        <div className="text-lg font-bold">{data.displayName}</div>
        <div className="font-mono text-brand">{data.cricketId}</div>
        <div className="flex flex-wrap justify-center gap-1">
          {data.isVerified && <Badge tone="green">Identity verified</Badge>}
          {data.isGuest && <Badge tone="blue">Guest profile</Badge>}
          {data.playingRole && <Badge>{titleCase(data.playingRole)}</Badge>}
        </div>
        {data.institution && <p className="text-sm">{data.institution.name} {data.institution.verified ? '✓' : '(unverified institution)'} · membership {data.institution.membershipVerified ? 'confirmed' : 'not confirmed'}</p>}
        <p className="text-xs text-muted">Checked {fmtDateTime(data.checkedAt)}. Compare the photo and name with the person presenting the card.</p>
      </div>
      <LinkButton href={`/players/${data.cricketId}`} className="mt-5">View verified statistics</LinkButton>
      <p className="mt-3 text-xs"><Link href="/" className="text-muted">CricCampus</Link></p>
    </Card>
  );
}
