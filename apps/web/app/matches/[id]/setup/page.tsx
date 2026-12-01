'use client';
import Link from 'next/link';
import { use, useEffect, useState } from 'react';
import { CheckCircle2, Pencil, Trash2 } from 'lucide-react';
import { UserPicker } from '@/components/cricket';
import { Badge, Button, Card, cx, ErrorBox, Field, Input, LinkButton, PageHeader, RequireLogin, Select, Spinner, Table, Td, Toggle } from '@/components/ui';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { fmtDateTime, fromLocalInput, titleCase, toLocalInput } from '@/lib/format';
import { useApi } from '@/lib/hooks';
import { useToast } from '@/lib/toast';

interface Member { player: { id: string; cricketId: string; displayName: string; playingRole: string | null } }
interface MatchFull {
  id: string; publicSlug: string; status: string; verificationStatus: string; scheduledAt: string; venue: string | null; oversPerInnings: number; playersPerSide: number; visibility: string; tournamentId: string | null;
  teamAId: string; teamBId: string; teamANameSnapshot: string; teamBNameSnapshot: string; tossWinnerTeamId: string | null; tossDecision: string | null; resultText: string | null; rules: Record<string, unknown>;
  teamA: { id: string; name: string; members: Member[] }; teamB: { id: string; name: string; members: Member[] };
  squads: { teamId: string; playerId: string; isPlayingXI: boolean; battingPosition: number | null; isCaptain: boolean; isWicketkeeper: boolean; displayName: string }[];
  officials: { id: string; role: string; user: { id: string; username: string; fullName: string } }[];
  institution: { id: string; name: string; slug: string }; tournament: { name: string; slug: string } | null;
  permissions: { canManage: boolean; canScore: boolean; canComment: boolean; canFinalize: boolean };
}

