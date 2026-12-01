/**
 * CricCampus demo seed.
 *
 * Everything here is DEMO data (institutions, people and results are fictional and flagged isDemo).
 * Matches are generated ball-by-ball through the real scoring engine and persisted through the same
 * services the API uses, so every statistic, rating, standing and award is derived from events.
 *
 * Run: npm run db:seed   (wipes existing data first when SEED_RESET=1 or when the DB is empty)
 */
import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import bcrypt from 'bcryptjs';
import { annotate, type MatchConfig, type ScoringEvent } from '@criccampus/scoring-engine';
import { AppModule } from '../app.module';
import type { AuthUser } from '../common/auth.decorators';
import { EventsService } from '../common/events.service';
import { inviteCode, randomToken } from '../common/utils';
import { PrismaService } from '../prisma/prisma.service';
import { MatchesService } from '../modules/matches/matches.service';
import { engineConfig, ScoringService } from '../modules/matches/scoring.service';
import { PlayersService } from '../modules/players/players.service';
import { RankingsService } from '../modules/rankings/rankings.service';
import { StatsService } from '../modules/stats/stats.service';
import { TournamentsService } from '../modules/tournaments/tournaments.service';
import { seededRng, simulateMatch, type Skill } from './simulate';
import type { PlayingRole } from '../generated/prisma/enums';

const log = new Logger('Seed');
const rng = seededRng(20261201);
const pick = <T,>(arr: T[]) => arr[Math.floor(rng() * arr.length)];
const DEMO_PASSWORD = 'Demo@1234';
const ADMIN_PASSWORD = 'Admin@1234';

const DISTRICTS: [string, string, string][] = [
  ['BARISHAL', 'Barguna', 'বরগুনা'], ['BARISHAL', 'Barishal', 'বরিশাল'], ['BARISHAL', 'Bhola', 'ভোলা'], ['BARISHAL', 'Jhalokati', 'ঝালকাঠি'], ['BARISHAL', 'Patuakhali', 'পটুয়াখালী'], ['BARISHAL', 'Pirojpur', 'পিরোজপুর'],
  ['CHATTOGRAM', 'Bandarban', 'বান্দরবান'], ['CHATTOGRAM', 'Brahmanbaria', 'ব্রাহ্মণবাড়িয়া'], ['CHATTOGRAM', 'Chandpur', 'চাঁদপুর'], ['CHATTOGRAM', 'Chattogram', 'চট্টগ্রাম'], ['CHATTOGRAM', 'Cumilla', 'কুমিল্লা'],
  ['CHATTOGRAM', "Cox's Bazar", 'কক্সবাজার'], ['CHATTOGRAM', 'Feni', 'ফেনী'], ['CHATTOGRAM', 'Khagrachhari', 'খাগড়াছড়ি'], ['CHATTOGRAM', 'Lakshmipur', 'লক্ষ্মীপুর'], ['CHATTOGRAM', 'Noakhali', 'নোয়াখালী'], ['CHATTOGRAM', 'Rangamati', 'রাঙ্গামাটি'],
  ['DHAKA', 'Dhaka', 'ঢাকা'], ['DHAKA', 'Faridpur', 'ফরিদপুর'], ['DHAKA', 'Gazipur', 'গাজীপুর'], ['DHAKA', 'Gopalganj', 'গোপালগঞ্জ'], ['DHAKA', 'Kishoreganj', 'কিশোরগঞ্জ'], ['DHAKA', 'Madaripur', 'মাদারীপুর'],
  ['DHAKA', 'Manikganj', 'মানিকগঞ্জ'], ['DHAKA', 'Munshiganj', 'মুন্সীগঞ্জ'], ['DHAKA', 'Narayanganj', 'নারায়ণগঞ্জ'], ['DHAKA', 'Narsingdi', 'নরসিংদী'], ['DHAKA', 'Rajbari', 'রাজবাড়ী'], ['DHAKA', 'Shariatpur', 'শরীয়তপুর'], ['DHAKA', 'Tangail', 'টাঙ্গাইল'],
  ['KHULNA', 'Bagerhat', 'বাগেরহাট'], ['KHULNA', 'Chuadanga', 'চুয়াডাঙ্গা'], ['KHULNA', 'Jashore', 'যশোর'], ['KHULNA', 'Jhenaidah', 'ঝিনাইদহ'], ['KHULNA', 'Khulna', 'খুলনা'], ['KHULNA', 'Kushtia', 'কুষ্টিয়া'],
  ['KHULNA', 'Magura', 'মাগুরা'], ['KHULNA', 'Meherpur', 'মেহেরপুর'], ['KHULNA', 'Narail', 'নড়াইল'], ['KHULNA', 'Satkhira', 'সাতক্ষীরা'],
  ['MYMENSINGH', 'Jamalpur', 'জামালপুর'], ['MYMENSINGH', 'Mymensingh', 'ময়মনসিংহ'], ['MYMENSINGH', 'Netrokona', 'নেত্রকোণা'], ['MYMENSINGH', 'Sherpur', 'শেরপুর'],
  ['RAJSHAHI', 'Bogura', 'বগুড়া'], ['RAJSHAHI', 'Chapainawabganj', 'চাঁপাইনবাবগঞ্জ'], ['RAJSHAHI', 'Joypurhat', 'জয়পুরহাট'], ['RAJSHAHI', 'Naogaon', 'নওগাঁ'], ['RAJSHAHI', 'Natore', 'নাটোর'],
  ['RAJSHAHI', 'Pabna', 'পাবনা'], ['RAJSHAHI', 'Rajshahi', 'রাজশাহী'], ['RAJSHAHI', 'Sirajganj', 'সিরাজগঞ্জ'],
  ['RANGPUR', 'Dinajpur', 'দিনাজপুর'], ['RANGPUR', 'Gaibandha', 'গাইবান্ধা'], ['RANGPUR', 'Kurigram', 'কুড়িগ্রাম'], ['RANGPUR', 'Lalmonirhat', 'লালমনিরহাট'], ['RANGPUR', 'Nilphamari', 'নীলফামারী'],
  ['RANGPUR', 'Panchagarh', 'পঞ্চগড়'], ['RANGPUR', 'Rangpur', 'রংপুর'], ['RANGPUR', 'Thakurgaon', 'ঠাকুরগাঁও'],
  ['SYLHET', 'Habiganj', 'হবিগঞ্জ'], ['SYLHET', 'Moulvibazar', 'মৌলভীবাজার'], ['SYLHET', 'Sunamganj', 'সুনামগঞ্জ'], ['SYLHET', 'Sylhet', 'সিলেট'],
];

