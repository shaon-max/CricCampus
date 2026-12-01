'use client';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, use, useState } from 'react';
import { Crown, Trophy, Upload } from 'lucide-react';
import { PlayerLeaderboard, uploadImage, UserPicker, type PlayerEntry } from '@/components/cricket';
import { QrImage, ShareBar } from '@/components/share';
import { Badge, Button, Card, cx, DemoBadge, Empty, ErrorBox, Field, Input, PageHeader, Select, Spinner, Table, Tabs, Td, TeamLogo, Textarea } from '@/components/ui';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { fmtDate, fmtDateTime, fromLocalInput, overs, titleCase, toLocalInput } from '@/lib/format';
import { useApi } from '@/lib/hooks';
import { useToast } from '@/lib/toast';

interface FixtureM { id: string; publicSlug: string; status: string; scheduledAt: string; venue: string | null; resultText: string | null; winnerTeamId: string | null; verificationStatus: string; teamANameSnapshot: string; teamBNameSnapshot: string; innings: { number: number; runs: number; wickets: number; legalBalls: number; battingTeamId: string }[] }
interface Fixture { id: string; round: number; slot: number; teamAId: string | null; teamBId: string | null; sourceA: string | null; sourceB: string | null; winnerTeamId: string | null; groupId: string | null; scheduledAt: string | null; match: FixtureM | null }
interface Stage { id: string; type: string; name: string; order: number; advanceCount: number | null; groups: { id: string; name: string; teams: { teamId: string; team: { name: string } }[] }[]; fixtures: Fixture[] }
interface T {
  id: string; slug: string; name: string; logoUrl: string | null; category: string; format: string; level: string; status: string; venue: string | null; startsOn: string; endsOn: string | null; registrationDeadline: string | null; maxTeams: number | null; squadMin: number; squadMax: number;
  matchRules: { oversPerInnings: number; playersPerSide?: number; maxOversPerBowler?: number | null }; pointsRules: { win: number; tie: number; noResult: number; loss: number }; rulesText: string | null; rejectionReason: string | null; isDemo: boolean;
  host: { id: string; name: string; slug: string } | null; district: { name: string } | null; division: string | null; season: { name: string } | null; organizer: { username: string; fullName: string } | null;
  teams: { teamId: string; seed: number | null; eliminated: boolean; groupId: string | null; team: { id: string; name: string; logoUrl: string | null; institution: { name: string } } }[];
  registrations: { id: string; status: string; notes: string | null; createdAt: string; team: { id: string; name: string; institution: { name: string } }; squad: { player: { id: string; cricketId: string; displayName: string } }[] }[];
  stages: Stage[];
  standings: { id: string; groupId: string | null; teamId: string; teamName: string; played: number; won: number; lost: number; tied: number; noResult: number; points: number; nrr: number; position: number | null }[];
  awards: { id: string; type: string; teamName: string | null; isAutomatic: boolean; basis: Record<string, unknown> | null; player: { cricketId: string; displayName: string } | null }[];
  champion: { id: string; name: string } | null; runnerUp: { id: string; name: string } | null;
  viewer: { canManage: boolean; canApprove: boolean };
}

type Tab = 'overview' | 'fixtures' | 'standings' | 'bracket' | 'stats' | 'awards' | 'teams' | 'register' | 'manage';

function teamName(t: T, id: string | null, source: string | null) {
  if (id) return t.teams.find((x) => x.teamId === id)?.team.name ?? 'TBD';
  if (source?.startsWith('GROUP:')) {
    const [, gid, pos] = source.split(':');
    const g = t.stages.flatMap((s) => s.groups).find((x) => x.id === gid);
    return `${g?.name ?? 'Group'} #${pos}`;
  }
  if (source?.startsWith('WINNER:')) return 'Winner of previous tie';
  return 'Bye';
}

function score(m: FixtureM | null, teamId: string | null) {
  const inn = m?.innings.find((i) => i.battingTeamId === teamId);
  return inn ? `${inn.runs}/${inn.wickets} (${overs(inn.legalBalls)})` : '';
}

