'use client';
import Link from 'next/link';
import { ArrowDown, ArrowUp, Minus, Search } from 'lucide-react';
import { useState } from 'react';
import { api, qs } from '@/lib/api';
import { fmtDateTime, overs as ov, titleCase } from '@/lib/format';
import { useApi, useDebounced } from '@/lib/hooks';
import { Avatar, Badge, cx, DemoBadge, Input, LiveBadge, Table, Td, TeamLogo } from './ui';

export interface MatchListItem {
  id: string;
  publicSlug: string;
  status: string;
  scheduledAt: string;
  venue: string | null;
  teamAId: string;
  teamBId: string;
  teamANameSnapshot: string;
  teamBNameSnapshot: string;
  resultText: string | null;
  isDemo?: boolean;
  verificationStatus?: string;
  oversPerInnings?: number;
  teamA?: { logoUrl: string | null; shortName: string | null };
  teamB?: { logoUrl: string | null; shortName: string | null };
  tournament?: { name: string; slug: string } | null;
  institution?: { name: string; shortName?: string | null } | null;
  innings: { number: number; battingTeamId: string; runs: number; wickets: number; legalBalls: number; target?: number | null }[];
}

export function BallChip({ label, isNew, size = 'md' }: { label: string; isNew?: boolean; size?: 'sm' | 'md' }) {
  const w = label.includes('W');
  const six = label === '6' || label.startsWith('6');
  const four = label === '4';
  const extra = /wd|nb|b|lb/.test(label) && !w;
  return (
    <span
      className={cx(
        'tabular inline-flex shrink-0 items-center justify-center rounded-full font-bold',
        size === 'sm' ? 'h-6 min-w-6 px-1 text-[10px]' : 'h-8 min-w-8 px-1.5 text-xs',
        w ? 'bg-red-600 text-white' : six ? 'bg-violet-600 text-white' : four ? 'bg-brand-strong text-white' : extra ? 'bg-amber-500/20 text-amber-600 dark:text-amber-400' : label === '0' ? 'bg-surface-2 text-muted' : 'bg-surface-2 text-ink',
        isNew && 'ball-new',
      )}
    >
      {label === '0' ? '•' : label}
    </span>
  );
}

function teamScore(m: MatchListItem, teamId: string) {
  const inn = m.innings.find((i) => i.battingTeamId === teamId);
  return inn ? { s: `${inn.runs}/${inn.wickets}`, o: ov(inn.legalBalls) } : null;
}

export function MatchCard({ m, compact }: { m: MatchListItem; compact?: boolean }) {
  const live = m.status === 'LIVE' || m.status === 'INNINGS_BREAK';
  const rows = [
    { id: m.teamAId, name: m.teamANameSnapshot, logo: m.teamA?.logoUrl },
    { id: m.teamBId, name: m.teamBNameSnapshot, logo: m.teamB?.logoUrl },
  ];
  const batting = live ? m.innings[m.innings.length - 1]?.battingTeamId : null;
  return (
    <Link href={`/match/live/${m.publicSlug}`} className="group block rounded-2xl border border-line bg-surface p-4 transition hover:-translate-y-0.5 hover:border-brand/50 hover:shadow-lg">
      <div className="mb-3 flex items-center justify-between gap-2 text-[11px] font-semibold uppercase tracking-wide text-muted">
        <span className="truncate">{m.tournament?.name ?? (m.institution?.shortName || m.institution?.name) ?? 'Friendly'}</span>
        <span className="flex shrink-0 items-center gap-1">
          {m.isDemo && <DemoBadge />}
          {live ? <LiveBadge /> : m.status === 'UPCOMING' ? <Badge tone="blue">Upcoming</Badge> : m.status === 'COMPLETED' ? <Badge>{m.verificationStatus === 'FINALIZED' ? 'Verified' : 'Result'}</Badge> : <Badge tone="red">{titleCase(m.status)}</Badge>}
        </span>
      </div>
      <div className="space-y-2">
        {rows.map((r) => {
          const sc = teamScore(m, r.id);
          return (
            <div key={r.id} className="flex items-center gap-3">
              <TeamLogo src={r.logo} name={r.name} size={compact ? 28 : 32} />
              <span className={cx('flex-1 truncate text-sm font-semibold', batting === r.id && 'text-brand')}>{r.name}</span>
              {sc && (
                <span className="tabular text-sm font-extrabold">
                  {sc.s} <span className="text-xs font-medium text-muted">({sc.o})</span>
                </span>
              )}
            </div>
          );
        })}
      </div>
      <div className="mt-3 truncate border-t border-line pt-2 text-xs text-muted">
        {m.resultText ?? (m.status === 'UPCOMING' ? `${fmtDateTime(m.scheduledAt)}${m.venue ? ` · ${m.venue}` : ''}` : live ? 'In progress — tap to watch' : titleCase(m.status))}
      </div>
    </Link>
  );
}

