# CricCampus: requirements checklist

This file maps every section of the **Master Development Prompt** and the **National Expansion Prompt** to the implementation.

**Legend**

- ✅ means implemented and exercised by tests or the seeded demo.
- 🟨 means implemented with a documented limitation.
- 🔮 means designed as a future-compatible module. It is listed in the expansion prompt §11 as future work and is not presented as done.

## Master Prompt

| § | Requirement | Status | Implementation |
|---|---|---|---|
| 2 | 7 user roles with RBAC | ✅ | `RoleName` enum and scoped `UserRole` (global / institution / tournament). Rules live in `AccessService`. |
| 3 | Register, login, logout, forgot/reset password, email verification, profile, photo, unique username, optional student ID, institution/department/batch/hall, role and styles | ✅ | `modules/auth`, `modules/users`, `/register`, `/me/profile` |
| 3 | Join via invitation code or request; prevent duplicate profiles and unauthorized access | ✅ | invite codes, join requests with approval, student ID unique per institution, guest-profile claim workflow |
| 4 | Multi-tenant institutions (university, college, school, department, hall, hostel, club) with their own dashboards, teams, matches, tournaments and leaderboards | ✅ | `Institution`, `Department` and `Hostel` models, the `/institutions/[slug]` dashboard, and leaderboard filters |
| 4 | Data isolation between institutions | ✅ | admin-only endpoints, member-only visibility, private fields hidden, cross-tenant tests in `test/e2e.test.ts` |
| 5 | Teams: logo, scope, squad, captain/VC, substitutes, stats, history, invitations; squad selection per match; no duplicate player in a match | ✅ | `TeamMember` and `TeamInvitation`; `MatchSquad @@unique([matchId, playerId])` plus a server check |
| 6 | Ball-by-ball engine: 0–6 runs, wide, no-ball, bye, leg-bye, penalty; bowled, caught, LBW, run out, stumped, hit wicket, retired out, obstructing, hit ball twice | ✅ | `packages/scoring-engine/src/engine.ts` |
| 6 | Run rate, required run rate, extras, batter and bowler figures, strike rotation, bowling changes, partnerships, fall of wickets, maidens, economy, strike rate, bowling average/SR, innings break, result | ✅ | engine state plus `selectors.ts` |
| 6 | The 10 critical scoring rules | ✅ | 82 engine tests, including a 1,000-match random reconciliation test |
| 6 | Event-based, validated, transaction-safe, undo, edit previous ball, audit history | ✅ | `BallEvent` is the source of truth; row lock plus `expectedVersion`; `undo`, `PUT events/:seq`, `ScoreCorrection`, `AuditLog` |
| 7 | 5/6/8/10/12/15/20/custom overs; configure teams, XI, date, venue, toss, officials, status; statuses Upcoming/Live/Innings Break/Completed/Abandoned/Cancelled; target, chase, tie, result | ✅ | `/matches/new`, `/matches/[id]/setup` |
| 7 | Super Over (future-compatible) | 🟨 | Knockout ties are decided by the organiser recording the super-over winner (`POST /fixtures/:id/winner`). Super-over innings are not scored ball by ball yet; the engine's innings array is ready for it. |
| 8 | Real-time scoreboard (WebSockets), public without login, mobile-optimized | ✅ | Socket.IO `/live` gateway; `/match/live/[slug]` |
| 9 | Batting, bowling and fielding stats | ✅ | `PlayerStatistics` (career, season, tournament, institution), rebuilt from finalized matches |
| 9 | 0–100 explainable, configurable rating with small-sample protection; batting, bowling, all-rounder and overall ratings | ✅ | `rating.ts` (shrinkage, recency, consistency, competition level); breakdown shown in the UI; `/methodology` |
| 10 | Leaderboards (runs, wickets, SR, economy, all-rounders, rated, consistent, fielders, teams, departments, hostels, institutions) with filters and minimum innings/matches | ✅ | `LeaderboardService`; `/rankings` (incl. Custom stats) |
| 11 | Tournaments: Hall Fest, inter-department/hall/university, friendly league, knockout, round robin; registration, groups, fixtures, scheduling, points table, NRR, semis, finals, champion, awards | ✅ | `TournamentsService`; `/tournaments/[slug]` |
| 12 | Main, player and institution dashboards with charts | ✅ | `/`, `/dashboard`, `/institutions/[slug]`, `/national` |
| 13 | Premium dark/light UI, landing page with all 9 sections, demo data clearly marked | ✅ | `app/page.tsx`; "Demo data" badges driven by `isDemo` flags |
| 14 | Next.js, NestJS, PostgreSQL, Prisma, JWT, Swagger, Docker, env vars, migrations, seed | ✅ | Docker files are provided but were not built in the development sandbox (see Known limitations) |
| 16 | Bangla/English, Asia/Dhaka, BD date formats, low-bandwidth, share links, QR codes | 🟨 | Navigation, landing page, match centre and commentary are bilingual. Some deep admin and form labels are still English, and the i18n dictionary (`lib/i18n.tsx`) is ready for more strings. |
| 17 | Hashing, validation, authorization, rate limiting, secure uploads, SQLi/XSS/CSRF protection, isolation, audit, transactions, approval workflow for corrections | ✅ | see README "Security model" |
| 18 | Tests: deliveries, wides, no-balls, byes, run-outs, dismissals, overs, strike, innings, target, result, stats aggregation, ratings, points, NRR, multi-tenant authorization | ✅ | `packages/scoring-engine/test`, `apps/api/test/e2e.test.ts` |