const FIRST = ['Tanvir', 'Rakib', 'Sabbir', 'Mahmud', 'Nayeem', 'Arif', 'Shakil', 'Rifat', 'Imran', 'Fahim', 'Sohan', 'Mehedi', 'Asif', 'Rashed', 'Jubayer', 'Tamim', 'Mushfiq', 'Sakib', 'Towhid', 'Nazmul',
  'Saif', 'Riyad', 'Anik', 'Shanto', 'Tasnim', 'Rumman', 'Fardin', 'Habib', 'Ibrahim', 'Jahid', 'Kawsar', 'Liton', 'Mamun', 'Nafis', 'Omar', 'Parvez', 'Rubel', 'Sajid', 'Tareq', 'Ullash', 'Wasim', 'Yasir', 'Zahid',
  'Ahnaf', 'Bijoy', 'Dipto', 'Ehsan', 'Faisal', 'Galib', 'Hasib', 'Ishraq', 'Junaid', 'Kanon', 'Labib', 'Minhaz', 'Nahid', 'Orko', 'Pial', 'Raihan', 'Siam', 'Tahmid'];
const LAST = ['Hossain', 'Rahman', 'Ahmed', 'Islam', 'Chowdhury', 'Khan', 'Uddin', 'Alam', 'Sarker', 'Mia', 'Haque', 'Talukder', 'Bhuiyan', 'Molla', 'Sheikh', 'Kabir', 'Karim', 'Sultan', 'Hasan', 'Mahmud', 'Roy', 'Das', 'Paul', 'Barua'];

interface InstSpec { key: string; name: string; nameBn: string; short: string; type: 'UNIVERSITY' | 'COLLEGE' | 'SCHOOL'; ownership: 'PUBLIC' | 'PRIVATE' | 'GOVERNMENT'; district: string; depts: string[]; halls: string[]; verified: boolean }
const INSTITUTIONS: InstSpec[] = [
  { key: 'padma', name: 'Padma University (Demo)', nameBn: 'পদ্মা বিশ্ববিদ্যালয় (ডেমো)', short: 'PU', type: 'UNIVERSITY', ownership: 'PUBLIC', district: 'Dhaka', depts: ['Computer Science & Engineering', 'Electrical & Electronic Engineering', 'Economics', 'Business Administration'], halls: ['Shaheed Minar Hall', 'Bijoy Ekattor Hall', 'Krishnachura Hall', 'Shapla Hall', 'Doel Hall', 'Kadam Hall'], verified: true },
  { key: 'meghna', name: 'Meghna University of Engineering & Technology (Demo)', nameBn: 'মেঘনা প্রকৌশল ও প্রযুক্তি বিশ্ববিদ্যালয় (ডেমো)', short: 'MUET', type: 'UNIVERSITY', ownership: 'PUBLIC', district: 'Gazipur', depts: ['Civil Engineering', 'Mechanical Engineering', 'Computer Science & Engineering'], halls: ['Titas Hall', 'Dhaleshwari Hall', 'Shitalakshya Hall', 'Buriganga Hall'], verified: true },
  { key: 'karnaphuli', name: 'Karnaphuli University (Demo)', nameBn: 'কর্ণফুলী বিশ্ববিদ্যালয় (ডেমো)', short: 'KU', type: 'UNIVERSITY', ownership: 'PRIVATE', district: 'Chattogram', depts: ['Software Engineering', 'Marine Science'], halls: [], verified: true },
  { key: 'teesta', name: 'Teesta University (Demo)', nameBn: 'তিস্তা বিশ্ববিদ্যালয় (ডেমো)', short: 'TU', type: 'UNIVERSITY', ownership: 'PUBLIC', district: 'Rangpur', depts: ['Agriculture', 'Mathematics'], halls: ['Rokeya Hall'], verified: true },
  { key: 'jamuna', name: 'Jamuna College (Demo)', nameBn: 'যমুনা কলেজ (ডেমো)', short: 'JC', type: 'COLLEGE', ownership: 'GOVERNMENT', district: 'Tangail', depts: ['Science', 'Commerce'], halls: ['College Hostel'], verified: true },
  { key: 'surma', name: 'Surma Science College (Demo)', nameBn: 'সুরমা বিজ্ঞান কলেজ (ডেমো)', short: 'SSC', type: 'COLLEGE', ownership: 'PRIVATE', district: 'Sylhet', depts: ['Science'], halls: [], verified: true },
  { key: 'rupsha', name: 'Rupsha Model School (Demo)', nameBn: 'রূপসা মডেল স্কুল (ডেমো)', short: 'RMS', type: 'SCHOOL', ownership: 'GOVERNMENT', district: 'Khulna', depts: [], halls: [], verified: true },
  { key: 'gorai', name: 'Gorai Polytechnic Institute (Demo)', nameBn: 'গড়াই পলিটেকনিক ইনস্টিটিউট (ডেমো)', short: 'GPI', type: 'COLLEGE', ownership: 'GOVERNMENT', district: 'Kushtia', depts: ['Computer Technology'], halls: [], verified: false },
];

