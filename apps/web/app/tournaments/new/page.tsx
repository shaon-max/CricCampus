'use client';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { CATEGORIES, DIVISIONS } from '@/components/cricket';
import { Button, Card, Field, Input, PageHeader, RequireLogin, Select, Textarea, Toggle } from '@/components/ui';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { fromLocalInput, titleCase, toLocalInput } from '@/lib/format';
import { useApi } from '@/lib/hooks';
import { useToast } from '@/lib/toast';

export default function NewTournament() {
  const { me, ready } = useAuth();
  const router = useRouter();
  const toast = useToast();
  const hostable = me?.roles.filter((r) => (r.role === 'INSTITUTION_ADMIN' || r.role === 'TOURNAMENT_ORGANIZER') && r.institution).map((r) => r.institution!) ?? [];
  const { data: districts } = useApi<{ id: string; name: string }[]>('/districts');
  const { data: seasons } = useApi<{ id: string; name: string }[]>('/seasons');
  const week = Date.now() + 7 * 86_400_000;
  const [f, setF] = useState({
    name: '', category: 'HALL_FEST', format: 'GROUP_STAGE_KNOCKOUT', level: 'INSTITUTION', hostInstitutionId: hostable[0]?.id ?? '', districtId: '', division: '', seasonId: '', venue: '',
    startsOn: toLocalInput(new Date(week)), endsOn: '', registrationDeadline: toLocalInput(new Date(week - 2 * 86_400_000)), maxTeams: 8, squadMin: 11, squadMax: 15,
    overs: 10, players: 11, maxOversPerBowler: 2, freeHit: true, win: 2, tie: 1, noResult: 1, rulesText: '',
  });
  const [busy, setBusy] = useState(false);
  if (ready && !me) return <RequireLogin>{null}</RequireLogin>;
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.type === 'number' ? Number(e.target.value) : e.target.value });
  const submit = async () => {
    setBusy(true);
    try {
      const t = await api<{ slug: string }>('/tournaments', {
        method: 'POST',
        body: {
          name: f.name, category: f.category, format: f.format, level: f.level, hostInstitutionId: f.level === 'INSTITUTION' ? f.hostInstitutionId : f.hostInstitutionId || undefined,
          districtId: f.level === 'DISTRICT' ? f.districtId : undefined, division: f.level === 'DIVISION' ? f.division : undefined, seasonId: f.seasonId || undefined, venue: f.venue || undefined,
          startsOn: fromLocalInput(f.startsOn), endsOn: f.endsOn ? fromLocalInput(f.endsOn) : undefined, registrationDeadline: f.registrationDeadline ? fromLocalInput(f.registrationDeadline) : undefined,
          maxTeams: f.maxTeams, squadMin: f.squadMin, squadMax: f.squadMax,
          matchRules: { oversPerInnings: f.overs, ballsPerOver: 6, playersPerSide: f.players, maxOversPerBowler: f.maxOversPerBowler || null, freeHitOnNoBall: f.freeHit },
          pointsRules: { win: f.win, tie: f.tie, noResult: f.noResult, loss: 0 }, rulesText: f.rulesText || undefined,
        },
      });
      toast('Draft created. Review it and submit for approval.');
      router.push(`/tournaments/${t.slug}`);
    } catch (e) {
      toast((e as Error).message, 'err');
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader kicker="Tournament organiser" title="Create a tournament" subtitle="Institution events are approved by the host institution admin; district, divisional and national events by national admins." />
      <Card title="Basics">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Name" className="sm:col-span-2"><Input value={f.name} onChange={set('name')} placeholder="e.g. Shapla Hall Fest 2027" /></Field>
          <Field label="Category"><Select value={f.category} onChange={set('category')}>{CATEGORIES.map((c) => <option key={c} value={c}>{titleCase(c)}</option>)}</Select></Field>
          <Field label="Format"><Select value={f.format} onChange={set('format')}>{['KNOCKOUT', 'ROUND_ROBIN', 'GROUP_STAGE', 'GROUP_STAGE_KNOCKOUT', 'LEAGUE', 'CUSTOM'].map((c) => <option key={c} value={c}>{titleCase(c)}</option>)}</Select></Field>
          <Field label="Level"><Select value={f.level} onChange={set('level')}>{['INSTITUTION', 'DISTRICT', 'DIVISION', 'NATIONAL'].map((c) => <option key={c} value={c}>{titleCase(c)}</option>)}</Select></Field>
          {f.level === 'INSTITUTION' && <Field label="Host institution"><Select value={f.hostInstitutionId} onChange={set('hostInstitutionId')}><option value="">Select…</option>{hostable.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}</Select></Field>}
          {f.level === 'DISTRICT' && <Field label="District"><Select value={f.districtId} onChange={set('districtId')}><option value="">Select…</option>{districts?.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</Select></Field>}
          {f.level === 'DIVISION' && <Field label="Division"><Select value={f.division} onChange={set('division')}><option value="">Select…</option>{DIVISIONS.map((d) => <option key={d} value={d}>{titleCase(d)}</option>)}</Select></Field>}
          <Field label="Season"><Select value={f.seasonId} onChange={set('seasonId')}><option value="">—</option>{seasons?.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select></Field>
          <Field label="Venue"><Input value={f.venue} onChange={set('venue')} /></Field>
          <Field label="Starts"><Input type="datetime-local" value={f.startsOn} onChange={set('startsOn')} /></Field>
          <Field label="Ends (optional)"><Input type="datetime-local" value={f.endsOn} onChange={set('endsOn')} /></Field>
          <Field label="Registration deadline"><Input type="datetime-local" value={f.registrationDeadline} onChange={set('registrationDeadline')} /></Field>
          <Field label="Team limit"><Input type="number" min={2} value={f.maxTeams} onChange={set('maxTeams')} /></Field>
          <Field label="Squad size min"><Input type="number" min={2} value={f.squadMin} onChange={set('squadMin')} /></Field>
          <Field label="Squad size max"><Input type="number" min={2} value={f.squadMax} onChange={set('squadMax')} /></Field>
        </div>
      </Card>
      <Card title="Match format & rules" className="mt-4">
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Overs per innings"><Input type="number" min={1} max={50} value={f.overs} onChange={set('overs')} /></Field>
          <Field label="Players per side"><Input type="number" min={2} max={15} value={f.players} onChange={set('players')} /></Field>
          <Field label="Max overs per bowler"><Input type="number" min={0} value={f.maxOversPerBowler} onChange={set('maxOversPerBowler')} /></Field>
          <Field label="Points for a win"><Input type="number" value={f.win} onChange={set('win')} /></Field>
          <Field label="Points for a tie"><Input type="number" value={f.tie} onChange={set('tie')} /></Field>
          <Field label="Points for no result"><Input type="number" value={f.noResult} onChange={set('noResult')} /></Field>
          <div className="sm:col-span-3"><Toggle label="Free hit after no-ball" checked={f.freeHit} onChange={(v) => setF({ ...f, freeHit: v })} /></div>
          <Field label="Competition rules (shown publicly)" className="sm:col-span-3"><Textarea rows={5} value={f.rulesText} onChange={set('rulesText')} /></Field>
        </div>
      </Card>
      <Button className="mt-4 w-full" size="lg" loading={busy} disabled={f.name.length < 3} onClick={submit}>Create draft tournament</Button>
    </div>
  );
}
