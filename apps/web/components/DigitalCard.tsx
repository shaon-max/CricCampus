'use client';
import { forwardRef } from 'react';
import { BadgeCheck } from 'lucide-react';
import { n, titleCase } from '@/lib/format';

export interface CardPlayer {
  cricketId: string;
  displayName: string;
  photoUrl: string | null;
  playingRole?: string | null;
  battingStyle?: string | null;
  bowlingStyle?: string | null;
  isVerified?: boolean;
  isDemo?: boolean;
  institution?: { name: string } | null;
  department?: string | null;
  hostel?: string | null;
  batch?: string | null;
  career?: { matches: number; runs: number; wickets: number; battingAverage: number | null; strikeRate: number | null; economy: number | null };
  ratings?: Record<string, { rating: number; qualified: boolean }>;
  rankings?: { overall: { rank: number; of: number } | null };
  achievements?: { title: string }[];
}

/** Premium digital Cricket ID card. Rendered as plain DOM so it can be exported to PNG. */
export const DigitalCard = forwardRef<HTMLDivElement, { p: CardPlayer; qrSrc: string }>(function DigitalCard({ p, qrSrc }, ref) {
  const overall = p.ratings?.OVERALL;
  const c = p.career;
  return (
    <div ref={ref} className="relative w-full max-w-[560px] overflow-hidden rounded-3xl p-[1.5px]" style={{ background: 'linear-gradient(135deg,#22c55e,#0ea5e9 45%,#f59e0b)' }}>
      <div className="relative overflow-hidden rounded-[22px] p-5 text-white" style={{ background: 'radial-gradient(120% 120% at 0% 0%, #13305a 0%, #0b1530 55%, #050b19 100%)' }}>
        <div className="pointer-events-none absolute -right-16 -top-16 h-56 w-56 rounded-full border-[18px] border-white/5" />
        <div className="pointer-events-none absolute -bottom-24 left-10 h-56 w-56 rounded-full bg-emerald-500/10 blur-2xl" />
        <div className="relative flex items-center justify-between text-[10px] font-bold uppercase tracking-[0.25em] text-emerald-300">
          <span>CricCampus · Digital Cricket ID</span>
          <span>Bangladesh</span>
        </div>
        <div className="relative mt-4 flex gap-4">
          <div className="shrink-0">
            {p.photoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={p.photoUrl} alt="" className="h-28 w-24 rounded-2xl object-cover ring-2 ring-white/20" crossOrigin="anonymous" />
            ) : (
              <div className="flex h-28 w-24 items-center justify-center rounded-2xl bg-gradient-to-br from-emerald-600 to-emerald-900 text-3xl font-black ring-2 ring-white/20">
                {p.displayName.split(' ').map((w) => w[0]).slice(0, 2).join('')}
              </div>
            )}
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5">
              <h3 className="truncate text-xl font-black leading-tight">{p.displayName}</h3>
              {p.isVerified && <BadgeCheck className="h-5 w-5 shrink-0 text-sky-400" aria-label="Verified" />}
            </div>
            <div className="mt-0.5 font-mono text-sm font-bold tracking-wider text-emerald-300">{p.cricketId}</div>
            <div className="mt-2 space-y-0.5 text-xs text-white/75">
              {p.institution && <div className="truncate">{p.institution.name}</div>}
              {(p.department || p.hostel) && <div className="truncate">{[p.department, p.hostel].filter(Boolean).join(' · ')}</div>}
              {p.batch && <div>Batch {p.batch}</div>}
            </div>
            <div className="mt-2 flex flex-wrap gap-1 text-[10px] font-bold uppercase">
              {p.playingRole && <span className="rounded-full bg-white/10 px-2 py-0.5">{titleCase(p.playingRole)}</span>}
              {p.battingStyle && <span className="rounded-full bg-white/10 px-2 py-0.5">{p.battingStyle === 'LEFT_HANDED' ? 'LHB' : 'RHB'}</span>}
              {p.bowlingStyle && p.bowlingStyle !== 'NONE' && <span className="rounded-full bg-white/10 px-2 py-0.5">{titleCase(p.bowlingStyle)}</span>}
            </div>
          </div>
          <div className="shrink-0 text-center">
            <div className="rounded-2xl bg-white/5 px-3 py-2 ring-1 ring-white/10">
              <div className="text-[9px] font-bold uppercase tracking-widest text-white/60">Rating</div>
              <div className="text-3xl font-black text-amber-300">{overall ? Math.round(overall.rating) : '—'}</div>
              <div className="text-[9px] text-white/60">{overall && !overall.qualified ? 'provisional' : '/100'}</div>
            </div>
            {p.rankings?.overall && <div className="mt-1 text-[10px] font-bold text-emerald-300">National #{p.rankings.overall.rank}</div>}
          </div>
        </div>
        <div className="relative mt-4 grid grid-cols-6 gap-1 rounded-2xl bg-white/5 p-2 text-center ring-1 ring-white/10">
          {[
            ['M', c?.matches], ['Runs', c?.runs], ['Wkts', c?.wickets], ['Avg', n(c?.battingAverage ?? null, 1)], ['SR', n(c?.strikeRate ?? null, 1)], ['Econ', n(c?.economy ?? null, 2)],
          ].map(([k, v]) => (
            <div key={String(k)}>
              <div className="tabular text-sm font-extrabold">{v ?? '—'}</div>
              <div className="text-[9px] font-bold uppercase tracking-wider text-white/55">{k}</div>
            </div>
          ))}
        </div>
        <div className="relative mt-3 flex items-end justify-between gap-3">
          <div className="min-w-0 text-[10px] text-white/60">
            {p.achievements?.slice(0, 2).map((a) => <div key={a.title} className="truncate">🏅 {a.title}</div>)}
            <div className="mt-1">Scan to verify · stats from verified matches only</div>
            {p.isDemo && <div className="mt-1 font-bold text-amber-300">DEMO PROFILE</div>}
          </div>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={qrSrc} alt="Verification QR" className="h-20 w-20 shrink-0 rounded-lg bg-white p-1" crossOrigin="anonymous" />
        </div>
      </div>
    </div>
  );
});