export function RankDelta({ rank, previous }: { rank: number; previous: number | null | undefined }) {
  if (!previous) return <span className="text-[10px] font-bold text-sky-500">NEW</span>;
  const d = previous - rank;
  if (d === 0) return <Minus className="h-3 w-3 text-muted" />;
  return d > 0 ? (
    <span className="flex items-center text-[11px] font-bold text-brand"><ArrowUp className="h-3 w-3" />{d}</span>
  ) : (
    <span className="flex items-center text-[11px] font-bold text-danger"><ArrowDown className="h-3 w-3" />{-d}</span>
  );
}

export interface PlayerEntry { rank: number; playerId: string; cricketId: string; name: string; photoUrl: string | null; playingRole: string | null; institution: { name: string; slug: string } | null; value: number; display: string; matches: number; detail: Record<string, unknown>; previousRank?: number | null }

export function PlayerLeaderboard({ entries, valueLabel, showDelta, explain }: { entries: PlayerEntry[]; valueLabel: string; showDelta?: boolean; explain?: (e: PlayerEntry) => void }) {
  return (
    <Table head={['#', 'Player', 'M', 'Runs', 'Wkts', valueLabel]}>
      {entries.map((e) => (
        <tr key={e.playerId} className="hover:bg-surface-2/60">
          <Td left className="w-14">
            <div className="flex items-center gap-1.5">
              <span className={cx('tabular w-6 font-black', e.rank <= 3 ? 'text-brand' : 'text-muted')}>{e.rank}</span>
              {showDelta && <RankDelta rank={e.rank} previous={e.previousRank} />}
            </div>
          </Td>
          <Td left>
            <Link href={`/players/${e.cricketId}`} className="flex items-center gap-3">
              <Avatar src={e.photoUrl} name={e.name} size={34} />
              <div className="min-w-0">
                <div className="truncate font-semibold hover:text-brand">{e.name}</div>
                <div className="truncate text-xs text-muted">{e.institution?.name ?? '—'} · {titleCase(e.playingRole)}</div>
              </div>
            </Link>
          </Td>
          <Td>{e.matches}</Td>
          <Td>{String(e.detail.runs ?? '—')}</Td>
          <Td>{String(e.detail.wickets ?? '—')}</Td>
          <Td>
            <button onClick={() => explain?.(e)} disabled={!explain} className={cx('tabular rounded-lg px-2 py-1 text-base font-extrabold', explain && 'hover:bg-brand-soft hover:text-brand')} title={explain ? 'How was this calculated?' : undefined}>
              {e.display}
            </button>
          </Td>
        </tr>
      ))}
    </Table>
  );
}

export function RatingBreakdown({ b }: { b: Record<string, unknown> }) {
  const row = (k: string, v: unknown, hint: string) => (
    <div className="flex items-start justify-between gap-4 border-b border-line py-2 text-sm last:border-0">
      <div>
        <div className="font-semibold">{k}</div>
        <div className="text-xs text-muted">{hint}</div>
      </div>
      <div className="tabular font-mono font-bold">{v === null || v === undefined ? '—' : String(v)}</div>
    </div>
  );
  return (
    <div>
      {row('Matches in sample', b.sample, 'Finalized matches used')}
      {row('Recency-weighted mean impact', b.rawMean, `Half-life ${b.halfLifeDays} days`)}
      {row('Prior & shrinkage k', `${b.prior} / k=${b.k}`, 'Pulls small samples toward a modest prior')}
      {row('Shrunk mean', b.shrunkMean, '(n·mean + k·prior) / (n + k)')}
      {row('Base rating', b.baseRating, `100·(1 − e^(−x/${b.scale}))`)}
      {row('Consistency', b.consistency, `Blended at ${Math.round(Number(b.consistencyWeight) * 100)}% (needs ≥3 matches)`)}
      <p className="mt-3 text-xs text-muted">{String(b.note ?? '')} · Formula v{String(b.formulaVersion ?? 1)} · <Link className="text-brand underline" href="/methodology">Full methodology</Link></p>
    </div>
  );
}