function TournamentHub({ slug }: { slug: string }) {
  const sp = useSearchParams();
  const { me } = useAuth();
  const toast = useToast();
  const { data: t, error, reload } = useApi<T>(`/tournaments/${slug}`, [slug, me?.id]);
  const [tab, setTab] = useState<Tab>((sp.get('tab') as Tab) ?? 'overview');
  if (error) return <ErrorBox error={error} />;
  if (!t) return <Spinner />;
  const run = async (fn: () => Promise<unknown>, msg: string) => { try { await fn(); toast(msg); await reload(); } catch (e) { toast((e as Error).message, 'err'); } };
  const knockout = t.stages.filter((s) => !s.groups.length);
  const tabs: { id: Tab; label: string }[] = [
    { id: 'overview', label: 'Overview' }, { id: 'fixtures', label: 'Fixtures & results' }, ...(t.standings.length ? [{ id: 'standings' as Tab, label: 'Points table' }] : []), ...(knockout.length ? [{ id: 'bracket' as Tab, label: 'Bracket' }] : []),
    { id: 'stats', label: 'Stats' }, { id: 'awards', label: 'Awards' }, { id: 'teams', label: `Teams (${t.teams.length})` },
    ...(t.status === 'REGISTRATION_OPEN' && me ? [{ id: 'register' as Tab, label: 'Register team' }] : []), ...(t.viewer.canManage || t.viewer.canApprove ? [{ id: 'manage' as Tab, label: 'Manage' }] : []),
  ];
  return (
    <div>
      <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-center">
        {t.logoUrl ? <TeamLogo src={t.logoUrl} name={t.name} size={72} /> : <div className="flex h-[72px] w-[72px] items-center justify-center rounded-2xl bg-navy"><Trophy className="h-9 w-9 text-amber-400" /></div>}
        <div className="flex-1">
          <PageHeader kicker={<span className="flex flex-wrap items-center gap-2">{titleCase(t.category)} · {titleCase(t.level)}{t.season && ` · ${t.season.name}`} {t.isDemo && <DemoBadge />}</span>} title={t.name} subtitle={`${titleCase(t.format)} · ${t.matchRules.oversPerInnings} overs · ${t.venue ?? t.host?.name ?? 'Venue TBA'} · ${fmtDate(t.startsOn)}${t.endsOn ? ` – ${fmtDate(t.endsOn)}` : ''}`} />
        </div>
        <Badge tone={t.status === 'ONGOING' ? 'green' : t.status === 'COMPLETED' ? 'neutral' : 'blue'} className="self-start">{titleCase(t.status)}</Badge>
      </div>
      {t.champion && (
        <div className="mb-6 flex items-center gap-4 rounded-3xl bg-gradient-to-r from-amber-500/20 to-transparent p-5 ring-1 ring-amber-500/40">
          <Crown className="h-10 w-10 text-amber-500" />
          <div><div className="text-xs font-bold uppercase tracking-widest text-amber-600 dark:text-amber-400">Champions</div><div className="text-2xl font-black">{t.champion.name}</div>{t.runnerUp && <div className="text-sm text-muted">Runner-up: {t.runnerUp.name}</div>}</div>
        </div>
      )}
      <Tabs className="mb-6 w-fit" value={tab} onChange={setTab} tabs={tabs} />

      {tab === 'overview' && (
        <div className="grid gap-6 lg:grid-cols-[1.4fr_1fr]">
          <Card title="Competition rules">
            <dl className="grid gap-3 text-sm sm:grid-cols-2">
              {[['Format', titleCase(t.format)], ['Overs', t.matchRules.oversPerInnings], ['Players per side', t.matchRules.playersPerSide ?? 11], ['Max overs per bowler', t.matchRules.maxOversPerBowler ?? 'No limit'], ['Squad size', `${t.squadMin}–${t.squadMax}`], ['Team limit', t.maxTeams ?? 'None'], ['Points', `W ${t.pointsRules.win} · T ${t.pointsRules.tie} · NR ${t.pointsRules.noResult}`], ['Tie-break', 'Net run rate'], ['Registration closes', t.registrationDeadline ? fmtDateTime(t.registrationDeadline) : '—'], ['Organiser', t.organizer?.fullName ?? '—']].map(([k, v]) => (
                <div key={String(k)}><dt className="text-xs font-semibold uppercase text-muted">{k}</dt><dd className="font-medium">{String(v)}</dd></div>
              ))}
            </dl>
            {t.rulesText && <p className="mt-4 whitespace-pre-line rounded-xl bg-surface-2 p-3 text-sm">{t.rulesText}</p>}
          </Card>
          <Card title="Share">
            <ShareBar path={`/tournaments/${t.slug}`} text={`🏆 ${t.name}${t.champion ? ` — champions: ${t.champion.name}` : ''}`} />
            {t.status === 'REGISTRATION_OPEN' && <div className="mt-4 flex items-center gap-4"><QrImage url={typeof window !== 'undefined' ? `${window.location.origin}/tournaments/${t.slug}?tab=register` : ''} size={120} /><p className="text-xs text-muted">Registration QR — captains scan to register their team.</p></div>}
          </Card>
        </div>
      )}

      {tab === 'fixtures' && (
        t.stages.length ? (
          <div className="space-y-6">
            {t.stages.map((s) => (
              <div key={s.id}>
                <h3 className="mb-2 font-extrabold">{s.name}</h3>
                <div className="grid gap-3 md:grid-cols-2">
                  {s.fixtures.map((f) => {
                    const m = f.match;
                    const group = s.groups.find((g) => g.id === f.groupId);
                    return (
                      <div key={f.id} className="rounded-2xl border border-line bg-surface p-4">
                        <div className="mb-2 flex justify-between text-xs text-muted"><span>{group ? `${group.name} · ` : ''}Round {f.round}</span><span>{m ? (m.status === 'LIVE' || m.status === 'INNINGS_BREAK' ? <Badge tone="live">Live</Badge> : fmtDateTime(m.scheduledAt)) : f.winnerTeamId ? 'Bye' : 'TBD'}</span></div>
                        {[[f.teamAId, f.sourceA], [f.teamBId, f.sourceB]].map(([id, src], k) => (
                          <div key={k} className={cx('flex justify-between text-sm', (m?.winnerTeamId ?? f.winnerTeamId) === id && id && 'font-bold text-brand')}><span>{teamName(t, id, src)}</span><span className="tabular">{score(m, id)}</span></div>
                        ))}
                        {m ? <div className="mt-2 flex items-center justify-between gap-2 text-xs"><span className="text-muted">{m.resultText ?? m.venue ?? ''}</span><Link className="font-semibold text-brand" href={`/match/live/${m.publicSlug}`}>{m.status === 'UPCOMING' ? 'Preview' : 'Scorecard'} →</Link></div> : null}
                        {t.viewer.canManage && <FixtureAdmin f={f} t={t} onDone={reload} />}
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        ) : <Empty title="Fixtures not generated yet">Organisers generate fixtures after registration closes.</Empty>
      )}

      {tab === 'standings' && (
        <div className="space-y-4">
          {t.stages.flatMap((s) => s.groups).map((g) => (
            <Card key={g.id} title={g.name} padded={false}>
              <Table head={['#', 'Team', 'P', 'W', 'L', 'T', 'NR', 'Pts', 'NRR']}>
                {t.standings.filter((r) => r.groupId === g.id).map((r) => {
                  const stage = t.stages.find((s) => s.groups.some((x) => x.id === g.id));
                  const q = stage?.advanceCount && r.position && r.position <= stage.advanceCount;
                  return <tr key={r.id} className={q ? 'bg-brand-soft/40' : ''}><Td left className="font-bold">{r.position}</Td><Td left className="font-semibold"><Link href={`/teams/${r.teamId}`} className="hover:text-brand">{r.teamName}</Link> {q && <Badge tone="green">Q</Badge>}</Td><Td>{r.played}</Td><Td>{r.won}</Td><Td>{r.lost}</Td><Td>{r.tied}</Td><Td>{r.noResult}</Td><Td className="font-black">{r.points}</Td><Td>{r.nrr >= 0 ? '+' : ''}{r.nrr.toFixed(3)}</Td></tr>;
                })}
              </Table>
            </Card>
          ))}
          <p className="text-xs text-muted">Standings update automatically after each verified (finalized) result. NRR uses actual balls; a team bowled out is charged its full quota of overs.</p>
          <ShareBar path={`/tournaments/${t.slug}?tab=standings`} text={`📊 ${t.name} points table:\n${t.standings.slice(0, 6).map((r) => `${r.position}. ${r.teamName} — ${r.points} pts (NRR ${r.nrr.toFixed(2)})`).join('\n')}`} />
        </div>
      )}

      {tab === 'bracket' && (
        <div className="scroll-thin flex gap-6 overflow-x-auto pb-4">
          {knockout.map((s) => (
            <div key={s.id} className="flex min-w-60 flex-col justify-around gap-4">
              <h3 className="text-center text-xs font-bold uppercase tracking-widest text-muted">{s.name}</h3>
              {s.fixtures.map((f) => (
                <div key={f.id} className="rounded-2xl border border-line bg-surface p-3 text-sm">
                  {[[f.teamAId, f.sourceA], [f.teamBId, f.sourceB]].map(([id, src], k) => <div key={k} className={cx('flex justify-between py-0.5', (f.winnerTeamId ?? f.match?.winnerTeamId) === id && id ? 'font-bold text-brand' : '')}><span className="truncate">{teamName(t, id, src)}</span><span className="tabular text-xs">{score(f.match, id)}</span></div>)}
                  {f.match && <Link href={`/match/live/${f.match.publicSlug}`} className="text-xs text-brand">{f.match.status === 'UPCOMING' ? fmtDate(f.match.scheduledAt) : 'Scorecard'}</Link>}
                </div>
              ))}
            </div>
          ))}
        </div>
      )}

      {tab === 'stats' && <TournamentStats id={t.id} />}

      {tab === 'awards' && (
        t.awards.length ? (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {t.awards.map((a) => (
              <Card key={a.id}>
                <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-widest text-amber-600 dark:text-amber-400"><Trophy className="h-4 w-4" />{titleCase(a.type)}</div>
                <div className="mt-2 text-lg font-black">{a.player ? <Link href={`/players/${a.player.cricketId}`} className="hover:text-brand">{a.player.displayName}</Link> : a.teamName}</div>
                {a.player && a.teamName && <div className="text-xs text-muted">{a.teamName}</div>}
                {a.basis && <p className="mt-2 text-xs text-muted">{Object.entries(a.basis).filter(([, v]) => v !== null && typeof v !== 'object').map(([k, v]) => `${titleCase(k.replace(/([A-Z])/g, '_$1'))}: ${v}`).join(' · ')}</p>}
                <Badge className="mt-2">{a.isAutomatic ? 'Auto-calculated' : 'Organiser award'}</Badge>
              </Card>
            ))}
          </div>
        ) : <Empty title="Awards are generated when the tournament finishes" />
      )}

      {tab === 'teams' && (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {t.registrations.filter((r) => r.status === 'APPROVED').map((r) => {
            const tt = t.teams.find((x) => x.teamId === r.team.id);
            return (
              <Card key={r.id}>
                <div className="flex items-center justify-between"><Link href={`/teams/${r.team.id}`} className="font-bold hover:text-brand">{r.team.name}</Link>{tt?.eliminated ? <Badge>Eliminated</Badge> : tt?.seed ? <Badge tone="blue">Seed {tt.seed}</Badge> : null}</div>
                <div className="text-xs text-muted">{r.team.institution.name}{r.notes ? ` · ${r.notes}` : ''}</div>
                <p className="mt-2 text-xs">{r.squad.map((s) => s.player.displayName).join(', ')}</p>
              </Card>
            );
          })}
          {!t.registrations.some((r) => r.status === 'APPROVED') && <Empty title="No approved teams yet" />}
        </div>
      )}

      {tab === 'register' && <Register t={t} onDone={reload} />}
      {tab === 'manage' && <Manage t={t} run={run} reload={reload} />}
    </div>
  );
}

function FixtureAdmin({ f, t, onDone }: { f: Fixture; t: T; onDone: () => void }) {
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [when, setWhen] = useState(toLocalInput(new Date(f.match?.scheduledAt ?? f.scheduledAt ?? Date.now())));
  const [venue, setVenue] = useState(f.match?.venue ?? '');
  const tieKO = !f.groupId && f.match && f.match.status === 'COMPLETED' && !f.match.winnerTeamId && !f.winnerTeamId;
  if (!open) return <button className="mt-2 text-xs text-muted hover:text-ink" onClick={() => setOpen(true)}>Organiser options…</button>;
  return (
    <div className="mt-2 space-y-2 border-t border-line pt-2">
      {(!f.match || f.match.status === 'UPCOMING') && (
        <div className="flex flex-wrap gap-2"><Input type="datetime-local" className="w-auto py-1 text-xs" value={when} onChange={(e) => setWhen(e.target.value)} /><Input className="w-32 py-1 text-xs" value={venue} onChange={(e) => setVenue(e.target.value)} placeholder="Venue" /><Button size="sm" onClick={async () => { try { await api(`/fixtures/${f.id}`, { method: 'PATCH', body: { scheduledAt: fromLocalInput(when), venue: venue || undefined } }); toast('Rescheduled'); onDone(); } catch (e) { toast((e as Error).message, 'err'); } }}>Save</Button></div>
      )}
      {f.match && <Link href={`/matches/${f.match.id}/setup`} className="block text-xs text-brand">Squads, toss, scorers & verification →</Link>}
      {tieKO && (
        <div className="flex flex-wrap items-center gap-2 text-xs">Tied knockout — record super-over winner:
          {[f.teamAId, f.teamBId].map((id) => id && <Button key={id} size="sm" variant="outline" onClick={async () => { try { await api(`/fixtures/${f.id}/winner`, { method: 'POST', body: { teamId: id, reason: 'Super over' } }); toast('Winner recorded'); onDone(); } catch (e) { toast((e as Error).message, 'err'); } }}>{teamName(t, id, null)}</Button>)}
        </div>
      )}
    </div>
  );
}

function TournamentStats({ id }: { id: string }) {
  const [metric, setMetric] = useState('runs');
  const { data } = useApi<{ entries: PlayerEntry[] }>(`/tournaments/${id}/leaderboard?metric=${metric}`, [metric]);
  return (
    <Card padded={false}>
      <div className="flex flex-wrap gap-2 p-4">{[['runs', 'Most runs'], ['wickets', 'Most wickets'], ['strikeRate', 'Best strike rate'], ['economy', 'Best economy'], ['sixes', 'Most sixes'], ['fielding', 'Fielding']].map(([k, l]) => <button key={k} onClick={() => setMetric(k)} className={cx('rounded-full px-3 py-1 text-sm font-semibold', metric === k ? 'bg-brand-strong text-white' : 'bg-surface-2')}>{l}</button>)}</div>
      {!data ? <Spinner /> : data.entries.length ? <PlayerLeaderboard entries={data.entries} valueLabel={metric} /> : <p className="p-5 text-sm text-muted">No verified matches yet.</p>}
    </Card>
  );
}

function Register({ t, onDone }: { t: T; onDone: () => void }) {
  const toast = useToast();
  const { data, error } = useApi<{ tournament: { squadMin: number; squadMax: number }; teams: { id: string; name: string; eligible: boolean; reason: string | null; members: { id: string; displayName: string; cricketId: string }[] }[] }>(`/tournaments/${t.id}/can-register`);
  const [teamId, setTeamId] = useState('');
  const [sel, setSel] = useState<string[]>([]);
  if (error) return <Empty title="Only team captains can register">{error}</Empty>;
  if (!data) return <Spinner />;
  const team = data.teams.find((x) => x.id === teamId);
  return (
    <Card title="Register your team">
      <Field label="Team"><Select value={teamId} onChange={(e) => { setTeamId(e.target.value); setSel([]); }}><option value="">Select a team you captain…</option>{data.teams.map((x) => <option key={x.id} value={x.id} disabled={!x.eligible}>{x.name}{!x.eligible ? ` — ${x.reason}` : ''}</option>)}</Select></Field>
      {team && (
        <>
          <p className="mb-2 mt-4 text-sm">Pick the tournament squad ({sel.length} selected, need {t.squadMin}–{t.squadMax}). A player can only represent one team per tournament.</p>
          <div className="grid gap-1 sm:grid-cols-2">{team.members.map((m) => <label key={m.id} className="flex items-center gap-2 rounded-lg px-2 py-1 text-sm hover:bg-surface-2"><input type="checkbox" className="accent-green-600" checked={sel.includes(m.id)} onChange={() => setSel((s) => (s.includes(m.id) ? s.filter((x) => x !== m.id) : [...s, m.id]))} />{m.displayName} <span className="font-mono text-xs text-muted">{m.cricketId}</span></label>)}</div>
          <Button className="mt-4" disabled={sel.length < t.squadMin || sel.length > t.squadMax} onClick={async () => { try { await api(`/tournaments/${t.id}/registrations`, { method: 'POST', body: { teamId, playerIds: sel } }); toast('Registration submitted — awaiting organiser approval'); onDone(); } catch (e) { toast((e as Error).message, 'err'); } }}>Submit registration</Button>
        </>
      )}
    </Card>
  );
}

function Manage({ t, run, reload }: { t: T; run: (fn: () => Promise<unknown>, msg: string) => Promise<void>; reload: () => void }) {
  const [gen, setGen] = useState({ groupCount: 2, advancePerGroup: 2, matchesPerDay: 2, startDate: toLocalInput(new Date(t.startsOn)), doubleRound: false, venue: t.venue ?? '' });
  const [reason, setReason] = useState('');
  const [offRole, setOffRole] = useState('MATCH_SCORER');
  const [award, setAward] = useState({ type: 'FAIR_PLAY', teamId: '', note: '' });
  const [target, setTarget] = useState('');
  const officials = useApi<{ id: string; role: string; user: { username: string; fullName: string } }[]>(t.viewer.canManage ? `/tournaments/${t.id}/officials` : null);
  const targets = useApi<{ id: string; name: string; level: string }[]>(t.status === 'COMPLETED' ? '/tournaments?status=REGISTRATION_OPEN' : null);
  const pending = t.registrations.filter((r) => r.status === 'PENDING');
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <Card title="Lifecycle">
        {t.rejectionReason && t.status === 'DRAFT' && <p className="mb-3 rounded-xl bg-red-500/10 p-2 text-sm text-danger">Changes requested: {t.rejectionReason}</p>}
        <ol className="mb-4 space-y-1 text-sm">{['DRAFT', 'PENDING_APPROVAL', 'REGISTRATION_OPEN', 'REGISTRATION_CLOSED', 'ONGOING', 'COMPLETED'].map((s) => <li key={s} className={cx(s === t.status ? 'font-bold text-brand' : 'text-muted')}>{s === t.status ? '▶ ' : '· '}{titleCase(s)}</li>)}</ol>
        <div className="flex flex-wrap gap-2">
          {t.viewer.canManage && t.status === 'DRAFT' && <Button onClick={() => run(() => api(`/tournaments/${t.id}/submit`, { method: 'POST' }), 'Submitted')}>Submit for approval</Button>}
          {t.viewer.canApprove && t.status === 'PENDING_APPROVAL' && <><Button onClick={() => run(() => api(`/tournaments/${t.id}/approve`, { method: 'POST' }), 'Approved')}>Approve</Button><Input className="w-48" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Reason" /><Button variant="outline" onClick={() => run(() => api(`/tournaments/${t.id}/reject`, { method: 'POST', body: { reason } }), 'Sent back')}>Request changes</Button></>}
          {t.viewer.canManage && t.status === 'REGISTRATION_OPEN' && <Button variant="secondary" onClick={() => run(() => api(`/tournaments/${t.id}/close-registration`, { method: 'POST' }), 'Registration closed')}>Close registration</Button>}
          {t.viewer.canManage && t.status === 'REGISTRATION_CLOSED' && <Button variant="secondary" onClick={() => run(() => api(`/tournaments/${t.id}/reopen-registration`, { method: 'POST' }), 'Registration reopened')}>Reopen registration</Button>}
          {t.viewer.canManage && t.status !== 'COMPLETED' && t.status !== 'CANCELLED' && <Button variant="danger" onClick={() => confirm('Cancel the tournament? Upcoming matches will be cancelled.') && run(() => api(`/tournaments/${t.id}/cancel`, { method: 'POST' }), 'Cancelled')}>Cancel tournament</Button>}
          {t.viewer.canManage && <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-surface-2 px-3 py-2 text-sm font-semibold"><Upload className="h-4 w-4" /> Logo<input type="file" accept="image/*" className="hidden" onChange={(e) => e.target.files?.[0] && run(() => uploadImage(`/tournaments/${t.id}/logo`, e.target.files![0]), 'Logo updated')} /></label>}
        </div>
      </Card>
      {t.viewer.canManage && (
        <Card title={`Registrations (${pending.length} pending)`}>
          <ul className="divide-y divide-line">
            {t.registrations.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                <span><b>{r.team.name}</b> <span className="text-xs text-muted">{r.squad.length} players{r.notes ? ` · ${r.notes}` : ''}</span></span>
                {r.status === 'PENDING' ? <span className="flex gap-2"><Button size="sm" onClick={() => run(() => api(`/tournament-registrations/${r.id}/approve`, { method: 'POST' }), 'Approved')}>Approve</Button><Button size="sm" variant="outline" onClick={() => run(() => api(`/tournament-registrations/${r.id}/reject`, { method: 'POST', body: {} }), 'Rejected')}>Reject</Button></span> : <Badge tone={r.status === 'APPROVED' ? 'green' : 'red'}>{r.status}</Badge>}
              </li>
            ))}
            {!t.registrations.length && <li className="py-2 text-sm text-muted">No registrations yet</li>}
          </ul>
        </Card>
      )}
      {t.viewer.canManage && ['REGISTRATION_OPEN', 'REGISTRATION_CLOSED', 'ONGOING'].includes(t.status) && (
        <Card title="Generate fixtures">
          <p className="mb-3 text-xs text-muted">{titleCase(t.format)} with {t.teams.length} approved teams. Regenerating is allowed until the first match starts. Matches are created automatically with the tournament rules.</p>
          <div className="grid gap-3 sm:grid-cols-2">
            {t.format.startsWith('GROUP') && <><Field label="Groups"><Input type="number" min={1} value={gen.groupCount} onChange={(e) => setGen({ ...gen, groupCount: Number(e.target.value) })} /></Field><Field label="Qualify per group"><Input type="number" min={1} value={gen.advancePerGroup} onChange={(e) => setGen({ ...gen, advancePerGroup: Number(e.target.value) })} /></Field></>}
            <Field label="First match day"><Input type="datetime-local" value={gen.startDate} onChange={(e) => setGen({ ...gen, startDate: e.target.value })} /></Field>
            <Field label="Matches per day"><Input type="number" min={1} max={6} value={gen.matchesPerDay} onChange={(e) => setGen({ ...gen, matchesPerDay: Number(e.target.value) })} /></Field>
            <Field label="Default venue"><Input value={gen.venue} onChange={(e) => setGen({ ...gen, venue: e.target.value })} /></Field>
            {['ROUND_ROBIN', 'LEAGUE', 'GROUP_STAGE', 'GROUP_STAGE_KNOCKOUT'].includes(t.format) && <label className="flex items-center gap-2 pt-6 text-sm"><input type="checkbox" checked={gen.doubleRound} onChange={(e) => setGen({ ...gen, doubleRound: e.target.checked })} /> Double round (home & away)</label>}
          </div>
          <Button className="mt-3" disabled={t.teams.length < 2} onClick={() => confirm('Generate (or regenerate) all fixtures?') && run(() => api(`/tournaments/${t.id}/generate-fixtures`, { method: 'POST', body: { ...gen, startDate: fromLocalInput(gen.startDate), venue: gen.venue || undefined } }), 'Fixtures generated and scheduled')}>Generate fixtures</Button>
        </Card>
      )}
      {t.viewer.canManage && (
        <Card title="Officials & scorers">
          <ul className="mb-3 space-y-1 text-sm">{officials.data?.map((o) => <li key={o.id} className="flex justify-between"><span><Badge>{titleCase(o.role)}</Badge> {o.user.fullName}</span><button className="text-xs text-danger" onClick={() => run(() => api(`/tournaments/${t.id}/officials/${o.id}`, { method: 'DELETE' }), 'Removed').then(() => officials.reload())}>remove</button></li>)}</ul>
          <div className="grid gap-2 sm:grid-cols-[170px_1fr]"><Select value={offRole} onChange={(e) => setOffRole(e.target.value)}><option value="MATCH_SCORER">Scorer (all matches)</option><option value="COMMENTATOR">Commentator</option><option value="TOURNAMENT_ORGANIZER">Co-organiser</option></Select><UserPicker onPick={(u) => run(() => api(`/tournaments/${t.id}/officials`, { method: 'POST', body: { userId: u.id, role: offRole } }), `${u.fullName} assigned`).then(() => officials.reload())} /></div>
        </Card>
      )}
      {t.viewer.canManage && (
        <Card title="Awards & results">
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" onClick={() => run(() => api(`/tournaments/${t.id}/recompute`, { method: 'POST' }), 'Standings recalculated')}>Recalculate standings</Button>
            <Button variant="secondary" onClick={() => run(() => api(`/tournaments/${t.id}/awards/generate`, { method: 'POST' }), 'Awards generated')}>Generate awards now</Button>
          </div>
          <div className="mt-4 grid gap-2 sm:grid-cols-3">
            <Select value={award.type} onChange={(e) => setAward({ ...award, type: e.target.value })}>{['FAIR_PLAY', 'BEST_TEAM'].map((a) => <option key={a} value={a}>{titleCase(a)}</option>)}</Select>
            <Select value={award.teamId} onChange={(e) => setAward({ ...award, teamId: e.target.value })}><option value="">Team…</option>{t.teams.map((x) => <option key={x.teamId} value={x.teamId}>{x.team.name}</option>)}</Select>
            <Button disabled={!award.teamId} onClick={() => run(() => api(`/tournaments/${t.id}/awards`, { method: 'POST', body: { type: award.type, teamId: award.teamId, note: award.note || undefined } }), 'Award saved')}>Give award</Button>
          </div>
          <Textarea className="mt-2" placeholder="Note (optional)" value={award.note} onChange={(e) => setAward({ ...award, note: e.target.value })} />
          {t.status === 'COMPLETED' && (
            <div className="mt-4 border-t border-line pt-4">
              <p className="mb-2 text-sm font-bold">Qualify a team to a higher competition</p>
              <div className="grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
                <Select value={award.teamId} onChange={(e) => setAward({ ...award, teamId: e.target.value })}><option value="">Team…</option>{t.teams.map((x) => <option key={x.teamId} value={x.teamId}>{x.team.name}{x.teamId === t.champion?.id ? ' (champion)' : ''}</option>)}</Select>
                <Select value={target} onChange={(e) => setTarget(e.target.value)}><option value="">Target tournament…</option>{targets.data?.filter((x) => x.id !== t.id).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</Select>
                <Button disabled={!award.teamId || !target} onClick={() => run(() => api(`/tournaments/${t.id}/qualify`, { method: 'POST', body: { teamId: award.teamId, toTournamentId: target } }), 'Team qualified and registered')}>Qualify</Button>
              </div>
            </div>
          )}
        </Card>
      )}
      <div className="hidden">{String(reload)}</div>
    </div>
  );
}

export default function Page({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = use(params);
  return <Suspense><TournamentHub slug={slug} /></Suspense>;
}
