'use client';
import Link from 'next/link';
import { use, useCallback, useEffect, useMemo, useState } from 'react';
import { ExternalLink, History, MessageSquarePlus, RotateCcw, Undo2 } from 'lucide-react';
import { BallChip } from '@/components/cricket';
import { Badge, Button, Card, cx, ErrorBox, Field, Input, Modal, RequireLogin, Select, Spinner, Textarea } from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { n } from '@/lib/format';
import { useToast } from '@/lib/toast';

type Ev = Record<string, unknown> & { type: string };
interface P { playerId: string; name: string }
interface ScoringView {
  match: { id: string; publicSlug: string; status: string; verificationStatus: string; teamAId: string; teamBId: string; teamA: string; teamB: string; tossWinnerTeamId: string | null; tossDecision: string | null; oversPerInnings: number; ballsPerOver: number };
  version: number;
  engineStatus: 'NOT_STARTED' | 'LIVE' | 'INNINGS_BREAK' | 'COMPLETED' | 'ABANDONED';
  snapshot: { result: { text: string } | null; innings: null | { score: string; overs: string; runRate: number | null; target: number | null; runsNeeded: number | null; ballsRemaining: number | null; requiredRunRate: number | null; battingTeam: string; bowlingTeam: string; striker: { playerId: string; name: string; runs: number; balls: number } | null; nonStriker: { playerId: string; name: string; runs: number; balls: number } | null; bowler: { playerId: string; name: string; overs: string; runs: number; wickets: number } | null; recentBalls: { label: string; eventIndex: number }[]; freeHit: boolean; partnership: { runs: number; balls: number } | null } };
  squads: Record<string, P[]>;
  keepers: Record<string, string | null>;
  current: null | { inningsNumber: number; battingTeamId: string; bowlingTeamId: string; strikerId: string | null; nonStrikerId: string | null; bowlerId: string | null; lastOverBowlerId: string | null; pendingNewBatter: 'STRIKER' | 'NON_STRIKER' | null; pendingNewOver: boolean; freeHit: boolean; status: string; battedIds: string[]; outIds: string[]; retiredHurtIds: string[]; bowlerOvers: Record<string, number> };
  events: { seq: number; event: Ev; label: string | null; over: number | null; ball: number | null; innings: number | null; text: string }[];
}

const DISMISSALS = [
  ['BOWLED', 'Bowled'], ['CAUGHT', 'Caught'], ['LBW', 'LBW'], ['RUN_OUT', 'Run out'], ['STUMPED', 'Stumped'], ['HIT_WICKET', 'Hit wicket'], ['OBSTRUCTING_THE_FIELD', 'Obstructing the field'], ['HIT_BALL_TWICE', 'Hit the ball twice'],
] as const;