/** Searchable player picker (by name or Cricket ID). */
export function PlayerPicker({ onPick, institutionId, placeholder = 'Search players by name or Cricket ID…', exclude = [] }: { onPick: (p: { id: string; cricketId: string; displayName: string }) => void; institutionId?: string; placeholder?: string; exclude?: string[] }) {
  const [q, setQ] = useState('');
  const dq = useDebounced(q, 250);
  const { data } = useApi<{ id: string; cricketId: string; displayName: string; photoUrl: string | null; institution: { name: string } | null }[]>(dq.length >= 2 ? `/players${qs({ q: dq, institutionId, take: 10 })}` : null, [dq]);
  return (
    <div className="relative">
      <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-muted" />
      <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder={placeholder} className="pl-9" />
      {dq.length >= 2 && data && (
        <div className="absolute z-20 mt-1 max-h-72 w-full overflow-y-auto rounded-xl border border-line bg-surface shadow-xl">
          {data.filter((p) => !exclude.includes(p.id)).map((p) => (
            <button key={p.id} type="button" onClick={() => { onPick(p); setQ(''); }} className="flex w-full items-center gap-3 px-3 py-2 text-left text-sm hover:bg-surface-2">
              <Avatar src={p.photoUrl} name={p.displayName} size={28} />
              <span className="flex-1 truncate">{p.displayName}<span className="block text-xs text-muted">{p.institution?.name ?? ''}</span></span>
              <span className="font-mono text-xs text-brand">{p.cricketId}</span>
            </button>
          ))}
          {!data.length && <div className="px-3 py-3 text-sm text-muted">No players found</div>}
        </div>
      )}
    </div>
  );
}

/** Searchable user picker (for roles, scorers). */
export function UserPicker({ onPick, placeholder = 'Search users by username, email or name…' }: { onPick: (u: { id: string; username: string; fullName: string }) => void; placeholder?: string }) {
  const [q, setQ] = useState('');
  const dq = useDebounced(q, 250);
  const { data } = useApi<{ id: string; username: string; fullName: string; player: { cricketId: string } | null }[]>(dq.length >= 2 ? `/users/search?q=${encodeURIComponent(dq)}` : null, [dq]);
  return (
    <div className="relative">
      <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-muted" />
      <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder={placeholder} className="pl-9" />
      {dq.length >= 2 && data && (
        <div className="absolute z-20 mt-1 max-h-72 w-full overflow-y-auto rounded-xl border border-line bg-surface shadow-xl">
          {data.map((u) => (
            <button key={u.id} type="button" onClick={() => { onPick(u); setQ(''); }} className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm hover:bg-surface-2">
              <span>{u.fullName} <span className="text-muted">@{u.username}</span></span>
              <span className="font-mono text-xs text-brand">{u.player?.cricketId}</span>
            </button>
          ))}
          {!data.length && <div className="px-3 py-3 text-sm text-muted">No users found</div>}
        </div>
      )}
    </div>
  );
}

export async function uploadImage(path: string, file: File) {
  const fd = new FormData();
  fd.append('file', file);
  return api<{ photoUrl?: string; logoUrl?: string }>(path, { method: 'POST', body: fd });
}

export const CATEGORIES = ['HALL_FEST', 'INTER_HALL', 'INTER_DEPARTMENT', 'INTER_COLLEGE', 'INTER_UNIVERSITY', 'INTER_SCHOOL', 'DISTRICT', 'DIVISIONAL', 'NATIONAL_CHAMPIONSHIP', 'FRIENDLY_LEAGUE'];
export const DIVISIONS = ['BARISHAL', 'CHATTOGRAM', 'DHAKA', 'KHULNA', 'MYMENSINGH', 'RAJSHAHI', 'RANGPUR', 'SYLHET'];
export const INSTITUTION_TYPES = ['UNIVERSITY', 'COLLEGE', 'SCHOOL', 'CLUB', 'COMMUNITY_ORG'];
