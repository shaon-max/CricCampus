'use client';
import Link from 'next/link';
import { Badge, Card, Empty, PageHeader, RequireLogin, Spinner, Table, Td } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { fmtDate, titleCase } from '@/lib/format';
import { useApi } from '@/lib/hooks';

export default function MyTournaments() {
  const { me, ready } = useAuth();
  const { data } = useApi<{ id: string; name: string; slug: string; status: string; startsOn: string; category: string; team: { name: string }; registrationStatus: string; won: boolean; awards: string[] }[]>(me ? '/me/tournaments' : null, [me?.id]);
  if (ready && !me) return <RequireLogin>{null}</RequireLogin>;
  if (!data) return <Spinner />;
  return (
    <div>
      <PageHeader kicker="Tournament history" title="My tournaments" />
      {data.length ? (
        <Card padded={false}>
          <Table head={['Tournament', 'Team', 'Status', 'Squad', 'Honours']}>
            {data.map((t) => <tr key={t.id}><Td left><Link className="font-semibold hover:text-brand" href={`/tournaments/${t.slug}`}>{t.name}</Link><div className="text-xs text-muted">{titleCase(t.category)} · {fmtDate(t.startsOn)}</div></Td><Td>{t.team.name}</Td><Td><Badge>{titleCase(t.status)}</Badge></Td><Td><Badge tone={t.registrationStatus === 'APPROVED' ? 'green' : 'amber'}>{t.registrationStatus}</Badge></Td><Td>{t.won && '🏆 Champions '}{t.awards.map(titleCase).join(', ')}</Td></tr>)}
          </Table>
        </Card>
      ) : <Empty title="You have not been registered in a tournament yet">Your captain adds you to the tournament squad when registering the team.</Empty>}
    </div>
  );
}