async function main() {
  const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error', 'warn'] });
  const prisma = app.get(PrismaService);
  const players = app.get(PlayersService);
  const matches = app.get(MatchesService);
  const scoring = app.get(ScoringService);
  const tournaments = app.get(TournamentsService);
  const events = app.get(EventsService);
  const stats = app.get(StatsService);
  const rankings = app.get(RankingsService);

  const existing = await prisma.user.count();
  if (existing > 0 && process.env.SEED_RESET !== '1' && !process.argv.includes('--reset')) {
    log.warn('Database already has data. Run with SEED_RESET=1 (npm run db:seed -- --reset) to wipe and reseed.');
    await app.close();
    return;
  }
  if (existing > 0) {
    log.log('Wiping existing data…');
    const tables = await prisma.$queryRawUnsafe<{ tablename: string }[]>(`SELECT tablename FROM pg_tables WHERE schemaname='public' AND tablename <> '_prisma_migrations'`);
    await prisma.$executeRawUnsafe(`TRUNCATE ${tables.map((t) => `"${t.tablename}"`).join(', ')} RESTART IDENTITY CASCADE`);
  }

  // ------------------------------------------------------------ geography & season
  await prisma.district.createMany({ data: DISTRICTS.map(([division, name, nameBn]) => ({ division: division as never, name, nameBn })) });
  const districtId = async (name: string) => (await prisma.district.findUniqueOrThrow({ where: { name } })).id;
  const season = await prisma.tournamentSeason.create({ data: { name: '2026–27', startsOn: new Date('2026-07-01T00:00:00+06:00'), endsOn: new Date('2027-06-30T23:59:59+06:00') } });
  await prisma.tournamentSeason.create({ data: { name: '2025–26', startsOn: new Date('2025-07-01T00:00:00+06:00'), endsOn: new Date('2026-06-30T23:59:59+06:00') } });

  // ------------------------------------------------------------ helpers
  const pwDemo = await bcrypt.hash(DEMO_PASSWORD, 10);
  const pwAdmin = await bcrypt.hash(ADMIN_PASSWORD, 10);
  const auth = async (userId: string): Promise<AuthUser> => {
    const u = await prisma.user.findUniqueOrThrow({ where: { id: userId }, include: { roles: true, player: true } });
    return { id: u.id, username: u.username, email: u.email, fullName: u.fullName, emailVerified: true, playerId: u.player?.id ?? null, roles: u.roles.map((r) => ({ role: r.role, institutionId: r.institutionId, tournamentId: r.tournamentId })) };
  };
  const mkUser = async (username: string, fullName: string, opts: { admin?: boolean; player?: { role?: PlayingRole } } = {}) => {
    const u = await prisma.user.create({ data: { email: `${username}@criccampus.test`, username, fullName, passwordHash: opts.admin ? pwAdmin : pwDemo, emailVerifiedAt: new Date() } });
    await prisma.userRole.create({ data: { userId: u.id, role: 'PLAYER' } });
    const p = await prisma.$transaction((tx) => players.createIdentity(tx, { userId: u.id, displayName: fullName, playingRole: opts.player?.role, battingStyle: rng() < 0.75 ? 'RIGHT_HANDED' : 'LEFT_HANDED', bowlingStyle: pick(['PACE', 'MEDIUM', 'SPIN', 'SPIN'] as const), isDemo: true }));
    await prisma.player.update({ where: { id: p.id }, data: { isVerified: true } });
    return { user: u, player: p };
  };

  // ------------------------------------------------------------ platform users
  const superAdmin = await mkUser('superadmin', 'CricCampus Super Admin', { admin: true });
  await prisma.userRole.create({ data: { userId: superAdmin.user.id, role: 'SUPER_ADMIN' } });

  // ------------------------------------------------------------ institutions, players, teams
  const skill = new Map<string, Skill>();
  const roleSkill = (role: PlayingRole): Skill => {
    const j = () => 0.85 + rng() * 0.5;
    switch (role) {
      case 'BATTER': return { bat: 1.05 + rng() * 0.4, bowl: 0.55 + rng() * 0.25 };
      case 'BOWLER': return { bat: 0.55 + rng() * 0.25, bowl: 1.05 + rng() * 0.4 };
      case 'WICKETKEEPER': return { bat: 0.95 + rng() * 0.3, bowl: 0.4 };
      default: return { bat: j(), bowl: j() };
    }
  };
  const usedNames = new Set<string>();
  const personName = () => {
    for (let i = 0; i < 100; i++) {
      const n = `${pick(FIRST)} ${pick(LAST)}`;
      if (!usedNames.has(n)) {
        usedNames.add(n);
        return n;
      }
    }
    return `${pick(FIRST)} ${pick(LAST)} ${usedNames.size}`;
  };

  const inst: Record<string, { id: string; slug: string; depts: { id: string; name: string }[]; halls: { id: string; name: string }[] }> = {};
  for (const s of INSTITUTIONS) {
    const row = await prisma.institution.create({
      data: {
        slug: s.key, name: s.name, nameBn: s.nameBn, shortName: s.short, type: s.type, ownership: s.ownership, districtId: await districtId(s.district),
        inviteCode: s.key === 'padma' ? 'PADMA2026' : inviteCode(), verificationStatus: s.verified ? 'VERIFIED' : 'PENDING', isDemo: true,
        description: 'Demo institution generated for CricCampus. Players, teams and results are fictional.',
      },
    });
    const depts = [];
    for (const d of s.depts) depts.push(await prisma.department.create({ data: { institutionId: row.id, name: d } }));
    const halls = [];
    for (const h of s.halls) halls.push(await prisma.hostel.create({ data: { institutionId: row.id, name: h, isHall: !h.toLowerCase().includes('hostel') } }));
    inst[s.key] = { id: row.id, slug: row.slug, depts, halls };
    if (!s.verified) await prisma.institutionVerification.create({ data: { institutionId: row.id, submittedById: superAdmin.user.id, notes: 'Awaiting document review (demo)' } });
  }

  // named demo accounts
  const instAdmin = await mkUser('admin.padma', 'Farhana Akter', {});
  const organizer = await mkUser('organizer', 'Kamrul Hasan', {});
  const scorer = await mkUser('scorer', 'Nusrat Jahan', {});
  const demoPlayer = await mkUser('player', 'Shoaib Hossain', { player: { role: 'ALL_ROUNDER' } });
  await prisma.userRole.createMany({
    data: [
      { userId: instAdmin.user.id, role: 'INSTITUTION_ADMIN', institutionId: inst.padma.id },
      { userId: organizer.user.id, role: 'TOURNAMENT_ORGANIZER', institutionId: inst.padma.id },
      { userId: scorer.user.id, role: 'MATCH_SCORER', institutionId: inst.padma.id },
      { userId: organizer.user.id, role: 'INSTITUTION_ADMIN', institutionId: inst.meghna.id },
    ],
  });
  for (const k of ['karnaphuli', 'teesta', 'jamuna', 'surma', 'rupsha', 'gorai']) {
    const a = await mkUser(`admin.${k}`, personName(), {});
    await prisma.userRole.create({ data: { userId: a.user.id, role: 'INSTITUTION_ADMIN', institutionId: inst[k].id } });
  }
  for (const u of [instAdmin, organizer, scorer]) await prisma.playerAffiliation.create({ data: { playerId: u.player.id, institutionId: inst.padma.id, verified: true } });
  skill.set(demoPlayer.player.id, { bat: 1.25, bowl: 1.15 });

  const ROLES: PlayingRole[] = ['BATTER', 'BATTER', 'BATTER', 'BATTER', 'WICKETKEEPER', 'ALL_ROUNDER', 'ALL_ROUNDER', 'ALL_ROUNDER', 'BOWLER', 'BOWLER', 'BOWLER', 'BOWLER'];
  /** Creates a squad of players affiliated to an institution (some have login accounts). */
  const makeSquad = async (instKey: string, size: number, opts: { deptIdx?: number; hallIdx?: number; withAccounts?: number; include?: string[] }) => {
    const ids: string[] = [...(opts.include ?? [])];
    let accounts = opts.withAccounts ?? 2;
    while (ids.length < size) {
      const role = ROLES[ids.length % ROLES.length];
      const name = personName();
      let playerId: string;
      if (accounts-- > 0) {
        const uname = `${name.toLowerCase().replace(/[^a-z]/g, '.')}.${instKey}`.slice(0, 30);
        playerId = (await mkUser(uname, name, { player: { role } })).player.id;
      } else {
        playerId = (await prisma.$transaction((tx) => players.createIdentity(tx, { displayName: name, playingRole: role, isGuest: true, createdById: superAdmin.user.id, isDemo: true, battingStyle: rng() < 0.7 ? 'RIGHT_HANDED' : 'LEFT_HANDED', bowlingStyle: role === 'BATTER' || role === 'WICKETKEEPER' ? 'NONE' : pick(['PACE', 'MEDIUM', 'SPIN'] as const) }))).id;
      }
      const i = inst[instKey];
      const dept = opts.deptIdx !== undefined ? i.depts[opts.deptIdx] : i.depts.length ? pick(i.depts) : undefined;
      const hall = opts.hallIdx !== undefined ? i.halls[opts.hallIdx] : undefined;
      await prisma.playerAffiliation.create({ data: { playerId, institutionId: i.id, departmentId: dept?.id, hostelId: hall?.id, batch: `${2020 + Math.floor(rng() * 6)}`, studentId: `${instKey.toUpperCase()}-${100000 + Math.floor(rng() * 899999)}`, verified: true } });
      skill.set(playerId, roleSkill(role));
      ids.push(playerId);
    }
    return ids;
  };
  const mkTeam = async (instKey: string, name: string, short: string, scope: 'INSTITUTION' | 'DEPARTMENT' | 'HOSTEL', memberIds: string[], creator: string, extra: { departmentId?: string; hostelId?: string } = {}) => {
    const team = await prisma.team.create({ data: { institutionId: inst[instKey].id, name, shortName: short, scope, createdById: creator, isDemo: true, ...extra } });
    await prisma.teamMember.createMany({ data: memberIds.map((playerId, i) => ({ teamId: team.id, playerId, role: i === 0 ? 'CAPTAIN' : i === 1 ? 'VICE_CAPTAIN' : 'PLAYER', isSubstitute: i >= 12 })) });
    return team;
  };

  log.log('Creating players and teams…');
  // Padma halls (demo player captains Shaheed Minar Hall)
  await prisma.playerAffiliation.create({ data: { playerId: demoPlayer.player.id, institutionId: inst.padma.id, departmentId: inst.padma.depts[0].id, hostelId: inst.padma.halls[0].id, batch: '2022', studentId: 'PU-2022-0042', verified: true } });
  const padmaHallTeams = [];
  const padmaAll: string[] = [];
  for (const [hi, hall] of inst.padma.halls.entries()) {
    const ids = await makeSquad('padma', 13, { hallIdx: hi, include: hi === 0 ? [demoPlayer.player.id] : [], withAccounts: 2 });
    padmaAll.push(...ids);
    const creator = hi === 0 ? demoPlayer.user.id : instAdmin.user.id;
    padmaHallTeams.push(await mkTeam('padma', `${hall.name} XI`, hall.name.split(' ').map((w) => w[0]).join('').slice(0, 4) + 'H', 'HOSTEL', ids, creator, { hostelId: hall.id }));
  }
  // Padma department teams drawn from the same players
  const padmaDeptTeams = [];
  for (const [di, dept] of inst.padma.depts.entries()) {
    const affs = await prisma.playerAffiliation.findMany({ where: { institutionId: inst.padma.id, departmentId: dept.id, isCurrent: true } });
    let ids = affs.map((a) => a.playerId);
    if (ids.length < 12) ids = [...ids, ...padmaAll.filter((p) => !ids.includes(p))].slice(0, 13);
    padmaDeptTeams.push(await mkTeam('padma', `${dept.name.split(' ')[0]} Dept XI`, `D${di + 1}`, 'DEPARTMENT', ids.slice(0, 14), instAdmin.user.id, { departmentId: dept.id }));
  }
  // Padma university XI: best by skill
  const padmaBest = [...new Set(padmaAll)].sort((a, b) => (skill.get(b)!.bat + skill.get(b)!.bowl) - (skill.get(a)!.bat + skill.get(a)!.bowl)).slice(0, 14);
  const padmaXI = await mkTeam('padma', 'Padma University XI', 'PU', 'INSTITUTION', [demoPlayer.player.id, ...padmaBest.filter((x) => x !== demoPlayer.player.id)].slice(0, 14), instAdmin.user.id);

  const meghnaHallTeams = [];
  const meghnaAll: string[] = [];
  for (const [hi, hall] of inst.meghna.halls.entries()) {
    const ids = await makeSquad('meghna', 13, { hallIdx: hi, withAccounts: 1 });
    meghnaAll.push(...ids);
    meghnaHallTeams.push(await mkTeam('meghna', `${hall.name} Tigers`, hall.name.slice(0, 3).toUpperCase(), 'HOSTEL', ids, organizer.user.id, { hostelId: hall.id }));
  }
  const meghnaBest = [...meghnaAll].sort((a, b) => (skill.get(b)!.bat + skill.get(b)!.bowl) - (skill.get(a)!.bat + skill.get(a)!.bowl)).slice(0, 14);
  const meghnaXI = await mkTeam('meghna', 'MUET Engineers', 'MUET', 'INSTITUTION', meghnaBest, organizer.user.id);

  const instXI: Record<string, { id: string; name: string }> = {};
  for (const [k, name, short] of [['karnaphuli', 'Karnaphuli Mariners', 'KUM'], ['teesta', 'Teesta Riders', 'TUR'], ['jamuna', 'Jamuna College XI', 'JCX'], ['surma', 'Surma Strikers', 'SSS'], ['rupsha', 'Rupsha Young Stars', 'RYS'], ['gorai', 'Gorai Polytechnic XI', 'GPX']] as const) {
    const ids = await makeSquad(k, 13, { withAccounts: 1 });
    const admin = await prisma.userRole.findFirstOrThrow({ where: { institutionId: inst[k].id, role: 'INSTITUTION_ADMIN' } });
    instXI[k] = await mkTeam(k, name, short, 'INSTITUTION', ids, admin.userId);
  }

  // ------------------------------------------------------------ match persistence (same code path as live scoring)
  const keeperOf = async (teamId: string) => {
    const m = await prisma.teamMember.findMany({ where: { teamId, leftAt: null }, include: { player: true } });
    return m.find((x) => x.player.playingRole === 'WICKETKEEPER')?.playerId ?? null;
  };
  const xiOf = async (teamId: string, size = 11, allowed?: Set<string>) => {
    const mem = await prisma.teamMember.findMany({ where: { teamId, leftAt: null }, include: { player: true }, orderBy: { joinedAt: 'asc' } });
    const ids = mem.filter((m) => !allowed || allowed.has(m.playerId)).map((m) => m.player);
    const order = { BATTER: 0, WICKETKEEPER: 1, ALL_ROUNDER: 2, BOWLER: 3 } as const;
    return ids
      .sort((a, b) => (skill.get(b.id)?.bat ?? 1) - (skill.get(a.id)?.bat ?? 1))
      .slice(0, size)
      .sort((a, b) => order[(a.playingRole ?? 'ALL_ROUNDER') as keyof typeof order] - order[(b.playingRole ?? 'ALL_ROUNDER') as keyof typeof order])
      .sort((a, b) => (a.id === demoPlayer.player.id ? -1 : 0) - (b.id === demoPlayer.player.id ? -1 : 0)); // demo captain opens
  };

  let matchSeed = 1;
  const playMatch = async (
    matchId: string,
    o: { finalize?: 'FINALIZED' | 'SUBMITTED' | 'UNVERIFIED'; stopAfterEvents?: number; scorerId?: string },
  ) => {
    const m0 = await prisma.match.findUniqueOrThrow({ where: { id: matchId } });
    const allowedFor = async (teamId: string) => {
      if (!m0.tournamentId) return undefined;
      const sq = await prisma.tournamentSquadPlayer.findMany({ where: { tournamentId: m0.tournamentId, registration: { teamId } } });
      return new Set(sq.map((s) => s.playerId));
    };
    const xiA = await xiOf(m0.teamAId, m0.playersPerSide, await allowedFor(m0.teamAId));
    const xiB = await xiOf(m0.teamBId, m0.playersPerSide, await allowedFor(m0.teamBId));
    const kA = await keeperOf(m0.teamAId);
    const kB = await keeperOf(m0.teamBId);
    await prisma.matchSquad.createMany({
      data: [
        ...xiA.map((p, i) => ({ matchId, teamId: m0.teamAId, playerId: p.id, displayName: p.displayName, battingPosition: i + 1, isCaptain: i === 0, isWicketkeeper: p.id === kA })),
        ...xiB.map((p, i) => ({ matchId, teamId: m0.teamBId, playerId: p.id, displayName: p.displayName, battingPosition: i + 1, isCaptain: i === 0, isWicketkeeper: p.id === kB })),
      ],
    });
    const tossWinner = rng() < 0.5 ? m0.teamAId : m0.teamBId;
    const decision = rng() < 0.6 ? 'BOWL' : 'BAT';
    const battingFirst = decision === 'BAT' ? tossWinner : tossWinner === m0.teamAId ? m0.teamBId : m0.teamAId;
    await prisma.match.update({ where: { id: matchId }, data: { tossWinnerTeamId: tossWinner, tossDecision: decision as never } });
    const m = await scoring.loadMatch(matchId);
    const cfg: MatchConfig = engineConfig(m);
    const { events: evs } = simulateMatch(cfg, {
      battingFirst,
      order: { [m.teamAId]: xiA.map((p) => p.id), [m.teamBId]: xiB.map((p) => p.id) },
      keepers: { [m.teamAId]: xiA.some((p) => p.id === kA) ? kA : null, [m.teamBId]: xiB.some((p) => p.id === kB) ? kB : null },
      skill,
      rng: seededRng(1000 + matchSeed++),
      stopAfterEvents: o.stopAfterEvents,
    });
    await persist(m.id, evs, o.scorerId ?? scorer.user.id, o.finalize ?? 'FINALIZED');
  };

  const persist = async (matchId: string, evs: ScoringEvent[], scorerId: string, verification: 'FINALIZED' | 'SUBMITTED' | 'UNVERIFIED') => {
    const m = await scoring.loadMatch(matchId);
    const { state, annotations } = annotate(engineConfig(m), evs);
    const start = m.scheduledAt.getTime();
    await prisma.ballEvent.createMany({
      data: evs.map((ev, i) => {
        const a = annotations[i];
        return {
          matchId, seq: i, type: ev.type, payload: ev as never, createdById: scorerId, createdAt: new Date(start + i * 35_000),
          inningsNumber: a.inningsNumber, overNumber: a.overNumber, ballInOver: a.ballInOver, ballType: a.ballType, strikerId: a.strikerId, nonStrikerId: a.nonStrikerId,
          bowlerId: a.bowlerId, batRuns: a.batRuns, extraRuns: a.extraRuns, totalRuns: a.totalRuns, isBoundary: a.isBoundary, wicketType: a.wicketType as never, playerOutId: a.playerOutId,
        };
      }),
    });
    await prisma.$transaction((tx) => scoring.rebuildProjections(tx, m, state), { timeout: 30_000 });
    const r = state.result;
    const statusMap = { NOT_STARTED: 'UPCOMING', LIVE: 'LIVE', INNINGS_BREAK: 'INNINGS_BREAK', COMPLETED: 'COMPLETED', ABANDONED: 'ABANDONED' } as const;
    const done = state.status === 'COMPLETED';
    await prisma.match.update({
      where: { id: matchId },
      data: {
        status: statusMap[state.status], eventVersion: evs.length,
        resultType: r ? r.type : null, winnerTeamId: r && r.type === 'WIN' ? r.winnerTeamId : null, winMarginType: r && r.type === 'WIN' ? r.by : null,
        winMargin: r && r.type === 'WIN' ? r.margin : null, resultText: r?.text ?? null,
        verificationStatus: done ? verification : 'UNVERIFIED', finalizedAt: done && verification === 'FINALIZED' ? new Date(start + 4 * 3600_000) : null, finalizedById: done && verification === 'FINALIZED' ? instAdmin.user.id : null,
      },
    });
    if (done && verification === 'FINALIZED') {
      await events.emit({ type: 'match.finalized', matchId, actorId: instAdmin.user.id });
      await prisma.playerRatingHistory.updateMany({ where: { matchId }, data: { recordedAt: m.scheduledAt } });
    }
  };

  const at = (iso: string) => new Date(`${iso}+06:00`);
  const adminAuth = await auth(instAdmin.user.id);
  const friendly = async (instKey: string, a: string, b: string, when: string, overs = 10, extra: { venue?: string; visibility?: 'PUBLIC' | 'INSTITUTION' } = {}) =>
    matches.create(adminAuth, { institutionId: inst[instKey].id, teamAId: a, teamBId: b, scheduledAt: at(when), oversPerInnings: overs, venue: extra.venue ?? 'Central Playground', visibility: extra.visibility ?? 'PUBLIC', rules: { maxOversPerBowler: Math.ceil(overs / 5) }, isDemo: true, allowDuplicate: true }, { skipPermission: true });

  // ------------------------------------------------------------ friendlies across the year (chronological)
  log.log('Simulating friendly matches…');
  const allTeams = [...padmaHallTeams, ...meghnaHallTeams];
  const months = ['02', '03', '04', '05', '06', '07', '08', '09'];
  let k = 0;
  for (const mo of months) {
    for (let j = 0; j < 3; j++) {
      const a = allTeams[(k * 3 + j) % allTeams.length];
      let b = allTeams[(k * 5 + j * 7 + 3) % allTeams.length];
      if (b.id === a.id) b = allTeams[(allTeams.indexOf(a) + 1) % allTeams.length];
      const day = String(5 + j * 8).padStart(2, '0');
      const m = await friendly(a.institutionId === inst.padma.id ? 'padma' : 'meghna', a.id, b.id, `2026-${mo}-${day}T15:30:00`, pick([8, 10, 10, 12]));
      await playMatch(m.id, {});
    }
    k++;
  }
  // inter-institution friendlies with colleges/school
  for (const [i, [x, y, d]] of ([[instXI.jamuna.id, instXI.surma.id, '2026-03-21'], [instXI.rupsha.id, instXI.jamuna.id, '2026-05-02'], [instXI.surma.id, instXI.rupsha.id, '2026-07-18'], [instXI.jamuna.id, instXI.gorai.id, '2026-08-22'], [instXI.surma.id, instXI.jamuna.id, '2026-10-10']] as const).entries()) {
    const ownerId = (await prisma.team.findUniqueOrThrow({ where: { id: x } })).institutionId;
    const owner = Object.keys(inst).find((key) => inst[key].id === ownerId)!;
    void i;
    const m = await friendly(owner, x, y, `${d}T10:00:00`, 10);
    await playMatch(m.id, {});
  }

  // ranking snapshot "as of" early October, so the next snapshot shows movement arrows
  await rankings.publishSnapshots({ level: 'NATIONAL' });
  await prisma.rankingSnapshot.updateMany({ data: { generatedAt: at('2026-10-01T02:30:00') } });

  // ------------------------------------------------------------ Inter-University Championship (round robin, completed)
  log.log('Running Inter-University Championship…');
  const orgAuth = await auth(organizer.user.id);
  const iu = await tournaments.create(await auth(superAdmin.user.id), {
    name: 'Inter-University Cricket Championship 2026', category: 'INTER_UNIVERSITY', format: 'ROUND_ROBIN', level: 'NATIONAL', seasonId: season.id, venue: 'Padma University Central Ground',
    startsOn: at('2026-09-20T09:00:00'), endsOn: at('2026-10-05T18:00:00'), registrationDeadline: at('2026-09-15T23:59:00'), maxTeams: 8, squadMin: 11, squadMax: 15,
    matchRules: { oversPerInnings: 12, ballsPerOver: 6, playersPerSide: 11, maxOversPerBowler: 3 }, pointsRules: { win: 2, tie: 1, noResult: 1, loss: 0 },
    rulesText: '12-over matches. Win 2 points, tie/no result 1. Ties in the table are broken by net run rate.', isDemo: true,
  } as never);
  const superAuth = await auth(superAdmin.user.id);
  await tournaments.submit(superAuth, iu.id);
  for (const team of [padmaXI, meghnaXI, { id: instXI.karnaphuli.id }, { id: instXI.teesta.id }]) {
    const mem = await prisma.teamMember.findMany({ where: { teamId: team.id, leftAt: null } });
    const reg = await tournaments.register(superAuth, iu.id, { teamId: team.id, playerIds: mem.map((x) => x.playerId).slice(0, 14) }, { qualifiedFrom: 'Direct entry' });
    await tournaments.reviewRegistration(superAuth, reg.id, true);
  }
  await tournaments.generateFixtures(superAuth, iu.id, { startDate: at('2026-09-20T09:00:00'), matchesPerDay: 2 });
  for (const mm of await prisma.match.findMany({ where: { tournamentId: iu.id }, orderBy: { scheduledAt: 'asc' } })) await playMatch(mm.id, {});

  // ------------------------------------------------------------ Padma Hall Fest (group stage + knockout; final LIVE)
  log.log('Running Padma University Hall Fest…');
  const hf = await tournaments.create(orgAuth, {
    name: 'Padma University Hall Fest 2026', category: 'HALL_FEST', format: 'GROUP_STAGE_KNOCKOUT', level: 'INSTITUTION', hostInstitutionId: inst.padma.id, seasonId: season.id,
    venue: 'Padma University Central Ground', startsOn: at('2026-11-15T09:00:00'), endsOn: at('2026-12-01T18:00:00'),
    maxTeams: 6, squadMin: 11, squadMax: 15, matchRules: { oversPerInnings: 8, ballsPerOver: 6, playersPerSide: 11, maxOversPerBowler: 2 }, pointsRules: { win: 2, tie: 1, noResult: 1, loss: 0 },
    rulesText: 'Hall Fest rules: 8 overs a side, max 2 overs per bowler, free hit after a no-ball. Top 2 of each group reach the semi-finals.', isDemo: true,
  } as never);
  await tournaments.submit(orgAuth, hf.id); // goes to PENDING_APPROVAL (organizer is not the host admin)
  await tournaments.review(adminAuth, hf.id, true);
  await prisma.userRole.create({ data: { userId: scorer.user.id, role: 'MATCH_SCORER', tournamentId: hf.id } });
  for (const team of padmaHallTeams) {
    const mem = await prisma.teamMember.findMany({ where: { teamId: team.id, leftAt: null } });
    const captain = await prisma.team.findUniqueOrThrow({ where: { id: team.id } });
    const reg = await tournaments.register(await auth(captain.createdById), hf.id, { teamId: team.id, playerIds: mem.map((x) => x.playerId).slice(0, 13) });
    await tournaments.reviewRegistration(orgAuth, reg.id, true);
  }
  await prisma.tournament.update({ where: { id: hf.id }, data: { registrationDeadline: at('2026-11-10T23:59:00') } });
  await tournaments.generateFixtures(orgAuth, hf.id, { groupCount: 2, advancePerGroup: 2, startDate: at('2026-11-15T09:30:00'), matchesPerDay: 2 });
  for (let round = 0; round < 6; round++) {
    const pending = await prisma.match.findMany({ where: { tournamentId: hf.id, status: 'UPCOMING' }, orderBy: { scheduledAt: 'asc' }, include: { fixture: { include: { stage: true } } } });
    if (!pending.length) break;
    for (const mm of pending) {
      if (mm.fixture?.stage.type === 'FINAL') {
        // Final is LIVE right now for the spectator demo
        await prisma.match.update({ where: { id: mm.id }, data: { scheduledAt: new Date(Date.now() - 50 * 60_000) } });
        await playMatch(mm.id, { stopAfterEvents: 78 });
        continue;
      }
      await playMatch(mm.id, {});
    }
  }

  // ------------------------------------------------------------ Inter-Department knockout (final upcoming)
  log.log('Running Inter-Department tournament…');
  const idt = await tournaments.create(adminAuth, {
    name: 'Padma Inter-Department Cup 2026', category: 'INTER_DEPARTMENT', format: 'KNOCKOUT', level: 'INSTITUTION', hostInstitutionId: inst.padma.id, seasonId: season.id,
    venue: 'Padma University Field 2', startsOn: at('2026-10-18T09:00:00'), squadMin: 11, squadMax: 15, matchRules: { oversPerInnings: 10, ballsPerOver: 6, playersPerSide: 11, maxOversPerBowler: 2 },
    pointsRules: { win: 2, tie: 1, noResult: 1, loss: 0 }, rulesText: 'Single-elimination. Tied knockout matches are decided by a super over recorded by the organiser.', isDemo: true,
  } as never);
  await tournaments.submit(adminAuth, idt.id); // auto-approved: creator is the host institution admin
  const usedInIdt = new Set<string>();
  for (const team of padmaDeptTeams) {
    const mem = await prisma.teamMember.findMany({ where: { teamId: team.id, leftAt: null } });
    const ids = mem.map((x) => x.playerId).filter((p) => !usedInIdt.has(p)).slice(0, 13);
    if (ids.length < 11) continue;
    ids.forEach((p) => usedInIdt.add(p));
    const reg = await tournaments.register(adminAuth, idt.id, { teamId: team.id, playerIds: ids });
    await tournaments.reviewRegistration(adminAuth, reg.id, true);
  }
  await tournaments.generateFixtures(adminAuth, idt.id, { startDate: at('2026-10-18T09:30:00'), matchesPerDay: 2 });
  for (const mm of await prisma.match.findMany({ where: { tournamentId: idt.id, status: 'UPCOMING', fixture: { stage: { type: 'SEMI_FINAL' } } }, orderBy: { scheduledAt: 'asc' } })) await playMatch(mm.id, {});
  const idtFinal = await prisma.match.findFirst({ where: { tournamentId: idt.id, status: 'UPCOMING' } });
  if (idtFinal) await prisma.match.update({ where: { id: idtFinal.id }, data: { scheduledAt: at('2026-12-06T15:00:00') } });

  // ------------------------------------------------------------ national pathway: divisional & national championship open for registration
  await tournaments.create(superAuth, {
    name: 'Dhaka Divisional Campus Cricket 2026–27', category: 'DIVISIONAL', format: 'GROUP_STAGE_KNOCKOUT', level: 'DIVISION', division: 'DHAKA', seasonId: season.id,
    venue: 'Dhaka (venues TBA)', startsOn: at('2027-01-10T09:00:00'), registrationDeadline: at('2026-12-31T23:59:00'), maxTeams: 16, squadMin: 11, squadMax: 15,
    matchRules: { oversPerInnings: 15, ballsPerOver: 6, playersPerSide: 11, maxOversPerBowler: 3 }, pointsRules: { win: 2, tie: 1, noResult: 1, loss: 0 },
    rulesText: 'Divisional qualifier for the National Campus Cricket Championship. Winner and runner-up qualify.', isDemo: true,
  } as never).then((t) => tournaments.submit(superAuth, t.id));
  await tournaments.create(superAuth, {
    name: 'National Campus Cricket Championship 2027', category: 'NATIONAL_CHAMPIONSHIP', format: 'GROUP_STAGE_KNOCKOUT', level: 'NATIONAL', seasonId: season.id,
    venue: 'Venues across Bangladesh (TBA)', startsOn: at('2027-03-01T09:00:00'), registrationDeadline: at('2027-02-10T23:59:00'), maxTeams: 16, squadMin: 11, squadMax: 15,
    matchRules: { oversPerInnings: 20, ballsPerOver: 6, playersPerSide: 11, maxOversPerBowler: 4 }, pointsRules: { win: 2, tie: 1, noResult: 1, loss: 0 },
    rulesText: 'Open to verified institutions. Divisional champions qualify directly; remaining slots by approval.', isDemo: true,
  } as never).then((t) => tournaments.submit(superAuth, t.id));
  // Inter-University champion qualifies to the National Championship (demonstrates qualification workflow)
  const nat = await prisma.tournament.findFirstOrThrow({ where: { category: 'NATIONAL_CHAMPIONSHIP' } });
  const iuDone = await prisma.tournament.findUniqueOrThrow({ where: { id: iu.id } });
  if (iuDone.championTeamId) {
    try {
      await tournaments.qualify(superAuth, iu.id, iuDone.championTeamId, nat.id);
    } catch (e) {
      log.warn(`Qualification demo skipped: ${(e as Error).message}`);
    }
  }
  // a pending tournament for the approval queue
  await tournaments.create(await auth((await prisma.userRole.findFirstOrThrow({ where: { institutionId: inst.meghna.id, role: 'INSTITUTION_ADMIN' } })).userId), {
    name: 'Gazipur District Campus Cup 2027', category: 'DISTRICT', format: 'KNOCKOUT', level: 'DISTRICT', districtId: await districtId('Gazipur'), seasonId: season.id,
    startsOn: at('2027-01-20T09:00:00'), squadMin: 11, squadMax: 15, matchRules: { oversPerInnings: 12, playersPerSide: 11 }, pointsRules: { win: 2, tie: 1, noResult: 1, loss: 0 }, isDemo: true,
  } as never).then((t) => tournaments.submit(orgAuth, t.id));

  // ------------------------------------------------------------ verification pipeline states, upcoming fixtures, queues
  log.log('Creating upcoming matches, queues and demo workflow items…');
  const sub = await friendly('padma', padmaHallTeams[0].id, meghnaHallTeams[0].id, '2026-11-27T15:00:00', 10);
  await playMatch(sub.id, { finalize: 'SUBMITTED' });
  const unv = await friendly('meghna', meghnaHallTeams[1].id, meghnaHallTeams[2].id, '2026-11-28T15:00:00', 8);
  await playMatch(unv.id, { finalize: 'UNVERIFIED' });
  await prisma.matchOfficial.create({ data: { matchId: unv.id, userId: scorer.user.id, role: 'SCORER' } }).catch(() => undefined);
  for (const [a, b, d, ik] of [[padmaHallTeams[2].id, padmaHallTeams[4].id, '2026-12-03T15:30:00', 'padma'], [meghnaXI.id, padmaXI.id, '2026-12-05T10:00:00', 'meghna'], [instXI.teesta.id, instXI.karnaphuli.id, '2026-12-08T10:00:00', 'teesta'], [padmaHallTeams[0].id, padmaHallTeams[1].id, '2026-12-10T15:00:00', 'padma']] as const) {
    const m = await friendly(ik, a, b, d, 10);
    await prisma.matchOfficial.create({ data: { matchId: m.id, userId: scorer.user.id, role: 'SCORER' } }).catch(() => undefined);
  }
  // one upcoming match fully set up (squads + toss) so the scoring console can be tried immediately
  const ready = await friendly('padma', padmaHallTeams[3].id, padmaHallTeams[5].id, '2026-12-02T15:30:00', 5, { venue: 'Shapla Hall Ground' });
  for (const teamId of [ready.teamAId, ready.teamBId]) {
    const xi = await xiOf(teamId);
    const kp = await keeperOf(teamId);
    await prisma.matchSquad.createMany({ data: xi.map((p, i) => ({ matchId: ready.id, teamId, playerId: p.id, displayName: p.displayName, battingPosition: i + 1, isCaptain: i === 0, isWicketkeeper: p.id === kp })) });
  }
  await prisma.match.update({ where: { id: ready.id }, data: { tossWinnerTeamId: ready.teamAId, tossDecision: 'BAT' } });
  await prisma.matchOfficial.create({ data: { matchId: ready.id, userId: scorer.user.id, role: 'SCORER' } }).catch(() => undefined);

  // commentary on the live final
  const live = await prisma.match.findFirst({ where: { status: { in: ['LIVE', 'INNINGS_BREAK'] } }, include: { events: { where: { type: 'DELIVERY', isBoundary: true }, orderBy: { seq: 'desc' }, take: 2 } } });
  if (live) {
    await prisma.matchCommentary.createMany({
      data: [
        { matchId: live.id, text: 'Huge crowd at the Central Ground for the Hall Fest final!', textBn: 'হল ফেস্ট ফাইনালে কেন্দ্রীয় মাঠে বিশাল ভিড়!', authorId: scorer.user.id, createdAt: new Date(Date.now() - 45 * 60_000) },
        ...live.events.map((e) => ({ matchId: live.id, ballEventId: e.id, text: 'Excellent boundary through the covers!', textBn: 'কভারের মধ্য দিয়ে দারুণ বাউন্ডারি!', authorId: scorer.user.id })),
      ],
    });
  }

  // pending join request, identity claim, correction, dispute
  const newcomer = await mkUser('newcomer', 'Arnob Saha', { player: { role: 'BATTER' } });
  await prisma.institutionJoinRequest.create({ data: { userId: newcomer.user.id, institutionId: inst.padma.id, studentId: 'PU-2025-1177', message: 'First-year CSE student, opening batter.' } });
  const guest = await prisma.player.findFirst({ where: { isGuest: true, affiliations: { some: { institutionId: inst.padma.id } } } });
  if (guest) await prisma.playerVerification.create({ data: { playerId: guest.id, claimantUserId: newcomer.user.id, method: 'STUDENT_ID', evidence: 'This is my profile — student ID PU-2025-1177 (demo claim)' } });
  const subEvents = await prisma.ballEvent.findFirst({ where: { matchId: sub.id, type: 'DELIVERY', batRuns: 1 }, orderBy: { seq: 'asc' } });
  if (subEvents) {
    await prisma.scoreCorrection.create({ data: { matchId: sub.id, seq: subEvents.seq, action: 'EDIT', oldPayload: subEvents.payload as never, newPayload: { ...(subEvents.payload as object), batRuns: 2 } as never, reason: 'Scorer missed the second run (demo correction)', requestedById: scorer.user.id } });
  }
  await prisma.disputeReport.create({ data: { type: 'WRONG_SCORE', matchId: sub.id, description: 'Our team believes one boundary was recorded as a single in the 4th over. (demo dispute)', reporterId: demoPlayer.user.id } });
  await prisma.notification.createMany({
    data: [
      { userId: demoPlayer.user.id, type: 'WELCOME', title: 'Welcome to CricCampus', body: 'This is a demo account. Explore your Cricket ID, analytics and the live Hall Fest final.', link: '/me/identity' },
      { userId: instAdmin.user.id, type: 'JOIN_REQUEST', title: 'New join request', body: 'Arnob Saha wants to join Padma University', link: `/manage/institutions/${inst.padma.id}?tab=requests` },
    ],
  });

  // ------------------------------------------------------------ final ratings + current ranking snapshot
  log.log('Publishing ranking snapshot…');
  await rankings.publishSnapshots({ level: 'NATIONAL' });

  const counts = { players: await prisma.player.count(), teams: await prisma.team.count(), matches: await prisma.match.count(), events: await prisma.ballEvent.count(), tournaments: await prisma.tournament.count() };
  log.log(`Done: ${JSON.stringify(counts)}`);
  // eslint-disable-next-line no-console
  console.log(`
  ┌──────────────────────────────────────────────────────────────┐
  │ CricCampus demo accounts (DEMO DATA ONLY — change in prod)   │
  ├──────────────────────────────────────────────────────────────┤
  │ Super admin     superadmin@criccampus.test   ${ADMIN_PASSWORD}       │
  │ Institution adm admin.padma@criccampus.test  ${DEMO_PASSWORD}        │
  │ Organizer       organizer@criccampus.test    ${DEMO_PASSWORD}        │
  │ Scorer          scorer@criccampus.test       ${DEMO_PASSWORD}        │
  │ Player/captain  player@criccampus.test       ${DEMO_PASSWORD}        │
  │ Invite code for Padma University (Demo): PADMA2026           │
  └──────────────────────────────────────────────────────────────┘`);
  void randomToken;
  await app.close();
}

main().catch((e) => {
  // eslint-disable-next-line no-console
  console.error(e);
  process.exit(1);
});
