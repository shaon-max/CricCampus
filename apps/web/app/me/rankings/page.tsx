'use client';
import { LineSeries } from '@/components/charts';
import { Card, Empty, PageHeader, RequireLogin, Spinner, Table, Td } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { fmtDate, titleCase } from '@/lib/format';
import { useApi } from '@/lib/hooks';

export default function RankingHistory() {
  const { me, ready } = useAuth();
  const cid = me?.player?.cricketId;
  const { data } = useApi<{ rankings: { category: { key: string; name: string }; rank: number; value: number; at: string }[]; ratings: { category: string; rating: number; at: string }[] }>(cid ? `/rankings/history/${cid}` : null, [cid]);
  if (ready && !me) return <RequireLogin>{null}</RequireLogin>;
  if (!data) return <Spinner />;
  const cats = ['OVERALL', 'BATTING', 'BOWLING'];
  const byDate = new Map<string, Record<string, number | string>>();
  for (const r of data.ratings.filter((x) => cats.includes(x.category))) {
    const k = fmtDate(r.at);
    byDate.set(k, { ...(byDate.get(k) ?? { date: k }), [r.category]: r.rating });
  }
  return (
    <div>
      <PageHeader kicker="My ranking history" title="Ratings & rankings over time" subtitle="Every rating change is recorded with the match that caused it. Published ranking snapshots are kept permanently." />
      <Card title="Rating progression">{byDate.size ? <LineSeries data={[...byDate.values()]} x="date" lines={cats.map((c) => ({ key: c, name: titleCase(c) }))} height={300} /> : <Empty title="No ratings yet" />}</Card>
      <Card className="mt-4" title="Ranking snapshots" padded={false}>
        {data.rankings.length ? <Table head={['Date', 'Category', 'Rank', 'Value']}>{data.rankings.slice().reverse().map((r, i) => <tr key={i}><Td left>{fmtDate(r.at)}</Td><Td left>{r.category.name}</Td><Td className="font-bold">#{r.rank}</Td><Td>{r.value}</Td></tr>)}</Table> : <p className="p-5 text-sm text-muted">Not yet included in a published national snapshot.</p>}
      </Card>
    </div>
  );
}