export default function ScoringConsole({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { me, ready } = useAuth();
  const toast = useToast();
  const [v, setV] = useState<ScoringView | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [modal, setModal] = useState<null | 'wicket' | 'extra' | 'edit' | 'history' | 'more' | 'comment'>(null);
  const [extraKind, setExtraKind] = useState<'WIDE' | 'NO_BALL' | 'BYE' | 'LEG_BYE'>('WIDE');
  const [editSeq, setEditSeq] = useState<number | null>(null);

  const load = useCallback(async () => {
    try {
      setV(await api<ScoringView>(`/matches/${id}/scoring`));
      setErr(null);
    } catch (e) {
      setErr((e as Error).message);
    }
  }, [id]);
  useEffect(() => {
    if (ready && me) void load();
  }, [ready, me, load]);

  const send = useCallback(
    async (event: Ev) => {
      if (!v || busy) return;
      setBusy(true);
      try {
        await api(`/matches/${id}/events`, { method: 'POST', body: { event, expectedVersion: v.version } });
        await load();
      } catch (e) {
        const ae = e as ApiError;
        toast(ae.status === 409 ? 'Another scorer updated the match — refreshed.' : ae.message, 'err');
        await load();
      } finally {
        setBusy(false);
      }
    },
    [v, busy, id, load, toast],
  );

  const undo = async () => {
    if (!v || busy || !v.events.length) return;
    if (!confirm(`Undo: "${v.events[v.events.length - 1].text}"?`)) return;
    setBusy(true);
    try {
      await api(`/matches/${id}/undo`, { method: 'POST', body: { expectedVersion: v.version } });
      toast('Last event undone (logged in audit history)');
      await load();
    } catch (e) {
      toast((e as Error).message, 'err');
      await load();
    } finally {
      setBusy(false);
    }
  };

  // keyboard shortcuts: 0-6 runs, w = wicket
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (modal || !v?.current || v.engineStatus !== 'LIVE' || v.current.pendingNewBatter || v.current.pendingNewOver) return;
      if ((e.target as HTMLElement).tagName === 'INPUT' || (e.target as HTMLElement).tagName === 'TEXTAREA') return;
      if (/^[0-6]$/.test(e.key)) void send({ type: 'DELIVERY', ballType: 'LEGAL', batRuns: Number(e.key) });
      if (e.key.toLowerCase() === 'w') setModal('wicket');
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [v, modal, send]);

  if (ready && !me) return <RequireLogin>{null}</RequireLogin>;
  if (err) return <ErrorBox error={err} retry={load} />;
  if (!v) return <Spinner />;
  const c = v.current;
  const sb = v.snapshot.innings;
  const name = (pid: string | null | undefined) => Object.values(v.squads).flat().find((p) => p.playerId === pid)?.name ?? '—';
  const finalized = v.match.verificationStatus === 'FINALIZED' || v.match.verificationStatus === 'SUBMITTED';
  const canBall = v.engineStatus === 'LIVE' && !!c && !c.pendingNewBatter && !c.pendingNewOver && !finalized;

  return (
    <div className="mx-auto max-w-4xl">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="text-xs font-bold uppercase tracking-widest text-brand">Scoring console</div>
          <h1 className="text-xl font-black">{v.match.teamA} vs {v.match.teamB}</h1>
        </div>
        <div className="flex flex-wrap gap-2">
          <Badge tone={v.engineStatus === 'LIVE' ? 'live' : 'neutral'}>{v.engineStatus.replace('_', ' ')}</Badge>
          <Badge>v{v.version}</Badge>
          <Link href={`/match/live/${v.match.publicSlug}`} target="_blank" className="inline-flex items-center gap-1 text-sm text-brand">Public view <ExternalLink className="h-3.5 w-3.5" /></Link>
          <Link href={`/matches/${id}/setup`} className="text-sm text-muted hover:text-ink">Setup</Link>
        </div>
      </div>

      {finalized && <div className="mb-4 rounded-2xl border border-amber-500/40 bg-amber-500/10 p-4 text-sm">This match is <b>{v.match.verificationStatus.toLowerCase()}</b>. Direct scoring is locked; use <b>Edit a past ball</b> to request a correction (requires approval).</div>}

      {/* Score summary */}
      <div className="rounded-3xl bg-navy p-5 text-white">
        {sb ? (
          <>
            <div className="flex items-end justify-between">
              <div>
                <div className="text-sm text-white/60">{sb.battingTeam}</div>
                <div className="tabular text-5xl font-black">{sb.score}<span className="ml-2 text-xl text-white/60">({sb.overs})</span></div>
              </div>
              <div className="text-right text-sm">
                <div>CRR <b className="tabular">{n(sb.runRate)}</b></div>
                {sb.target && <div>Target <b>{sb.target}</b> · need <b>{sb.runsNeeded}</b> off <b>{sb.ballsRemaining}</b></div>}
                {sb.requiredRunRate !== null && <div>RRR <b className="tabular">{n(sb.requiredRunRate)}</b></div>}
              </div>
            </div>
            <div className="mt-4 grid grid-cols-2 gap-2 text-sm">
              <div className={cx('rounded-xl px-3 py-2', 'bg-emerald-500/15 ring-1 ring-emerald-400/40')}>🏏 {sb.striker?.name ?? '—'}* <b className="tabular">{sb.striker ? `${sb.striker.runs} (${sb.striker.balls})` : ''}</b></div>
              <div className="rounded-xl bg-white/5 px-3 py-2">{sb.nonStriker?.name ?? '—'} <b className="tabular">{sb.nonStriker ? `${sb.nonStriker.runs} (${sb.nonStriker.balls})` : ''}</b></div>
              <div className="col-span-2 rounded-xl bg-white/5 px-3 py-2">⚾ {sb.bowler ? `${sb.bowler.name} ${sb.bowler.overs}-${sb.bowler.runs}-${sb.bowler.wickets}` : 'Select bowler'}</div>
            </div>
            <div className="scroll-thin mt-3 flex gap-1.5 overflow-x-auto">{sb.recentBalls.map((b) => <BallChip key={b.eventIndex} label={b.label} />)}</div>
            {sb.freeHit && <div className="mt-2 text-xs font-bold text-amber-300">FREE HIT — only run out / obstructing / hit twice possible</div>}
          </>
        ) : (
          <p className="text-white/70">Match not started.</p>
        )}
        {v.snapshot.result && <p className="mt-3 text-center font-bold text-amber-300">{v.snapshot.result.text}</p>}
      </div>

      {/* Step prompts */}
      <div className="mt-4">
        {!finalized && (v.engineStatus === 'NOT_STARTED' || v.engineStatus === 'INNINGS_BREAK') && <StartInnings v={v} onStart={send} busy={busy} />}
        {!finalized && v.engineStatus === 'LIVE' && c?.pendingNewBatter && <NewBatter v={v} onPick={(pid) => send({ type: 'NEW_BATTER', batterId: pid })} busy={busy} />}
        {!finalized && v.engineStatus === 'LIVE' && c && !c.pendingNewBatter && c.pendingNewOver && <NewOver v={v} onPick={(pid) => send({ type: 'NEW_OVER', bowlerId: pid })} busy={busy} />}
      </div>

      {/* Ball buttons */}
      {canBall && (
        <Card className="mt-4">
          <div className="grid grid-cols-4 gap-2 sm:grid-cols-8">
            {[0, 1, 2, 3, 4, 5, 6].map((r) => (
              <button key={r} disabled={busy} onClick={() => send({ type: 'DELIVERY', ballType: 'LEGAL', batRuns: r })} className={cx('tabular h-16 rounded-2xl text-2xl font-black shadow-sm transition active:scale-95 disabled:opacity-50', r === 4 ? 'bg-brand-strong text-white' : r === 6 ? 'bg-violet-600 text-white' : 'bg-surface-2 hover:brightness-110')}>
                {r === 0 ? '•' : r}
              </button>
            ))}
            <button disabled={busy} onClick={() => setModal('wicket')} className="h-16 rounded-2xl bg-red-600 text-2xl font-black text-white active:scale-95">W</button>
          </div>
          <div className="mt-2 grid grid-cols-4 gap-2">
            {([['WIDE', 'Wide'], ['NO_BALL', 'No ball'], ['BYE', 'Bye'], ['LEG_BYE', 'Leg bye']] as const).map(([k, l]) => (
              <button key={k} disabled={busy} onClick={() => { setExtraKind(k); setModal('extra'); }} className="h-12 rounded-xl bg-amber-500/15 text-sm font-bold text-amber-600 active:scale-95 dark:text-amber-400">{l}</button>
            ))}
          </div>
          <p className="mt-2 text-center text-xs text-muted">Keyboard: 0–6 for runs, W for wicket. Each tap is saved immediately and broadcast live.</p>
        </Card>
      )}

      <div className="mt-4 flex flex-wrap gap-2">
        <Button variant="secondary" onClick={undo} disabled={busy || !v.events.length || finalized}><Undo2 className="h-4 w-4" /> Undo last</Button>
        <Button variant="secondary" onClick={() => setModal('history')} disabled={!v.events.length}><History className="h-4 w-4" /> Edit a past ball</Button>
        <Button variant="secondary" onClick={() => setModal('comment')}><MessageSquarePlus className="h-4 w-4" /> Commentary</Button>
        {v.engineStatus === 'LIVE' && !finalized && <Button variant="secondary" onClick={() => setModal('more')}>More actions…</Button>}
        <Button variant="ghost" onClick={load}><RotateCcw className="h-4 w-4" /> Refresh</Button>
      </div>

      {(v.engineStatus === 'COMPLETED' || v.engineStatus === 'ABANDONED') && !finalized && (
        <Card className="mt-4">
          <p className="text-sm">Match finished. Submit it for verification so it can count towards statistics and rankings.</p>
          <div className="mt-3 flex gap-2">
            <Button onClick={async () => { try { await api(`/matches/${id}/submit`, { method: 'POST' }); toast('Submitted for verification'); await load(); } catch (e) { toast((e as Error).message, 'err'); } }}>Submit for verification</Button>
            <Link href={`/matches/${id}/setup`} className="self-center text-sm text-brand">Finalize (admins) →</Link>
          </div>
        </Card>
      )}

      <WicketModal open={modal === 'wicket'} onClose={() => setModal(null)} v={v} onSubmit={async (e) => { setModal(null); await send(e); }} />
      <ExtraModal open={modal === 'extra'} kind={extraKind} onClose={() => setModal(null)} onSubmit={async (e) => { setModal(null); await send(e); }} />
      <MoreModal open={modal === 'more'} onClose={() => setModal(null)} v={v} onSubmit={async (e) => { setModal(null); await send(e); }} />
      <Modal open={modal === 'history'} onClose={() => setModal(null)} title="Ball-by-ball history" wide>
        <p className="mb-3 text-xs text-muted">Choose a delivery to correct. Everything after it is recalculated. If the correction makes later events impossible, it is rejected. Finalized matches need admin approval.</p>
        <ul className="max-h-[60vh] divide-y divide-line overflow-y-auto">
          {[...v.events].reverse().map((e) => (
            <li key={e.seq} className="flex items-center gap-3 py-2 text-sm">
              <span className="w-14 shrink-0 font-mono text-xs text-muted">#{e.seq}{e.over !== null ? ` ${e.over}.${e.ball}` : ''}</span>
              {e.label && <BallChip label={e.label} size="sm" />}
              <span className="flex-1">{e.text}</span>
              {e.event.type === 'DELIVERY' && <Button size="sm" variant="outline" onClick={() => { setEditSeq(e.seq); setModal('edit'); }}>Edit</Button>}
            </li>
          ))}
        </ul>
      </Modal>
      {editSeq !== null && (
        <EditModal open={modal === 'edit'} v={v} seq={editSeq} onClose={() => setModal(null)} onSaved={async (pending) => { setModal(null); toast(pending ? 'Correction submitted for approval' : 'Ball corrected and scorecard recalculated'); await load(); }} />
      )}
      <CommentModal open={modal === 'comment'} onClose={() => setModal(null)} matchId={id} />
    </div>
  );
}

