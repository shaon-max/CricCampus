'use client';
import Link from 'next/link';
import { Award, Trophy } from 'lucide-react';
import { Card, Empty, PageHeader, RequireLogin, Spinner } from '@/components/ui';
import type { Profile } from '../../players/[cricketId]/page';
import { useAuth } from '@/lib/auth';
import { fmtDate, titleCase } from '@/lib/format';
import { useApi } from '@/lib/hooks';

export default function Achievements() {
  const { me, ready } = useAuth();
  const cid = me?.player?.cricketId;
  const { data } = useApi<Profile>(cid ? `/players/${cid}` : null, [cid]);
  if (ready && !me) return <RequireLogin>{null}</RequireLogin>;
  if (!data) return <Spinner />;
  return (
    <div>
      <PageHeader kicker="Digital awards & badges" title="My achievements" subtitle="Earned automatically from verified matches. Tournament awards are generated when a tournament finishes." />
      <div className="grid gap-4 md:grid-cols-2">
        <Card title="Badges">
          {data.achievements?.length ? <ul className="grid gap-2 sm:grid-cols-2">{data.achievements.map((a) => <li key={a.id} className="flex items-center gap-3 rounded-xl bg-surface-2 p-3"><Award className="h-6 w-6 shrink-0 text-amber-500" /><div><div className="text-sm font-semibold">{a.title}</div><div className="text-xs text-muted">{titleCase(a.code)} · {fmtDate(a.achievedAt)}</div></div></li>)}</ul> : <Empty title="No badges yet">Score a fifty, take three wickets or bowl a maiden in a verified match.</Empty>}
        </Card>
        <Card title="Tournament & match awards">
          {data.awards?.length ? <ul className="space-y-2">{data.awards.map((a) => <li key={a.id} className="flex items-center gap-3 text-sm"><Trophy className="h-5 w-5 text-amber-500" /><span className="flex-1 font-semibold">{titleCase(a.type)}</span>{a.tournament && <Link href={`/tournaments/${a.tournament.slug}`} className="text-xs text-brand">{a.tournament.name}</Link>}</li>)}</ul> : <Empty title="No awards yet" />}
        </Card>
      </div>
    </div>
  );
}
