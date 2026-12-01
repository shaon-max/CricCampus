'use client';
import { useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';
import { Button, Card, Field, Input, PageHeader, RequireLogin, Select, Toggle } from '@/components/ui';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { fromLocalInput, toLocalInput } from '@/lib/format';
import { useApi } from '@/lib/hooks';
import { useToast } from '@/lib/toast';

interface Team { id: string; name: string; institutionId: string; institution: { name: string } }

export default function NewMatch() {
  const { me, ready } = useAuth();
  const router = useRouter();
  const toast = useToast();
  const myInst = me?.player?.affiliation?.institutionId ?? me?.roles.find((r) => r.institution)?.institution?.id ?? '';
  const [institutionId, setInst] = useState(myInst);
  const { data: insts } = useApi<{ id: string; name: string }[]>('/institutions');
  const { data: ownTeams } = useApi<Team[]>(institutionId ? `/teams?institutionId=${institutionId}` : null, [institutionId]);
  const { data: allTeams } = useApi<Team[]>('/teams');
  const [f, setF] = useState({ teamAId: '', teamBId: '', scheduledAt: toLocalInput(new Date(Date.now() + 3600_000)), venue: '', overs: 10, players: 11, maxOvers: '', freeHit: true, visibility: 'PUBLIC', wideRuns: 1, noBallRuns: 1 });
  const [busy, setBusy] = useState(false);
  const opponents = useMemo(() => (allTeams ?? []).filter((t) => t.id !== f.teamAId), [allTeams, f.teamAId]);
  if (ready && !me) return <RequireLogin>{null}</RequireLogin>;
  const create = async (allowDuplicate = false) => {
    setBusy(true);
    try {
      const m = await api<{ id: string }>('/matches', {
        method: 'POST',
        body: {
          institutionId, teamAId: f.teamAId, teamBId: f.teamBId, scheduledAt: fromLocalInput(f.scheduledAt), venue: f.venue || undefined, oversPerInnings: Number(f.overs), playersPerSide: Number(f.players),
          visibility: f.visibility, allowDuplicate, rules: { maxOversPerBowler: f.maxOvers === '' ? null : Number(f.maxOvers), freeHitOnNoBall: f.freeHit, wideRuns: Number(f.wideRuns), noBallRuns: Number(f.noBallRuns) },
        },
      });
      toast('Match created — now pick squads and record the toss');
      router.push(`/matches/${m.id}/setup`);
    } catch (e) {
      const msg = (e as Error).message;
      if (msg.includes('duplicate') && confirm(`${msg}\n\nCreate anyway?`)) return create(true);
      toast(msg, 'err');
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader kicker="Match management" title="Create a match" subtitle="Friendly or practice match. Tournament fixtures are created automatically from the tournament page." />
      <Card>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Organising institution" className="sm:col-span-2"><Select value={institutionId} onChange={(e) => setInst(e.target.value)}><option value="">Select…</option>{insts?.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}</Select></Field>
          <Field label="Team A (home)"><Select value={f.teamAId} onChange={(e) => setF({ ...f, teamAId: e.target.value })}><option value="">Select…</option>{ownTeams?.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</Select></Field>
          <Field label="Team B (opponent — any institution)"><Select value={f.teamBId} onChange={(e) => setF({ ...f, teamBId: e.target.value })}><option value="">Select…</option>{opponents.map((t) => <option key={t.id} value={t.id}>{t.name} · {t.institution.name}</option>)}</Select></Field>
          <Field label="Date & time (Asia/Dhaka)"><Input type="datetime-local" value={f.scheduledAt} onChange={(e) => setF({ ...f, scheduledAt: e.target.value })} /></Field>
          <Field label="Venue"><Input value={f.venue} onChange={(e) => setF({ ...f, venue: e.target.value })} placeholder="Central playground" /></Field>
          <Field label="Format (overs per innings)">
            <Select value={[5, 6, 8, 10, 12, 15, 20].includes(f.overs) ? f.overs : 'custom'} onChange={(e) => setF({ ...f, overs: e.target.value === 'custom' ? 7 : Number(e.target.value) })}>
              {[5, 6, 8, 10, 12, 15, 20].map((o) => <option key={o} value={o}>{o}-over cricket</option>)}<option value="custom">Custom…</option>
            </Select>
          </Field>
          {![5, 6, 8, 10, 12, 15, 20].includes(f.overs) && <Field label="Custom overs"><Input type="number" min={1} max={50} value={f.overs} onChange={(e) => setF({ ...f, overs: Number(e.target.value) })} /></Field>}
          <Field label="Players per side"><Input type="number" min={2} max={15} value={f.players} onChange={(e) => setF({ ...f, players: Number(e.target.value) })} /></Field>
          <Field label="Max overs per bowler (optional)"><Input type="number" min={1} value={f.maxOvers} onChange={(e) => setF({ ...f, maxOvers: e.target.value })} placeholder={`e.g. ${Math.ceil(f.overs / 5)}`} /></Field>
          <Field label="Visibility"><Select value={f.visibility} onChange={(e) => setF({ ...f, visibility: e.target.value })}><option value="PUBLIC">Public (anyone with link)</option><option value="INSTITUTION">Institution members only</option><option value="PRIVATE">Private (officials & players)</option></Select></Field>
          <Field label="Wide penalty runs"><Input type="number" min={0} max={5} value={f.wideRuns} onChange={(e) => setF({ ...f, wideRuns: Number(e.target.value) })} /></Field>
          <Field label="No-ball penalty runs"><Input type="number" min={0} max={5} value={f.noBallRuns} onChange={(e) => setF({ ...f, noBallRuns: Number(e.target.value) })} /></Field>
          <div className="sm:col-span-2"><Toggle label="Free hit after every no-ball" checked={f.freeHit} onChange={(v) => setF({ ...f, freeHit: v })} /></div>
        </div>
        <Button className="mt-6 w-full" size="lg" loading={busy} disabled={!institutionId || !f.teamAId || !f.teamBId} onClick={() => create()}>Create match</Button>
        <p className="mt-2 text-center text-xs text-muted">You will be assigned as scorer. You can add other scorers in match setup.</p>
      </Card>
    </div>
  );
}