## National Expansion Prompt

| § | Requirement | Status | Implementation |
|---|---|---|---|
| 1 | Nationwide architecture (all 8 divisions and 64 districts) | ✅ | `District` model seeded with Bangla names; division/district filters |
| 2 | Permanent unique Cricket ID `CC-BD-YYYY-NNNNNN` from a database sequence; never reused or editable | ✅ | `PlayersService.createIdentity` |
| 2 | Premium card, QR, public URL, downloadable PNG, QR verification, verified stats, recent form, achievements, privacy controls, ID stable across institution changes | ✅ | `DigitalCard`, `/verify/[token]`, `PlayerAffiliation` history |
| 2 | Prevent false identity claims | ✅ | revocable QR tokens; claim → institution-admin approval; one account per profile |
| 3 | National Top 100 (batters, bowlers, all-rounders, overall), best fielders, most consistent, rising stars, emerging | ✅ | `RankingCategory` + `/rankings` |
| 3 | Institutional rankings (universities, colleges, schools, halls, hostels, departments, teams) | ✅ | `LeaderboardService.units/teams` with an explained formula |
| 3 | Filters: national, division, district, institution, department, hostel, tournament, season, date range | ✅ | API supports all of them; the UI exposes the most used, and every one works via query string |
| 3 | Integrity: finalized-only, cancelled excluded, duplicate-submission prevention, recalculation on correction, historical snapshots, audit, ranking admin panel | ✅ | finalize pipeline, domain events, `RankingSnapshot` (nightly cron at 02:30 Dhaka plus manual), `/admin/rankings` |
| 4 | Tournament categories and levels, organiser features, all formats, automation, awards, national championship and qualification, concurrent tournaments isolated | ✅ | `/tournaments/*`, `/championship`. Player-tournament uniqueness enforced by `TournamentSquadPlayer @@unique([tournamentId, playerId])` |
| 4 | Fair Play award | 🟨 | Conduct isn't captured in scorecards, so the organiser assigns it manually |
| 5 | Unique match URL, public access, live interface, commentary linked to events, auto-reconnect, loading states, ball animations, result notifications, sharing (URL, QR, card, scorecard, standings, text summary), public vs private access, caching, graceful fallback | ✅ | `/match/live/[slug]`, `lib/live.ts` (ETag-style `?v=` polling fallback) |
| 6 | Batting, bowling and fielding analytics; consistency, impact, form, trend, contributions, all-round index; all charts; comparison of 2–4 players with fair rates; development dashboard with measured vs inferred insights | ✅ | `AnalyticsController`, `PlayerAnalytics`, `/compare`, `/me/analytics` |
| 8 | Super Admin: institutions, verification, suspension, rankings, tournament approvals, monitoring, disputes, corrections, reports, suspicious activity, ranking rules | ✅ | `/admin/*` |
| 9 | Expansion entities | ✅ | all present in `schema.prisma`. `PlayerIdentity` and `PlayerRating` are folded into `Player` and `PlayerRating` to avoid duplication. |
| 11 | Talent discovery, scouting, recruitment, certificates, news, institution-vs-institution comparison, annual awards, event calendar | 🔮 | Not built (marked "future" in the prompt). Ratings, rankings, public profiles and awards already provide the data foundation. |
| 12 | Background jobs for ranking recalculation; caching for public leaderboards | 🟨 | In-process serial job queue and TTL cache. For multiple API instances, swap in BullMQ/Redis and the Socket.IO Redis adapter; the `EventsService` and `JobsService` contracts are designed for that. |
| 12 | Backup and recovery | 🟨 | Use standard `pg_dump`. Any match can be fully rebuilt from its `BallEvent` log, and ratings and rankings can be recalculated from verified matches (`/admin/rankings` → Recalculate). |

## Known limitations (honest list)

1. **Email** is sent only when SMTP settings are configured. Otherwise links are printed in the API console and shown in development.
2. **Super Over** ball-by-ball scoring and **DLS** are not implemented. DLS requires licensed tables.
3. **Penalty runs** can be awarded to the batting side only.
4. **Offline scoring**: the scorer needs a connection. Double submits and races are blocked server-side, but there is no offline queue on the device.
5. **Docker**: the compose file and Dockerfiles are provided but were not built here. Native setup (README) is the tested path.
6. **Bangla localization** covers the main navigation, landing page, match centre and commentary. Extending it means adding keys to `apps/web/lib/i18n.tsx`.
