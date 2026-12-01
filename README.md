# CricCampus 🏏

> **Bangladesh's National Campus Cricket Ecosystem**
> *Your Campus. Your Team. Your Cricket Legacy.* · *Connecting Campuses. Discovering Talent. Building Cricket Communities.*

CricCampus is a full-stack platform for universities, colleges, schools, residential halls and clubs. It covers ball-by-ball live scoring, a public spectator mode, permanent Digital Cricket IDs with QR verification, transparent national rankings, Hall Fest and inter-university tournaments, player analytics, and a national admin console.

| | |
|---|---|
| **Frontend** | Next.js 15 (App Router), React 19, TypeScript, Tailwind CSS 4, Recharts, Socket.IO client |
| **Backend** | NestJS 11, TypeScript, REST and Swagger, Socket.IO (WebSockets), Zod validation |
| **Database** | PostgreSQL 15+ with Prisma 7 (55 tables, migrations included) |
| **Scoring engine** | `packages/scoring-engine`: pure TypeScript, event-sourced, shared by the API and the tests |
| **Tests** | 82 engine tests (including a 1,000-match randomized reconciliation test) and 7 end-to-end API scenarios against real PostgreSQL |

---

## ⚡ Quick start (Windows + VS Code)

### 1. Install the prerequisites (once)

1. **Node.js 22 LTS** from https://nodejs.org (any version ≥ 20.19 works)
2. **PostgreSQL**. Choose ONE option:
   - **Option A (recommended for an 8 GB laptop):** the PostgreSQL 16 installer from https://www.postgresql.org/download/windows/. Remember the password you set for the `postgres` user.
   - **Option B:** Docker Desktop, then run `npm run db:up` (it starts only Postgres).

### 2. Create the database (Option A only)

Open **SQL Shell (psql)** from the Start menu, log in as `postgres`, then run:

```sql
CREATE USER criccampus WITH PASSWORD 'change_me_locally' CREATEDB;
CREATE DATABASE criccampus OWNER criccampus;
```

If you prefer a different password, change `DATABASE_URL` in `.env` after step 3.

### 3. Install, set up and run