export default function Setup({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { me, ready } = useAuth();
  const toast = useToast();
  const { data: m, error, loading, reload } = useApi<MatchFull>(ready && me ? `/matches/${id}` : null, [ready, me]);
  const history = useApi<{ audit: { id: string; action: string; createdAt: string; actor: { username: string } | null; after: unknown }[]; corrections: { id: string; seq: number; reason: string; status: string; createdAt: string; requestedBy: { username: string } }[] }>(m?.permissions.canScore ? `/matches/${id}/history` : null, [m?.permissions.canScore]);
  const act = async (path: string, msg: string, body?: unknown) => {
    try {
      await api(`/matches/${id}/${path}`, { method: 'POST', body });
      toast(msg);
      await reload();
      await history.reload();
    } catch (e) {
      toast((e as Error).message, 'err');
    }
  };
  if (ready && !me) return <RequireLogin>{null}</RequireLogin>;
  if (loading && !m) return <Spinner />;
  if (error) return <ErrorBox error={error} retry={reload} />;
  if (!m) return null;
  const upcoming = m.status === 'UPCOMING';
  return (
    <div>
      <PageHeader
        kicker={m.tournament?.name ?? m.institution.name}
        title={`${m.teamANameSnapshot} vs ${m.teamBNameSnapshot}`}
        subtitle={`${fmtDateTime(m.scheduledAt)} · ${m.venue ?? 'Venue TBA'} · ${m.oversPerInnings} overs`}
        actions={
          <>
            <Badge tone={m.status === 'LIVE' ? 'live' : 'neutral'}>{titleCase(m.status)}</Badge>
            <Badge tone={m.verificationStatus === 'FINALIZED' ? 'green' : 'amber'}>{titleCase(m.verificationStatus)}</Badge>
            {m.permissions.canScore && <LinkButton href={`/matches/${id}/score`}><Pencil className="h-4 w-4" /> Scoring console</LinkButton>}
            <LinkButton variant="secondary" href={`/match/live/${m.publicSlug}`}>Public page</LinkButton>
          </>
        }
      />
      <div className="grid gap-6 lg:grid-cols-2">
        {m.permissions.canManage && upcoming && <Details m={m} onSaved={reload} />}
        <Card title="Toss">
          {upcoming && m.permissions.canScore ? <TossForm m={m} onSaved={reload} /> : <p className="text-sm">{m.tossWinnerTeamId ? `${m.tossWinnerTeamId === m.teamAId ? m.teamANameSnapshot : m.teamBNameSnapshot} won and chose to ${m.tossDecision?.toLowerCase()}` : 'Not recorded'}</p>}
        </Card>
        {[m.teamA, m.teamB].map((t) => <SquadEditor key={t.id} m={m} team={t} editable={upcoming} onSaved={reload} />)}
        <Card title="Match officials">
          <ul className="mb-3 space-y-2 text-sm">
            {m.officials.map((o) => (
              <li key={o.id} className="flex items-center justify-between">
                <span><Badge>{o.role}</Badge> {o.user.fullName} <span className="text-muted">@{o.user.username}</span></span>
                {m.permissions.canManage && <button onClick={async () => { await api(`/matches/${id}/officials/${o.id}`, { method: 'DELETE' }); reload(); }} className="text-danger" aria-label="Remove"><Trash2 className="h-4 w-4" /></button>}
              </li>
            ))}
          </ul>
          {m.permissions.canManage && <AddOfficial matchId={id} onAdded={reload} />}
          <p className="mt-2 text-xs text-muted">Only assigned scorers (and match/institution managers) can operate scoring. Nobody else can change the score.</p>
        </Card>
        <Card title="Result verification">
          <p className="text-sm">{m.resultText ?? 'No result yet.'}</p>
          <ol className="mt-3 space-y-1 text-xs text-muted">
            <li>1. Scorer completes the match and <b>submits</b> it.</li>
            <li>2. An institution admin / tournament organiser <b>finalizes</b> it.</li>
            <li>3. Only finalized results update career stats, ratings, standings and national rankings.</li>
          </ol>
          <div className="mt-4 flex flex-wrap gap-2">
            {m.permissions.canScore && ['COMPLETED', 'ABANDONED'].includes(m.status) && ['UNVERIFIED', 'DISPUTED'].includes(m.verificationStatus) && <Button variant="secondary" onClick={() => act('submit', 'Submitted for verification')}>Submit</Button>}
            {m.permissions.canFinalize && ['COMPLETED', 'ABANDONED'].includes(m.status) && m.verificationStatus !== 'FINALIZED' && <Button onClick={() => act('finalize', 'Result finalized — stats & rankings updated')}><CheckCircle2 className="h-4 w-4" /> Finalize result</Button>}
            {m.permissions.canFinalize && ['FINALIZED', 'SUBMITTED'].includes(m.verificationStatus) && <Button variant="outline" onClick={() => { const reason = prompt('Reason for reopening (it will be excluded from stats until finalized again)'); if (reason) act('reopen', 'Match reopened for review', { reason }); }}>Reopen / dispute</Button>}
            {m.permissions.canManage && upcoming && <Button variant="danger" onClick={() => confirm('Cancel this match?') && act('cancel', 'Match cancelled')}>Cancel match</Button>}
          </div>
        </Card>
      </div>
      {history.data && (
        <Card className="mt-6" title="Audit history" padded={false}>
          {history.data.corrections.length > 0 && (
            <div className="border-b border-line p-4 text-sm">
              <b>Corrections:</b>
              <ul className="mt-1 space-y-1">{history.data.corrections.map((c) => <li key={c.id}><Badge tone={c.status === 'PENDING' ? 'amber' : c.status === 'REJECTED' ? 'red' : 'green'}>{c.status}</Badge> ball #{c.seq} — {c.reason} <span className="text-muted">by @{c.requestedBy.username}</span></li>)}</ul>
            </div>
          )}
          <Table head={['When', 'Action', 'By']} dense>
            {history.data.audit.slice(0, 60).map((a) => <tr key={a.id}><Td left className="text-xs text-muted">{fmtDateTime(a.createdAt)}</Td><Td className="font-mono text-xs">{a.action}</Td><Td className="text-xs">{a.actor?.username ?? 'system'}</Td></tr>)}
          </Table>
        </Card>
      )}
    </div>
  );
}

function Details({ m, onSaved }: { m: MatchFull; onSaved: () => void }) {
  const toast = useToast();
  const [f, setF] = useState({ scheduledAt: toLocalInput(new Date(m.scheduledAt)), venue: m.venue ?? '', oversPerInnings: m.oversPerInnings, visibility: m.visibility, maxOversPerBowler: (m.rules.maxOversPerBowler as number | undefined) ?? '', freeHit: (m.rules.freeHitOnNoBall as boolean | undefined) ?? true });
  const save = async () => {
    try {
      await api(`/matches/${m.id}`, { method: 'PATCH', body: { scheduledAt: fromLocalInput(f.scheduledAt), venue: f.venue || undefined, oversPerInnings: Number(f.oversPerInnings), visibility: f.visibility, rules: { ...m.rules, maxOversPerBowler: f.maxOversPerBowler === '' ? null : Number(f.maxOversPerBowler), freeHitOnNoBall: f.freeHit } } });
      toast('Saved');
      onSaved();
    } catch (e) {
      toast((e as Error).message, 'err');
    }
  };
  return (
    <Card title="Match details">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Date & time (Dhaka)"><Input type="datetime-local" value={f.scheduledAt} onChange={(e) => setF({ ...f, scheduledAt: e.target.value })} /></Field>
        <Field label="Venue"><Input value={f.venue} onChange={(e) => setF({ ...f, venue: e.target.value })} /></Field>
        <Field label="Overs per innings"><Input type="number" min={1} max={50} value={f.oversPerInnings} onChange={(e) => setF({ ...f, oversPerInnings: Number(e.target.value) })} /></Field>
        <Field label="Max overs per bowler"><Input type="number" min={1} value={f.maxOversPerBowler} onChange={(e) => setF({ ...f, maxOversPerBowler: e.target.value === '' ? '' : Number(e.target.value) })} placeholder="No limit" /></Field>
        <Field label="Visibility"><Select value={f.visibility} onChange={(e) => setF({ ...f, visibility: e.target.value })}><option value="PUBLIC">Public</option><option value="INSTITUTION">Institution members</option><option value="PRIVATE">Private</option></Select></Field>
        <div className="pt-5"><Toggle label="Free hit after no-ball" checked={f.freeHit} onChange={(v) => setF({ ...f, freeHit: v })} /></div>
      </div>
      <Button className="mt-4" onClick={save} disabled={m.tournamentId !== null && false}>Save details</Button>
    </Card>
  );
}

function TossForm({ m, onSaved }: { m: MatchFull; onSaved: () => void }) {
  const toast = useToast();
  const [w, setW] = useState(m.tossWinnerTeamId ?? m.teamAId);
  const [d, setD] = useState(m.tossDecision ?? 'BAT');
  return (
    <div className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
      <Field label="Winner"><Select value={w} onChange={(e) => setW(e.target.value)}><option value={m.teamAId}>{m.teamANameSnapshot}</option><option value={m.teamBId}>{m.teamBNameSnapshot}</option></Select></Field>
      <Field label="Decision"><Select value={d} onChange={(e) => setD(e.target.value)}><option value="BAT">Bat first</option><option value="BOWL">Bowl first</option></Select></Field>
      <Button onClick={async () => { try { await api(`/matches/${m.id}/toss`, { method: 'POST', body: { winnerTeamId: w, decision: d } }); toast('Toss recorded'); onSaved(); } catch (e) { toast((e as Error).message, 'err'); } }}>Save toss</Button>
    </div>
  );
}

function SquadEditor({ m, team, editable, onSaved }: { m: MatchFull; team: { id: string; name: string; members: Member[] }; editable: boolean; onSaved: () => void }) {
  const toast = useToast();
  const existing = m.squads.filter((s) => s.teamId === team.id).sort((a, b) => (a.battingPosition ?? 99) - (b.battingPosition ?? 99));
  const [sel, setSel] = useState<string[]>(existing.filter((s) => s.isPlayingXI).map((s) => s.playerId));
  const [subs, setSubs] = useState<string[]>(existing.filter((s) => !s.isPlayingXI).map((s) => s.playerId));
  const [cap, setCap] = useState(existing.find((s) => s.isCaptain)?.playerId ?? '');
  const [wk, setWk] = useState(existing.find((s) => s.isWicketkeeper)?.playerId ?? '');
  useEffect(() => {
    setSel(existing.filter((s) => s.isPlayingXI).map((s) => s.playerId));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [m.squads.length]);
  const toggle = (pid: string) => setSel((s) => (s.includes(pid) ? s.filter((x) => x !== pid) : s.length >= m.playersPerSide ? s : [...s, pid]));
  const move = (pid: string, d: -1 | 1) => setSel((s) => { const i = s.indexOf(pid); const j = i + d; if (j < 0 || j >= s.length) return s; const c = [...s]; [c[i], c[j]] = [c[j], c[i]]; return c; });
  const save = async () => {
    try {
      const players = [...sel.map((p, i) => ({ playerId: p, isPlayingXI: true, battingPosition: i + 1, isCaptain: p === cap, isWicketkeeper: p === wk })), ...subs.filter((p) => !sel.includes(p)).map((p, i) => ({ playerId: p, isPlayingXI: false, battingPosition: sel.length + i + 1, isCaptain: false, isWicketkeeper: false }))];
      await api(`/matches/${m.id}/squad/${team.id}`, { method: 'PUT', body: { players } });
      toast(`${team.name} squad saved`);
      onSaved();
    } catch (e) {
      toast((e as Error).message, 'err');
    }
  };
  const nameOf = (pid: string) => team.members.find((x) => x.player.id === pid)?.player.displayName ?? existing.find((x) => x.playerId === pid)?.displayName ?? pid;
  if (!editable) {
    return (
      <Card title={`${team.name} — playing XI`}>
        <ol className="list-decimal space-y-1 pl-5 text-sm">{existing.filter((s) => s.isPlayingXI).map((s) => <li key={s.playerId}>{s.displayName} {s.isCaptain && '(c)'} {s.isWicketkeeper && '(wk)'}</li>)}</ol>
        {!existing.length && <p className="text-sm text-muted">No squad selected.</p>}
      </Card>
    );
  }
  return (
    <Card title={`${team.name} — select squad (${sel.length}/${m.playersPerSide})`} action={<Button size="sm" onClick={save} disabled={sel.length < 2}>Save squad</Button>}>
      <p className="mb-2 text-xs text-muted">Tick the playing XI in batting order. A player cannot be picked twice or for both sides.</p>
      <div className="grid gap-1">
        {team.members.map(({ player: p }) => {
          const on = sel.includes(p.id);
          return (
            <div key={p.id} className={cx('flex items-center gap-2 rounded-xl px-2 py-1.5 text-sm', on ? 'bg-brand-soft' : 'hover:bg-surface-2')}>
              <input type="checkbox" checked={on} onChange={() => toggle(p.id)} className="accent-green-600" aria-label={`Select ${p.displayName}`} />
              <span className="w-5 text-xs text-muted">{on ? sel.indexOf(p.id) + 1 : ''}</span>
              <span className="flex-1 truncate">{p.displayName} <span className="text-xs text-muted">{titleCase(p.playingRole)}</span></span>
              {on && (
                <>
                  <button className="px-1 text-muted" onClick={() => move(p.id, -1)} aria-label="Move up">↑</button>
                  <button className="px-1 text-muted" onClick={() => move(p.id, 1)} aria-label="Move down">↓</button>
                  <label className="text-xs"><input type="radio" name={`cap-${team.id}`} checked={cap === p.id} onChange={() => setCap(p.id)} /> C</label>
                  <label className="text-xs"><input type="radio" name={`wk-${team.id}`} checked={wk === p.id} onChange={() => setWk(p.id)} /> WK</label>
                </>
              )}
              {!on && <label className="text-xs text-muted"><input type="checkbox" checked={subs.includes(p.id)} onChange={() => setSubs((s) => (s.includes(p.id) ? s.filter((x) => x !== p.id) : [...s, p.id]))} /> sub</label>}
            </div>
          );
        })}
        {!team.members.length && <p className="text-sm text-muted">This team has no members yet. <Link className="text-brand" href={`/teams/${team.id}`}>Add players</Link></p>}
      </div>
      {sel.length > 0 && <p className="mt-2 text-xs text-muted">Batting order: {sel.map(nameOf).join(' → ')}</p>}
    </Card>
  );
}

function AddOfficial({ matchId, onAdded }: { matchId: string; onAdded: () => void }) {
  const toast = useToast();
  const [role, setRole] = useState('SCORER');
  return (
    <div className="grid gap-2 sm:grid-cols-[140px_1fr]">
      <Select value={role} onChange={(e) => setRole(e.target.value)}><option value="SCORER">Scorer</option><option value="COMMENTATOR">Commentator</option><option value="UMPIRE">Umpire</option><option value="REFEREE">Referee</option></Select>
      <UserPicker placeholder="Add official by username…" onPick={async (u) => { try { await api(`/matches/${matchId}/officials`, { method: 'POST', body: { userId: u.id, role } }); toast(`${u.fullName} assigned`); onAdded(); } catch (e) { toast((e as Error).message, 'err'); } }} />
    </div>
  );
}
