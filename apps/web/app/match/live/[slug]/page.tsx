'use client';
import Link from 'next/link';
import { use, useCallback, useEffect, useRef, useState } from 'react';
import { AlertTriangle, Pencil, Settings, Wifi, WifiOff } from 'lucide-react';
import { BallChip } from '@/components/cricket';
import { ShareBar } from '@/components/share';
import { Badge, Card, cx, DemoBadge, ErrorBox, LinkButton, LiveBadge, Spinner, Table, Tabs, Td, TeamLogo } from '@/components/ui';
import { api } from '@/lib/api';
import { fmtDateTime, n, titleCase } from '@/lib/format';
import { useI18n } from '@/lib/i18n';
import { useLiveMatch } from '@/lib/live';

interface BatLine { playerId: string; runs: number; balls: number; fours: number; sixes: number; strikeRate: number | null; name: string }
interface Snapshot {
  status: string;
  result: { type: string; text: string } | null;
  first: { team: string; runs: number; wickets: number; overs: string } | null;
  innings: null | {
    number: number; runs: number; battingTeamId: string; battingTeam: string; bowlingTeam: string; score: string; overs: string; runRate: number | null; target: number | null; runsNeeded: number | null;
    ballsRemaining: number | null; requiredRunRate: number | null; extras: Record<string, number>; striker: BatLine | null; nonStriker: BatLine | null;
    bowler: { name: string; overs: string; runs: number; wickets: number; maidens: number; economy: number | null } | null;
    partnership: { runs: number; balls: number; batter1: string; batter2: string } | null; recentBalls: { label: string; wicket: boolean; eventIndex: number }[];
    lastOver: { overNumber: number; bowler: string; runs: number; wickets: number; balls: string[] } | null; freeHit: boolean;
  };
}
interface Card_ {
  number: number; battingTeam: string; bowlingTeam: string; runs: number; wickets: number; overs: string; runRate: number | null; target: number | null; endReason: string | null;
  extras: { wides: number; noBalls: number; byes: number; legByes: number; penalties: number; total: number };
  batting: { playerId: string; name: string; runs: number; balls: number; fours: number; sixes: number; strikeRate: number | null; dismissal: string; onStrike: boolean; atCrease: boolean }[];
  yetToBat: { playerId: string; name: string }[];
  bowling: { playerId: string; name: string; overs: string; maidens: number; runs: number; wickets: number; economy: number | null; wides: number; noBalls: number; bowling: boolean }[];
  fallOfWickets: { wicketNumber: number; runs: number; overs: string; name: string }[];
  partnerships: { forWicket: number; runs: number; balls: number; batter1: string; batter2: string; batter1Runs: number; batter2Runs: number }[];
}
interface View {
  match: { id: string; publicSlug: string; status: string; verificationStatus: string; scheduledAt: string; venue: string | null; oversPerInnings: number; tossWinnerTeamId: string | null; tossDecision: string | null; resultText: string | null; isDemo: boolean; matchType: string | null; teamA: { id: string; name: string; logoUrl: string | null }; teamB: { id: string; name: string; logoUrl: string | null }; institution: { name: string; slug: string }; tournament: { name: string; slug: string } | null };
  version: number; snapshot: Snapshot; cards: Card_[];
  squads: { teamId: string; playerId: string; name: string; isPlayingXI: boolean; isCaptain: boolean; isWicketkeeper: boolean; cricketId: string | null }[];
  permissions: { canManage: boolean; canScore: boolean; canComment: boolean; canFinalize: boolean };
}
interface Feed { balls: { kind: 'BALL'; seq: number; innings: number; over: number; ball: number; label: string; wicket: boolean; boundary: boolean; en: string; bn: string }[]; notes: { kind: 'NOTE'; id: string; seq: number | null; text: string; textBn: string | null; author: string; createdAt: string }[] }

type Tab = 'live' | 'scorecard' | 'squads' | 'info';

