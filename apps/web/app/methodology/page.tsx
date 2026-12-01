'use client';
import { Card, PageHeader, Spinner } from '@/components/ui';
import { useApi } from '@/lib/hooks';

export default function Methodology() {
  const { data } = useApi<{ version: number; summary: string[]; config: Record<string, unknown> }>('/rating-methodology');
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader kicker="Transparency" title="How CricCampus ratings & rankings work" subtitle="Ratings are on a 0–100 scale, recalculated whenever a match is finalized or corrected. The formula is versioned and configurable by national admins." />
      {!data ? <Spinner /> : (
        <>
          <Card title={`Active formula · version ${data.version}`}>
            <ol className="list-decimal space-y-2 pl-5 text-sm">{data.summary.map((s) => <li key={s}>{s}</li>)}</ol>
          </Card>
          <Card className="mt-4" title="What it does NOT do">
            <ul className="list-disc space-y-1 pl-5 text-sm">
              <li>It never ranks a player only on total runs or wickets.</li>
              <li>It never uses unverified, cancelled or disputed matches.</li>
              <li>It does not judge technique — insights derived from scorecards are labelled “inferred”.</li>
              <li>Unqualified players (too few matches) receive a provisional rating but no rank.</li>
            </ul>
          </Card>
          <Card className="mt-4" title="Current parameters">
            <pre className="scroll-thin overflow-x-auto rounded-xl bg-surface-2 p-4 text-xs">{JSON.stringify(data.config, null, 2)}</pre>
          </Card>
        </>
      )}
    </div>
  );
}