Unzip the project, open the folder in VS Code, then open a terminal (Ctrl + `):

```bash
npm install
npm run setup      # creates .env, builds the engine, Prisma client, migrations, demo data
npm run dev        # starts the API (port 4000) and the website (port 3000)
```

| What | Where |
|---|---|
| Website | http://localhost:3000 |
| API docs (Swagger) | http://localhost:4000/api/docs |
| Live demo match | Home page → "Live now" (the Hall Fest final is in progress) |

### Demo accounts (local demo data only)

| Role | Email | Password |
|---|---|---|
| Super admin | `superadmin@criccampus.test` | `Admin@1234` |
| Institution admin (Padma University) | `admin.padma@criccampus.test` | `Demo@1234` |
| Tournament organiser | `organizer@criccampus.test` | `Demo@1234` |
| Match scorer | `scorer@criccampus.test` | `Demo@1234` |
| Player / hall captain | `player@criccampus.test` | `Demo@1234` |

The invitation code for *Padma University (Demo)* is **`PADMA2026`**. All demo institutions, people and results are fictional and marked **"Demo data"** in the UI.

**Try it:** log in as `scorer`, open Dashboard, then "Matches you score". The *Shapla Hall vs Kadam Hall* match is ready with squads and toss. Score a few balls, then open the public link in another browser to watch the updates arrive in real time.

---

## 🇧🇩 বাংলায় দ্রুত নির্দেশনা

1. **Node.js 22** এবং **PostgreSQL 16** ইনস্টল করুন (অথবা Docker Desktop ব্যবহার করে `npm run db:up`).
2. psql-এ উপরের দুটি SQL কমান্ড চালিয়ে ডাটাবেস তৈরি করুন।
3. VS Code-এ ফোল্ডার খুলে টার্মিনালে চালান: `npm install` → `npm run setup` → `npm run dev`
4. ব্রাউজারে খুলুন **http://localhost:3000**। ডেমো লগইন: `player@criccampus.test` / `Demo@1234`
5. উপরের মেনুর **বাংলা** বাটনে ক্লিক করলে ইন্টারফেস বাংলায় চলে যাবে।

---

## 🧭 Feature map

| Area | Where in the app |
|---|---|
| Registration, login, email verification, password reset, profile and photo | `/register`, `/login`, `/me/profile` |
| Digital Cricket ID (`CC-BD-YYYY-NNNNNN`), QR, downloadable card, privacy | `/me/identity`, `/players/[cricketId]`, `/verify/[token]` |
| Institutions: multi-tenant, invite codes, join requests, departments and halls, roles, verification | `/institutions`, `/manage/institutions/[id]` |
| Teams: squad, captain and vice-captain, substitutes, invitations, guest players | `/teams`, `/teams/[id]` |
| Match creation (5/6/8/10/12/15/20/custom overs), playing XI, toss, officials | `/matches/new`, `/matches/[id]/setup` |
| **Ball-by-ball scoring console**: extras, all dismissals, free hit, undo, edit past ball, retire, penalty, mid-over bowler change | `/matches/[id]/score` |
| Live spectator mode: WebSocket, auto-reconnect and polling fallback, commentary, scorecard, sharing, QR, image card | `/live`, `/match/live/[slug]` |
| Result verification: submit → finalize → (dispute / reopen); correction approval workflow | match setup, `/admin/corrections` |
| Player analytics, development dashboard, comparison | `/players/[id]` → Analytics, `/me/analytics`, `/compare` |
| National rankings (Top 100 batters, bowlers, all-rounders, fielders, consistency, rising stars, emerging; teams, universities, colleges, schools, halls, hostels, departments) with filters | `/rankings`, `/methodology` |
| Tournaments: knockout, round robin, group stage, group + knockout, league; approvals, registration, eligibility, fixtures, points table, NRR, bracket, awards, qualification | `/tournaments`, `/tournaments/[slug]` |
| National Championship pathway (district → division → national) | `/championship` |
| Dashboards: platform, national, institution, player | `/`, `/national`, `/institutions/[slug]`, `/dashboard` |
| National Super Admin: verification centre, tournament approvals, ranking formula admin and snapshots, disputes, monitoring, suspicious activity, audit log, users | `/admin/*` |
| English / বাংলা toggle, dark / light theme, Asia/Dhaka times, mobile-first | header |

See [`docs/FEATURES.md`](docs/FEATURES.md) for the full requirement-by-requirement checklist, including what is intentionally out of scope. See [`docs/PLAN.md`](docs/PLAN.md) for the architecture.

---

## 🛠 Commands

| Command | What it does |
|---|---|
| `npm run setup` | One-time setup (add `-- --no-seed` to skip demo data) |
| `npm run dev` | API and website in watch mode |
| `npm test` | Engine tests and API end-to-end tests (needs the database) |
| `npm run db:seed:reset` | Wipe and recreate the demo data |
| `npm run db:migrate` | Apply migrations (`prisma migrate deploy`) |
| `npm run build` then `npm start` | Production build and start |
| `npm run db:up` | Start PostgreSQL in Docker |
| `docker compose --profile full up --build` | Run Postgres, API and web all in containers |

VS Code tasks (Terminal → Run Task) and a debug configuration for the API are included in `.vscode/`.

---

## 🔒 Security model (summary)

- Passwords are hashed with bcrypt (cost 12). JWT access tokens and rotating refresh tokens are stored in **httpOnly SameSite cookies**, with a CSRF header required on cookie-authenticated writes.
- **Scoped RBAC**: roles can be global, per institution or per tournament. All authorization rules live in `apps/api/src/common/access.service.ts`.
- **Institution isolation**: admins manage only their own institution. Private and institution-only matches are hidden from outsiders, and student IDs, emails and phone numbers never appear publicly.
- Only assigned scorers and managers can score. Writes use row locks and an `expectedVersion` optimistic lock, so double-taps and two scorers can't corrupt a match.
- Only **finalized** matches feed statistics, ratings, standings and rankings. Corrections after finalization need a second person's approval, and every scoring action is written to the append-only audit log.
- Other protections: rate limiting (strict on auth), Helmet headers, Zod validation on every input, and image uploads checked by file content with random names and a size limit. Prisma queries are parameterised, which prevents SQL injection.

---

## 🧱 Project layout

```
criccampus/
├─ packages/scoring-engine/   Event-sourced cricket engine, ratings, fixtures, NRR (+ tests)
├─ apps/api/                  NestJS API
│  ├─ prisma/                 schema.prisma + migrations
│  ├─ src/common/             RBAC, audit, events, jobs, uploads, mailer, cache
│  ├─ src/modules/            auth, users, institutions, players, teams, matches (scoring + live gateway),
│  │                          stats, rankings, tournaments, analytics, dashboard, admin
│  ├─ src/seed/               realistic demo data generated ball-by-ball through the real engine
│  └─ test/                   end-to-end API tests
├─ apps/web/                  Next.js app (47 routes)
├─ docs/                      PLAN.md (architecture) · FEATURES.md (requirements checklist)
├─ scripts/setup.mjs          cross-platform setup
└─ docker-compose.yml
```

## ❓ Troubleshooting

- **`npm run setup` fails at "Apply database migrations"**: Postgres isn't running, or the password in `DATABASE_URL` (`.env`) is wrong.
- **Port 3000 or 4000 already in use**: close the other app, or change `API_PORT`, `PUBLIC_WEB_URL` and `CORS_ORIGINS` in `.env`.
- **Live page says "Offline – polling"**: the browser can't open a WebSocket to `localhost:4000`. Updates still arrive every 10 seconds. Set `NEXT_PUBLIC_WS_URL` if the API runs elsewhere.
- **Emails**: without SMTP settings, verification and reset links are printed in the API terminal, and also shown on screen in development.
