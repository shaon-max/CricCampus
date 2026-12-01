'use client';
import { useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { Radio } from 'lucide-react';
import { MatchCard, type MatchListItem } from '@/components/cricket';
import { Empty, ErrorBox, LinkButton, PageHeader, Spinner, Tabs } from '@/components/ui';
import { useApi } from '@/lib/hooks';
import { useAuth } from '@/lib/auth';
import { useI18n } from '@/lib/i18n';

type Tab = 'live' | 'upcoming' | 'results' | 'mine';
function LiveCenter() {
  const sp = useSearchParams();
  const { me } = useAuth();
  const { t } = useI18n();
  const [tab, setTab] = useState<Tab>((sp.get('tab') as Tab) ?? 'live');
  const path = tab === 'live' ? '/matches?status=LIVE,INNINGS_BREAK' : tab === 'upcoming' ? '/matches?status=UPCOMING' : tab === 'results' ? '/matches?status=COMPLETED,ABANDONED&take=60' : '/matches?mine=1&take=100';
  const { data, loading, error, reload } = useApi<MatchListItem[]>(path, [tab]);
  return (
    <div>
      <PageHeader kicker="Live Match Center" title="Matches" subtitle="Follow any public match live without logging in. Scores update in real time." actions={me && <LinkButton href="/matches/new">+ New match</LinkButton>} />
      <Tabs className="mb-6 w-fit" value={tab} onChange={setTab} tabs={[{ id: 'live', label: <span className="flex items-center gap-1"><Radio className="h-4 w-4 text-red-500" /> {t('common.live')}</span> }, { id: 'upcoming', label: t('common.upcoming') }, { id: 'results', label: t('common.results') }, ...(me ? [{ id: 'mine' as Tab, label: 'My matches' }] : [])]} />
      {loading ? <Spinner /> : error ? <ErrorBox error={error} retry={reload} /> : data && data.length ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{data.map((m) => <MatchCard key={m.id} m={m} />)}</div>
      ) : (
        <Empty title={tab === 'live' ? 'No live matches right now' : 'No matches here yet'}>Check upcoming fixtures or create a match.</Empty>
      )}
    </div>
  );
}
export default function Page() { return <Suspense><LiveCenter /></Suspense>; }