function StartInnings({ v, onStart, busy }: { v: ScoringView; onStart: (e: Ev) => void; busy: boolean }) {
  const second = v.engineStatus === 'INNINGS_BREAK';
  const firstBat = v.match.tossWinnerTeamId ? (v.match.tossDecision === 'BAT' ? v.match.tossWinnerTeamId : v.match.tossWinnerTeamId === v.match.teamAId ? v.match.teamBId : v.match.teamAId) : v.match.teamAId;
  const prevBat = v.current?.battingTeamId;
  const [bat, setBat] = useState(second && prevBat ? (prevBat === v.match.teamAId ? v.match.teamBId : v.match.teamAId) : firstBat);
  const bowlTeam = bat === v.match.teamAId ? v.match.teamBId : v.match.teamAId;
  const batters = v.squads[bat] ?? [];
  const bowlers = v.squads[bowlTeam] ?? [];
  const [s, setS] = useState(batters[0]?.playerId ?? '');
  const [ns, setNs] = useState(batters[1]?.playerId ?? '');
  const [bw, setBw] = useState(bowlers[bowlers.length - 1]?.playerId ?? '');
  useEffect(() => {
    setS(batters[0]?.playerId ?? '');
    setNs(batters[1]?.playerId ?? '');
    setBw(bowlers[bowlers.length - 1]?.playerId ?? '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bat]);
  if (!v.match.tossWinnerTeamId) return <Card><p className="text-sm">Record the toss and playing XIs first. <Link className="text-brand underline" href={`/matches/${v.match.id}/setup`}>Open match setup</Link></p></Card>;
  if (batters.length < 2 || bowlers.length < 2) return <Card><p className="text-sm">Select the playing XI for both teams first. <Link className="text-brand underline" href={`/matches/${v.match.id}/setup`}>Open match setup</Link></p></Card>;
  return (
    <Card title={second ? 'Start second innings' : 'Start match — first innings'}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Batting team">
          <Select value={bat} onChange={(e) => setBat(e.target.value)} disabled={second}>
            <option value={v.match.teamAId}>{v.match.teamA}</option>
            <option value={v.match.teamBId}>{v.match.teamB}</option>
          </Select>
        </Field>
        <Field label="Opening bowler"><Select value={bw} onChange={(e) => setBw(e.target.value)}>{bowlers.map((p) => <option key={p.playerId} value={p.playerId}>{p.name}</option>)}</Select></Field>
        <Field label="Striker"><Select value={s} onChange={(e) => setS(e.target.value)}>{batters.map((p) => <option key={p.playerId} value={p.playerId}>{p.name}</option>)}</Select></Field>
        <Field label="Non-striker"><Select value={ns} onChange={(e) => setNs(e.target.value)}>{batters.map((p) => <option key={p.playerId} value={p.playerId}>{p.name}</option>)}</Select></Field>
      </div>
      <Button className="mt-4 w-full" size="lg" loading={busy} disabled={s === ns} onClick={() => onStart({ type: 'START_INNINGS', battingTeamId: bat, strikerId: s, nonStrikerId: ns, bowlerId: bw })}>
        {s === ns ? 'Striker and non-striker must differ' : 'Start innings'}
      </Button>
    </Card>
  );
}

function NewBatter({ v, onPick, busy }: { v: ScoringView; onPick: (id: string) => void; busy: boolean }) {
  const c = v.current!;
  const options = (v.squads[c.battingTeamId] ?? []).filter((p) => (!c.battedIds.includes(p.playerId) || c.retiredHurtIds.includes(p.playerId)) && p.playerId !== c.strikerId && p.playerId !== c.nonStrikerId);
  return (
    <Card title={`New batter (${c.pendingNewBatter === 'STRIKER' ? 'on strike' : "at non-striker's end"})`}>
      {options.length ? (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {options.map((p) => <Button key={p.playerId} variant="outline" loading={busy} onClick={() => onPick(p.playerId)}>{p.name}{c.retiredHurtIds.includes(p.playerId) ? ' (returning)' : ''}</Button>)}
        </div>
      ) : <p className="text-sm text-muted">No batters left. Use “More actions → End innings”.</p>}
    </Card>
  );
}

function NewOver({ v, onPick, busy }: { v: ScoringView; onPick: (id: string) => void; busy: boolean }) {
  const c = v.current!;
  const bpo = v.match.ballsPerOver;
  return (
    <Card title="Select bowler for the next over">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {(v.squads[c.bowlingTeamId] ?? []).map((p) => {
          const balls = c.bowlerOvers[p.playerId] ?? 0;
          const prev = p.playerId === c.lastOverBowlerId;
          return (
            <Button key={p.playerId} variant="outline" disabled={prev} loading={busy} onClick={() => onPick(p.playerId)} title={prev ? 'Bowled the previous over' : undefined}>
              {p.name} <span className="text-xs text-muted">{Math.floor(balls / bpo)}.{balls % bpo}</span>
            </Button>
          );
        })}
      </div>
      <p className="mt-2 text-xs text-muted">The previous over’s bowler is disabled. Bowler quotas set in match rules are enforced by the server.</p>
    </Card>
  );
}

function WicketModal({ open, onClose, v, onSubmit }: { open: boolean; onClose: () => void; v: ScoringView; onSubmit: (e: Ev) => void }) {
  const c = v.current;
  const [type, setType] = useState<string>('CAUGHT');
  const [out, setOut] = useState<string>('');
  const [fielder, setFielder] = useState<string>('');
  const [runs, setRuns] = useState(0);
  const [ballType, setBallType] = useState<'LEGAL' | 'WIDE' | 'NO_BALL'>('LEGAL');
  const [crossed, setCrossed] = useState<'auto' | 'yes' | 'no'>('auto');
  useEffect(() => {
    if (open && c) {
      setOut(c.strikerId ?? '');
      setFielder(v.keepers[c.bowlingTeamId] ?? '');
      setRuns(0);
      setBallType('LEGAL');
      setCrossed('auto');
      setType(c.freeHit ? 'RUN_OUT' : 'CAUGHT');
    }
  }, [open, c, v.keepers]);
  if (!c) return null;
  const fielders = v.squads[c.bowlingTeamId] ?? [];
  const needsFielder = ['CAUGHT', 'STUMPED', 'RUN_OUT'].includes(type);
  const canChooseOut = ['RUN_OUT', 'OBSTRUCTING_THE_FIELD'].includes(type);
  const allowsRuns = ['RUN_OUT', 'OBSTRUCTING_THE_FIELD', 'HIT_BALL_TWICE'].includes(type);
  const name = (id: string | null) => (v.squads[c.battingTeamId] ?? []).find((p) => p.playerId === id)?.name ?? '';
  const submit = () => {
    const ev: Ev = { type: 'DELIVERY', ballType, batRuns: ballType === 'WIDE' ? 0 : allowsRuns ? runs : 0, wicket: { type, playerOutId: canChooseOut ? out : c.strikerId, fielderIds: needsFielder && fielder ? [fielder] : [] } };
    if (ballType === 'WIDE' && allowsRuns && runs) ev.extraRuns = runs;
    if (crossed !== 'auto') ev.crossed = crossed === 'yes';
    onSubmit(ev);
  };
  return (
    <Modal open={open} onClose={onClose} title="Wicket">
      <div className="space-y-3">
        <div className="grid grid-cols-2 gap-2">
          {DISMISSALS.map(([k, l]) => (
            <button key={k} disabled={c.freeHit && !['RUN_OUT', 'OBSTRUCTING_THE_FIELD', 'HIT_BALL_TWICE'].includes(k)} onClick={() => setType(k)} className={cx('rounded-xl px-3 py-2 text-sm font-semibold disabled:opacity-30', type === k ? 'bg-red-600 text-white' : 'bg-surface-2')}>{l}</button>
          ))}
        </div>
        {canChooseOut && (
          <Field label="Who is out?">
            <Select value={out} onChange={(e) => setOut(e.target.value)}>
              <option value={c.strikerId ?? ''}>{name(c.strikerId)} (striker)</option>
              <option value={c.nonStrikerId ?? ''}>{name(c.nonStrikerId)} (non-striker)</option>
            </Select>
          </Field>
        )}
        {needsFielder && (
          <Field label={type === 'STUMPED' ? 'Wicketkeeper' : type === 'CAUGHT' ? 'Caught by' : 'Fielder'}>
            <Select value={fielder} onChange={(e) => setFielder(e.target.value)}>
              <option value="">Select…</option>
              {fielders.map((p) => <option key={p.playerId} value={p.playerId}>{p.name}{p.playerId === c.bowlerId ? ' (bowler)' : ''}</option>)}
            </Select>
          </Field>
        )}
        {(type === 'RUN_OUT' || type === 'STUMPED' || type === 'HIT_WICKET' || type === 'OBSTRUCTING_THE_FIELD') && (
          <Field label="Delivery">
            <Select value={ballType} onChange={(e) => setBallType(e.target.value as 'LEGAL')}>
              <option value="LEGAL">Legal delivery</option>
              <option value="WIDE">Wide</option>
              {type === 'RUN_OUT' && <option value="NO_BALL">No ball</option>}
            </Select>
          </Field>
        )}
        {allowsRuns && (
          <div className="grid grid-cols-2 gap-3">
            <Field label="Runs completed before the wicket"><Select value={runs} onChange={(e) => setRuns(Number(e.target.value))}>{[0, 1, 2, 3].map((r) => <option key={r} value={r}>{r}</option>)}</Select></Field>
            <Field label="Batters crossed?" hint="Auto = odd runs"><Select value={crossed} onChange={(e) => setCrossed(e.target.value as 'auto')}><option value="auto">Auto</option><option value="yes">Yes</option><option value="no">No</option></Select></Field>
          </div>
        )}
        <Button variant="danger" className="w-full" size="lg" onClick={submit} disabled={needsFielder && !fielder}>Record wicket</Button>
      </div>
    </Modal>
  );
}

function ExtraModal({ open, kind, onClose, onSubmit }: { open: boolean; kind: 'WIDE' | 'NO_BALL' | 'BYE' | 'LEG_BYE'; onClose: () => void; onSubmit: (e: Ev) => void }) {
  const [nbMode, setNbMode] = useState<'BAT' | 'BYE' | 'LEG_BYE'>('BAT');
  const title = { WIDE: 'Wide', NO_BALL: 'No ball', BYE: 'Byes', LEG_BYE: 'Leg byes' }[kind];
  const make = (r: number): Ev => {
    if (kind === 'WIDE') return { type: 'DELIVERY', ballType: 'WIDE', batRuns: 0, extraRuns: r };
    if (kind === 'NO_BALL') return nbMode === 'BAT' ? { type: 'DELIVERY', ballType: 'NO_BALL', batRuns: r } : { type: 'DELIVERY', ballType: 'NO_BALL', batRuns: 0, extraRuns: r, ...(r ? { extraKind: nbMode } : {}) };
    return { type: 'DELIVERY', ballType: 'LEGAL', batRuns: 0, extraRuns: r, extraKind: kind };
  };
  const options = kind === 'BYE' || kind === 'LEG_BYE' ? [1, 2, 3, 4] : [0, 1, 2, 3, 4, 6];
  return (
    <Modal open={open} onClose={onClose} title={title}>
      {kind === 'NO_BALL' && (
        <div className="mb-3 flex gap-2 text-sm">
          {([['BAT', 'Off the bat'], ['BYE', 'Byes'], ['LEG_BYE', 'Leg byes']] as const).map(([k, l]) => <button key={k} onClick={() => setNbMode(k)} className={cx('rounded-lg px-3 py-1.5 font-semibold', nbMode === k ? 'bg-brand-strong text-white' : 'bg-surface-2')}>{l}</button>)}
        </div>
      )}
      <p className="mb-2 text-sm text-muted">{kind === 'WIDE' ? 'Extra runs run (or 4 for a boundary) on top of the 1-run wide penalty:' : kind === 'NO_BALL' ? 'Runs in addition to the 1-run no-ball penalty (next ball is a free hit):' : 'Runs taken:'}</p>
      <div className="grid grid-cols-3 gap-2">
        {options.filter((r) => !(kind === 'NO_BALL' && nbMode !== 'BAT' && r === 6)).filter((r) => !(kind === 'WIDE' && r === 6)).map((r) => (
          <button key={r} onClick={() => onSubmit(make(r))} className="tabular h-14 rounded-2xl bg-amber-500/15 text-xl font-black text-amber-600 dark:text-amber-400">+{r}</button>
        ))}
      </div>
    </Modal>
  );
}

function MoreModal({ open, onClose, v, onSubmit }: { open: boolean; onClose: () => void; v: ScoringView; onSubmit: (e: Ev) => void }) {
  const c = v.current;
  const [retire, setRetire] = useState('');
  const [kind, setKind] = useState<'RETIRED_HURT' | 'RETIRED_OUT'>('RETIRED_HURT');
  const [pen, setPen] = useState(5);
  const [bowler, setBowler] = useState('');
  if (!c) return null;
  const crease = [c.strikerId, c.nonStrikerId].filter(Boolean) as string[];
  const name = (id: string) => Object.values(v.squads).flat().find((p) => p.playerId === id)?.name ?? id;
  return (
    <Modal open={open} onClose={onClose} title="More scoring actions">
      <div className="space-y-5">
        <div>
          <h4 className="mb-2 text-sm font-bold">Retire a batter</h4>
          <div className="grid grid-cols-2 gap-2">
            <Select value={retire} onChange={(e) => setRetire(e.target.value)}><option value="">Batter…</option>{crease.map((id) => <option key={id} value={id}>{name(id)}</option>)}</Select>
            <Select value={kind} onChange={(e) => setKind(e.target.value as 'RETIRED_HURT')}><option value="RETIRED_HURT">Retired hurt (can return)</option><option value="RETIRED_OUT">Retired out (counts as wicket)</option></Select>
          </div>
          <Button size="sm" className="mt-2" disabled={!retire || !!c.pendingNewBatter} onClick={() => onSubmit({ type: 'RETIRE', batterId: retire, kind })}>Retire</Button>
        </div>
        {!c.pendingNewOver && (
          <div>
            <h4 className="mb-2 text-sm font-bold">Change bowler mid-over (injury / suspension)</h4>
            <Select value={bowler} onChange={(e) => setBowler(e.target.value)}><option value="">Replacement bowler…</option>{(v.squads[c.bowlingTeamId] ?? []).filter((p) => p.playerId !== c.bowlerId && p.playerId !== c.lastOverBowlerId).map((p) => <option key={p.playerId} value={p.playerId}>{p.name}</option>)}</Select>
            <Button size="sm" className="mt-2" disabled={!bowler} onClick={() => onSubmit({ type: 'CHANGE_BOWLER_MID_OVER', bowlerId: bowler })}>Change bowler</Button>
          </div>
        )}
        <div>
          <h4 className="mb-2 text-sm font-bold">Penalty runs to batting side</h4>
          <div className="flex gap-2"><Input type="number" min={1} max={10} value={pen} onChange={(e) => setPen(Number(e.target.value))} className="w-24" /><Button size="sm" onClick={() => onSubmit({ type: 'PENALTY', runs: pen })}>Award</Button></div>
        </div>
        <div className="flex flex-wrap gap-2 border-t border-line pt-4">
          <Button variant="outline" onClick={() => confirm('End this innings now?') && onSubmit({ type: 'END_INNINGS', reason: 'OTHER' })}>End innings</Button>
          <Button variant="outline" onClick={() => confirm('Declare: no batters available?') && onSubmit({ type: 'END_INNINGS', reason: 'NO_BATTERS_AVAILABLE' })}>No batters available</Button>
          <Button variant="danger" onClick={() => confirm('Abandon the match? It will be recorded as no result.') && onSubmit({ type: 'ABANDON_MATCH', reason: 'Abandoned by scorer' })}>Abandon match</Button>
        </div>
      </div>
    </Modal>
  );
}

function EditModal({ open, v, seq, onClose, onSaved }: { open: boolean; v: ScoringView; seq: number; onClose: () => void; onSaved: (pending: boolean) => void }) {
  const original = v.events[seq]?.event ?? { type: 'DELIVERY' };
  const toast = useToast();
  const [ev, setEv] = useState<Ev>(original);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => setEv(original), [seq, original]);
  const w = (ev.wicket as { type: string; playerOutId: string; fielderIds?: string[] } | undefined) ?? null;
  const all = useMemo(() => Object.values(v.squads).flat(), [v.squads]);
  const set = (k: string, val: unknown) => setEv((e) => { const x = { ...e, [k]: val }; if (val === undefined || val === '') delete x[k]; return x; });
  const save = async () => {
    setBusy(true);
    try {
      const r = await api<{ pendingApproval: boolean }>(`/matches/${v.match.id}/events/${seq}`, { method: 'PUT', body: { event: ev, reason, expectedVersion: v.version } });
      onSaved(r.pendingApproval);
    } catch (e) {
      toast((e as Error).message, 'err');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal open={open} onClose={onClose} title={`Correct event #${seq}`}>
      <div className="space-y-3">
        <p className="rounded-xl bg-surface-2 p-2 text-xs text-muted">Original: {v.events[seq]?.text}</p>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Delivery"><Select value={String(ev.ballType)} onChange={(e) => set('ballType', e.target.value)}><option value="LEGAL">Legal</option><option value="WIDE">Wide</option><option value="NO_BALL">No ball</option></Select></Field>
          <Field label="Runs off bat"><Input type="number" min={0} max={7} value={Number(ev.batRuns ?? 0)} onChange={(e) => set('batRuns', Number(e.target.value))} /></Field>
          <Field label="Extra runs (byes / leg-byes / wides run)"><Input type="number" min={0} max={7} value={Number(ev.extraRuns ?? 0)} onChange={(e) => set('extraRuns', Number(e.target.value) || undefined)} /></Field>
          <Field label="Extra kind"><Select value={String(ev.extraKind ?? '')} onChange={(e) => set('extraKind', e.target.value || undefined)}><option value="">—</option><option value="BYE">Bye</option><option value="LEG_BYE">Leg bye</option></Select></Field>
        </div>
        <Field label="Wicket">
          <Select value={w?.type ?? ''} onChange={(e) => set('wicket', e.target.value ? { type: e.target.value, playerOutId: w?.playerOutId ?? all[0]?.playerId, fielderIds: w?.fielderIds ?? [] } : undefined)}>
            <option value="">No wicket</option>
            {DISMISSALS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </Select>
        </Field>
        {w && (
          <div className="grid grid-cols-2 gap-3">
            <Field label="Player out"><Select value={w.playerOutId} onChange={(e) => set('wicket', { ...w, playerOutId: e.target.value })}>{all.map((p) => <option key={p.playerId} value={p.playerId}>{p.name}</option>)}</Select></Field>
            <Field label="Fielder"><Select value={w.fielderIds?.[0] ?? ''} onChange={(e) => set('wicket', { ...w, fielderIds: e.target.value ? [e.target.value] : [] })}><option value="">—</option>{all.map((p) => <option key={p.playerId} value={p.playerId}>{p.name}</option>)}</Select></Field>
          </div>
        )}
        <Field label="Reason for correction (audited)"><Textarea value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Second run was completed" /></Field>
        <Button className="w-full" loading={busy} disabled={reason.trim().length < 3} onClick={save}>Save correction</Button>
      </div>
    </Modal>
  );
}

function CommentModal({ open, onClose, matchId }: { open: boolean; onClose: () => void; matchId: string }) {
  const toast = useToast();
  const [text, setText] = useState('');
  const [textBn, setTextBn] = useState('');
  const quick = ['Excellent boundary through the covers!', 'Massive six over long-on!', 'Important wicket! The batter is bowled!', 'Brilliant catch in the deep!', 'Tight over, pressure building.'];
  const post = async () => {
    try {
      await api(`/matches/${matchId}/commentary`, { method: 'POST', body: { text, textBn: textBn || undefined } });
      toast('Commentary published');
      setText('');
      setTextBn('');
      onClose();
    } catch (e) {
      toast((e as Error).message, 'err');
    }
  };
  return (
    <Modal open={open} onClose={onClose} title="Publish commentary">
      <div className="mb-3 flex flex-wrap gap-2">{quick.map((q) => <button key={q} onClick={() => setText(q)} className="rounded-full bg-surface-2 px-3 py-1 text-xs">{q}</button>)}</div>
      <Field label="English"><Textarea maxLength={280} value={text} onChange={(e) => setText(e.target.value)} /></Field>
      <Field label="বাংলা (optional)" className="mt-3"><Textarea maxLength={280} value={textBn} onChange={(e) => setTextBn(e.target.value)} /></Field>
      <Button className="mt-3 w-full" disabled={!text.trim()} onClick={post}>Publish (linked to the latest ball)</Button>
    </Modal>
  );
}