export default function MatchPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = use(params);
  const { t, lang } = useI18n();
  const [view, setView] = useState<View | null>(null);
  const [feed, setFeed] = useState<Feed | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>('live');
  const [inn, setInn] = useState(0);
  const [newIdx, setNewIdx] = useState<number | null>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const loadFull = useCallback(async () => {
    try {
      const [v, f] = await Promise.all([api<View>(`/public/matches/${slug}`), api<Feed>(`/public/matches/${slug}/commentary`)]);
      setView(v);
      setFeed(f);
      setInn((i) => (v.cards.length && i >= v.cards.length ? v.cards.length - 1 : i));
    } catch (e) {
      setErr((e as Error).message);
    }
  }, [slug]);
  useEffect(() => {
    void loadFull();
  }, [loadFull]);

  const live = useLiveMatch<Snapshot>(
    slug,
    (u) => {
      setView((v) => (v ? { ...v, snapshot: u.snapshot, version: u.version, match: { ...v.match, status: u.status } } : v));
      if (u.lastBall) setNewIdx(u.lastBall.index);
      // debounce the heavier scorecard + commentary refresh
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => void loadFull(), 1200);
    },
    () => void loadFull(),
  );
  useEffect(() => {
    if (view) live.setVersion(view.version);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view?.version]);

  if (err) return <ErrorBox error={err} retry={loadFull} />;
  if (!view) return <Spinner />;
  const { match: m, snapshot: s } = view;
  const i = s.innings;
  const isLive = m.status === 'LIVE' || m.status === 'INNINGS_BREAK';
  const tossTeam = m.tossWinnerTeamId === m.teamA.id ? m.teamA.name : m.tossWinnerTeamId === m.teamB.id ? m.teamB.name : null;
  const statusLine = s.result
    ? s.result.text
    : i && i.target !== null
      ? `${i.battingTeam} ${t('match.need')} ${i.runsNeeded} ${t('match.from')} ${i.ballsRemaining} balls`
      : m.status === 'INNINGS_BREAK'
        ? `Innings break · ${i?.bowlingTeam} need ${(i?.runs ?? 0) + 1} to win`
        : tossTeam
          ? `${tossTeam} won the toss and chose to ${m.tossDecision === 'BAT' ? 'bat' : 'bowl'}`
          : m.status === 'UPCOMING'
            ? `Starts ${fmtDateTime(m.scheduledAt)}`
            : titleCase(m.status);
  const shareText = i ? `🏏 ${i.battingTeam} ${i.score} (${i.overs} ov)${i.target ? ` — target ${i.target}` : ''}${s.result ? ` · ${s.result.text}` : ''} · ${m.teamA.name} vs ${m.teamB.name}` : `🏏 ${m.teamA.name} vs ${m.teamB.name}`;
  const recent = i?.recentBalls ?? [];
  const feedItems = feed ? [...feed.notes.map((x) => ({ ...x, sortKey: (x.seq ?? 1e9) + 0.5 })), ...feed.balls.map((b) => ({ ...b, sortKey: b.seq }))].sort((a, b) => b.sortKey - a.sortKey) : [];

  return (
    <div className="mx-auto max-w-5xl">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-sm">
        <div className="flex flex-wrap items-center gap-2 text-muted">
          {m.tournament ? <Link className="font-semibold hover:text-brand" href={`/tournaments/${m.tournament.slug}`}>{m.tournament.name}</Link> : <Link className="font-semibold hover:text-brand" href={`/institutions/${m.institution.slug}`}>{m.institution.name}</Link>}
          <span>·</span><span>{m.oversPerInnings} overs</span>
          {m.isDemo && <DemoBadge />}
          {m.verificationStatus === 'FINALIZED' && <Badge tone="green">Verified result</Badge>}
          {m.verificationStatus === 'SUBMITTED' && <Badge tone="amber">Awaiting verification</Badge>}
          {m.verificationStatus === 'DISPUTED' && <Badge tone="red">Under review</Badge>}
        </div>
        <div className="flex items-center gap-2">
          <span className={cx('flex items-center gap-1 text-xs font-semibold', live.state === 'live' ? 'text-brand' : 'text-amber-500')} title="Real-time connection">
            {live.state === 'live' ? <Wifi className="h-3.5 w-3.5" /> : <WifiOff className="h-3.5 w-3.5" />}
            {live.state === 'live' ? 'Real-time' : live.state === 'offline-polling' ? 'Offline – polling' : 'Connecting…'}
          </span>
          {view.permissions.canScore && m.verificationStatus !== 'FINALIZED' && m.status !== 'CANCELLED' && <LinkButton size="sm" href={`/matches/${m.id}/score`}><Pencil className="h-3.5 w-3.5" /> Score</LinkButton>}
          {view.permissions.canManage && <LinkButton size="sm" variant="secondary" href={`/matches/${m.id}/setup`}><Settings className="h-3.5 w-3.5" /> Manage</LinkButton>}
        </div>
      </div>

      {/* Scoreboard card (exportable as image) */}
      <div ref={cardRef} className="overflow-hidden rounded-3xl border border-line bg-gradient-to-br from-[#0b1530] via-[#0e1f3f] to-[#06291b] p-5 text-white shadow-xl sm:p-7">
        <div className="flex items-center justify-between text-xs font-bold uppercase tracking-widest text-white/60">
          <span>{m.venue ?? 'CricCampus'}</span>
          {isLive ? <LiveBadge /> : <span>{titleCase(m.status)}</span>}
        </div>
        <div className="mt-4 grid grid-cols-[1fr_auto_1fr] items-center gap-3">
          {[m.teamA, m.teamB].map((team, idx) => {
            const c = view.cards.find((x) => x.battingTeam === team.name);
            const batting = i?.battingTeam === team.name && isLive;
            return (
              <div key={team.id} className={cx('flex min-w-0 items-center gap-3', idx === 1 && 'order-3 flex-row-reverse text-right')}>
                <div className="hidden shrink-0 sm:block"><TeamLogo src={team.logoUrl} name={team.name} size={48} /></div>
                <div className="min-w-0">
                  <div className={cx('truncate text-sm font-bold sm:text-base', batting && 'text-emerald-300')}>{team.name}</div>
                  {c && <div className="tabular text-2xl font-black sm:text-4xl">{c.runs}/{c.wickets}<span className="ml-1 text-sm font-semibold text-white/60">({c.overs})</span></div>}
                </div>
              </div>
            );
          })}
          <div className="order-2 text-center text-xs font-black text-white/40">VS</div>
        </div>
        <p className="mt-4 text-center text-sm font-semibold text-amber-300">{statusLine}</p>
        {i && isLive && (
          <div className="mt-4 grid grid-cols-3 gap-2 text-center text-xs">
            <div className="rounded-xl bg-white/5 py-2"><div className="text-white/60">{t('match.crr')}</div><div className="tabular text-lg font-bold">{n(i.runRate)}</div></div>
            <div className="rounded-xl bg-white/5 py-2"><div className="text-white/60">{i.target ? t('match.target') : t('match.partnership')}</div><div className="tabular text-lg font-bold">{i.target ?? (i.partnership ? `${i.partnership.runs} (${i.partnership.balls})` : '—')}</div></div>
            <div className="rounded-xl bg-white/5 py-2"><div className="text-white/60">{t('match.rrr')}</div><div className="tabular text-lg font-bold">{n(i.requiredRunRate)}</div></div>
          </div>
        )}
        <div className="mt-3 text-center text-[10px] uppercase tracking-widest text-white/40">criccampus · {m.teamA.name} vs {m.teamB.name}</div>
      </div>

      <div className="mt-3"><ShareBar path={`/match/live/${m.publicSlug}`} text={shareText} cardRef={cardRef} matchSlug={m.publicSlug} fileName={`score-${m.publicSlug}`} /></div>

      {i && isLive && (
        <div className="mt-4 grid gap-4 md:grid-cols-[1.4fr_1fr]">
          <Card padded={false}>
            <Table head={['Batter', 'R', 'B', '4s', '6s', 'SR']} dense>
              {[i.striker, i.nonStriker].filter(Boolean).map((b, k) => (
                <tr key={b!.playerId}><Td left className="font-semibold">{b!.name}{k === 0 && <span className="ml-1 text-brand">*</span>}</Td><Td className="font-bold">{b!.runs}</Td><Td>{b!.balls}</Td><Td>{b!.fours}</Td><Td>{b!.sixes}</Td><Td>{n(b!.strikeRate, 1)}</Td></tr>
              ))}
            </Table>
            {i.bowler && (
              <Table head={['Bowler', 'O', 'M', 'R', 'W', 'Econ']} dense className="border-t border-line">
                <tr><Td left className="font-semibold">{i.bowler.name}</Td><Td>{i.bowler.overs}</Td><Td>{i.bowler.maidens}</Td><Td>{i.bowler.runs}</Td><Td className="font-bold">{i.bowler.wickets}</Td><Td>{n(i.bowler.economy)}</Td></tr>
              </Table>
            )}
            {i.freeHit && <div className="border-t border-line px-3 py-2 text-xs font-bold text-amber-500">FREE HIT next ball</div>}
          </Card>
          <Card>
            <div className="text-xs font-bold uppercase tracking-wider text-muted">{t('match.recent')}</div>
            <div className="scroll-thin mt-2 flex gap-1.5 overflow-x-auto pb-1">{recent.map((b) => <BallChip key={b.eventIndex} label={b.label} isNew={b.eventIndex === newIdx} />)}</div>
            {i.partnership && <p className="mt-3 text-sm"><span className="text-muted">{t('match.partnership')}:</span> <b>{i.partnership.runs}</b> ({i.partnership.balls}) · {i.partnership.batter1} & {i.partnership.batter2}</p>}
            {i.lastOver && <p className="mt-1 text-sm"><span className="text-muted">{t('match.lastOver')} ({i.lastOver.overNumber + 1}):</span> {i.lastOver.runs} runs{i.lastOver.wickets ? `, ${i.lastOver.wickets} wkt` : ''} · {i.lastOver.bowler}</p>}
          </Card>
        </div>
      )}

      <Tabs className="mt-6 w-fit" value={tab} onChange={setTab} tabs={[{ id: 'live', label: t('match.commentary') }, { id: 'scorecard', label: t('match.scorecard') }, { id: 'squads', label: t('match.squads') }, { id: 'info', label: t('match.info') }]} />

      <div className="mt-4">
        {tab === 'live' && (
          <Card padded={false}>
            {!feedItems.length && <p className="p-5 text-sm text-muted">Commentary appears here ball by ball.</p>}
            <ul className="divide-y divide-line">
              {feedItems.slice(0, 120).map((x) => x.kind === 'BALL' ? (
                <li key={`b${x.seq}`} className="flex gap-3 px-4 py-3">
                  <div className="w-10 shrink-0 text-right font-mono text-xs text-muted">{x.over}.{x.ball}</div>
                  <BallChip label={x.label} size="sm" />
                  <p className={cx('text-sm', x.wicket && 'font-bold text-danger', x.boundary && 'font-semibold')}>{lang === 'bn' ? x.bn : x.en}</p>
                </li>
              ) : (
                <li key={x.id} className="bg-brand-soft/40 px-4 py-3">
                  <p className="text-sm font-semibold">💬 {lang === 'bn' && x.textBn ? x.textBn : x.text}</p>
                  <p className="text-xs text-muted">@{x.author}</p>
                </li>
              ))}
            </ul>
          </Card>
        )}

        {tab === 'scorecard' && (view.cards.length ? (
          <div>
            <Tabs className="mb-3 w-fit" value={String(inn)} onChange={(v) => setInn(Number(v))} tabs={view.cards.map((c, k) => ({ id: String(k), label: `${c.battingTeam} ${c.runs}/${c.wickets}` }))} />
            {(() => {
              const c = view.cards[Math.min(inn, view.cards.length - 1)];
              return (
                <div className="space-y-4">
                  <Card padded={false} title={`${c.battingTeam} — ${t('match.batting')}`}>
                    <Table head={['Batter', '', 'R', 'B', '4s', '6s', 'SR']}>
                      {c.batting.map((b) => (
                        <tr key={b.playerId}><Td left className="font-semibold">{b.name}{b.onStrike && <span className="text-brand">*</span>}</Td><Td className="text-left text-xs text-muted">{b.dismissal}</Td><Td className="font-bold">{b.runs}</Td><Td>{b.balls}</Td><Td>{b.fours}</Td><Td>{b.sixes}</Td><Td>{n(b.strikeRate, 1)}</Td></tr>
                      ))}
                      <tr><Td left className="text-muted">{t('match.extras')}</Td><Td className="text-left text-xs text-muted">w {c.extras.wides}, nb {c.extras.noBalls}, b {c.extras.byes}, lb {c.extras.legByes}{c.extras.penalties ? `, pen ${c.extras.penalties}` : ''}</Td><Td className="font-bold">{c.extras.total}</Td><Td>{''}</Td><Td>{''}</Td><Td>{''}</Td><Td>{''}</Td></tr>
                      <tr className="bg-surface-2/50"><Td left className="font-bold">{t('match.total')}</Td><Td className="text-left text-xs text-muted">{c.overs} ov · RR {n(c.runRate)}{c.endReason ? ` · ${titleCase(c.endReason)}` : ''}</Td><Td className="text-base font-black">{c.runs}/{c.wickets}</Td><Td>{''}</Td><Td>{''}</Td><Td>{''}</Td><Td>{''}</Td></tr>
                    </Table>
                    {c.yetToBat.length > 0 && <p className="border-t border-line px-4 py-2 text-xs text-muted"><b>{t('match.yetToBat')}:</b> {c.yetToBat.map((y) => y.name).join(', ')}</p>}
                  </Card>
                  <Card padded={false} title={`${c.bowlingTeam} — ${t('match.bowling')}`}>
                    <Table head={['Bowler', 'O', 'M', 'R', 'W', 'Econ', 'Wd', 'Nb']}>
                      {c.bowling.map((b) => <tr key={b.playerId}><Td left className="font-semibold">{b.name}</Td><Td>{b.overs}</Td><Td>{b.maidens}</Td><Td>{b.runs}</Td><Td className="font-bold">{b.wickets}</Td><Td>{n(b.economy)}</Td><Td>{b.wides}</Td><Td>{b.noBalls}</Td></tr>)}
                    </Table>
                  </Card>
                  <div className="grid gap-4 md:grid-cols-2">
                    <Card title={t('match.fow')}>
                      {c.fallOfWickets.length ? <p className="text-sm leading-7">{c.fallOfWickets.map((f) => <span key={f.wicketNumber} className="mr-3 inline-block"><b>{f.runs}-{f.wicketNumber}</b> ({f.name}, {f.overs})</span>)}</p> : <p className="text-sm text-muted">No wickets</p>}
                    </Card>
                    <Card title="Partnerships">
                      <ul className="space-y-2 text-sm">
                        {c.partnerships.map((p, k) => (
                          <li key={k}>
                            <div className="flex justify-between"><span>{p.batter1} & {p.batter2}</span><b>{p.runs} ({p.balls})</b></div>
                            <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-surface-2"><div className="h-full bg-brand" style={{ width: `${Math.min(100, (p.runs / Math.max(1, c.runs)) * 100)}%` }} /></div>
                          </li>
                        ))}
                      </ul>
                    </Card>
                  </div>
                </div>
              );
            })()}
          </div>
        ) : <Card><p className="text-sm text-muted">The scorecard appears once play begins.</p></Card>)}

        {tab === 'squads' && (
          <div className="grid gap-4 md:grid-cols-2">
            {[m.teamA, m.teamB].map((team) => (
              <Card key={team.id} title={team.name}>
                <ul className="space-y-1 text-sm">
                  {view.squads.filter((p) => p.teamId === team.id).map((p) => (
                    <li key={p.playerId} className="flex justify-between">
                      {p.cricketId ? <Link href={`/players/${p.cricketId}`} className="hover:text-brand">{p.name}</Link> : <span>{p.name}</span>}
                      <span className="text-xs text-muted">{p.isCaptain && '(c) '}{p.isWicketkeeper && '(wk) '}{!p.isPlayingXI && 'sub'}</span>
                    </li>
                  ))}
                  {!view.squads.some((p) => p.teamId === team.id) && <li className="text-muted">Squad not announced yet</li>}
                </ul>
              </Card>
            ))}
          </div>
        )}

        {tab === 'info' && (
          <Card>
            <dl className="grid gap-3 text-sm sm:grid-cols-2">
              {[['Date', fmtDateTime(m.scheduledAt)], ['Venue', m.venue ?? '—'], ['Format', `${m.oversPerInnings} overs per side`], [t('match.toss'), tossTeam ? `${tossTeam}, chose to ${m.tossDecision?.toLowerCase()}` : '—'], ['Match type', titleCase(m.matchType)], ['Organiser', m.institution.name], ['Result status', titleCase(m.verificationStatus)], ['Version', `#${view.version} (every ball is audited)`]].map(([k, v]) => (
                <div key={k}><dt className="text-xs font-semibold uppercase text-muted">{k}</dt><dd className="font-medium">{v}</dd></div>
              ))}
            </dl>
            <Link href={`/disputes?match=${m.publicSlug}`} className="mt-4 inline-flex items-center gap-1 text-sm text-danger"><AlertTriangle className="h-4 w-4" /> Report a scoring problem</Link>
          </Card>
        )}
      </div>
    </div>
  );
}
