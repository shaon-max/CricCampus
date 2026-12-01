# CricCampus: Architecture

This plan is the "First Action" output both specification prompts ask for (the Master Prompt and the National Expansion Prompt). It covers what exists, the architecture, the database relationship plan, the modules, the phased roadmap and the risks.

---

## 1. Status

All phases (Master 1–9 and Expansion A–H) are implemented. The requirement-by-requirement checklist, including documented limitations, is in [`FEATURES.md`](FEATURES.md). Setup and usage are in the root [`README.md`](../README.md).

## 2. System architecture

```
                         ┌───────────────────────────────┐
  Browser / mobile  ───► │ apps/web  (Next.js, TS, Tailwind, Recharts, next-intl en/bn) │
                         └──────────────┬────────────────┘
                                REST (JSON) │ WebSocket (Socket.IO, room per match)
                         ┌──────────────▼────────────────┐
                         │ apps/api  (NestJS, TS)          │
                         │  Auth · Users · Institutions ·  │
                         │  Players · Teams · Matches ·    │
                         │  Scoring ─────► @criccampus/    │
                         │  Tournaments    scoring-engine  │
                         │  Rankings · Analytics · Admin · │
                         │  Notifications · AuditLog       │
                         └───┬──────────────┬──────────────┘
                             │ Prisma       │ in-process jobs & cache today; Redis optional for scale-out
                      ┌──────▼─────┐   ┌────▼────┐
                      │ PostgreSQL │   │  Redis  │
                      └────────────┘   └─────────┘
```

**Key decisions**

1. **The scoring engine is a pure TypeScript package with no framework.** The API, the tests and (later) an offline scorer in the browser all run the *same* code. This meets "no duplicate scoring engine" (Expansion §7).
2. **Event sourcing for matches.** `BallEvent` rows are the only source of truth. The full match state is `replay(config, events)`. Undo deletes the last event. An edit replaces event *n* and replays. If the corrected history becomes impossible (e.g. a later ball now has no batter), the edit is **rejected** rather than silently producing a wrong scorecard.
3. **The scoring write path** (one Postgres transaction):
   `lock Match row (SELECT … FOR UPDATE)` → `check expectedVersion = Match.eventVersion` (rejects double-taps and two scorers at once) → `replay(events + new)` (validates) → `insert BallEvent` → `rebuild projections` (innings, batting, bowling, partnerships, FOW) → `eventVersion++` → `AuditLog` → *after commit* emit the `scoreboard()` snapshot to the match's socket room.
4. **Trust pipeline for rankings.** A match goes `UNVERIFIED → SUBMITTED → FINALIZED` (or `DISPUTED`). Only `FINALIZED` matches feed `PlayerStatistics`, ratings and national rankings. Any correction to a finalized match moves it back to `DISPUTED` and queues a recalculation job. Cancelled and abandoned matches never count.
5. **Multi-tenancy** uses row-level `institutionId` and scoped `UserRole` rows (role + optional institution/tournament). A NestJS guard resolves the caller's scopes, and every repository query is filtered by them. Public endpoints only return `visibility = PUBLIC` data with private fields removed.
6. **Low bandwidth.** Spectators receive a small scoreboard snapshot (about 1–2 KB) per ball, not the full scorecard. On reconnect, the client sends its last `eventVersion` and gets a fresh snapshot. If sockets fail, the client polls an ETag-cached `/public/matches/:slug/scoreboard`.

---

## 3. Database relationship plan

55 models in `schema.prisma`. The core relationships:

```
User 1─0..1 Player (cricketId CC-BD-YYYY-NNNNNN, permanent)
User 1─* UserRole *─0..1 Institution | Tournament           (scoped RBAC)
Player 1─* PlayerAffiliation *─1 Institution (─0..1 Department, Hostel)  (history; identity survives transfers)
Player 1─* PlayerQRCode / PlayerVerification / PlayerAchievement
Institution 1─* Department, Hostel, Team, Match;  *─1 District (Division enum)
Team 1─* TeamMember *─1 Player
Match *─1 Team(A), Team(B), Institution, Tournament?;  1─0..1 Fixture
Match 1─* MatchSquad (UNIQUE matchId+playerId → a player can't appear twice in one match)
Match 1─* BallEvent (UNIQUE matchId+seq)  ← SOURCE OF TRUTH
Match 1─* MatchInnings 1─* BattingInnings | BowlingInnings | FieldingInnings | Partnership | FallOfWicket   ← projections
Match 1─* ScoreCorrection, MatchCommentary (─0..1 BallEvent), MatchShare, DisputeReport
Tournament 1─* TournamentStage 1─* TournamentGroup;  Stage 1─* Fixture
Tournament 1─* TournamentRegistration 1─* TournamentSquadPlayer (UNIQUE tournamentId+playerId → one team per tournament)
Tournament 1─* TournamentTeam, PointsTableEntry, TournamentAward, TournamentQualification
Player 1─* PlayerStatistics (scope CAREER|SEASON|TOURNAMENT|INSTITUTION)
Player 1─* PlayerRating (per category) ─* RatingFormula (versioned);  PlayerRatingHistory
RankingCategory 1─* RankingSnapshot (immutable) 1─* RankingEntry (with explanation JSON)
```

**Historical accuracy.** Team names (`Match.teamANameSnapshot`) and player names (`MatchSquad.displayName`) are copied at match time. Projections reference `playerId`, never the current team.

**Postgres-specific follow-up for the first migration.** Prisma cannot express `NULLS NOT DISTINCT`. The first migration needs raw SQL so that nullable composite keys behave as unique: `UserRole(userId, role, institutionId, tournamentId)` and `PointsTableEntry(tournamentId, groupId, teamId)`. Postgres 15+ is required.

---

## 4. Module breakdown (apps/api)

| Module | Responsibility | Key endpoints / events |
|---|---|---|
| Auth | register, login, refresh rotation, logout, email verify, reset | `/auth/*` |
| Users | profile, avatar (type and size checks, re-encoded) | `/users/me` |
| Institutions | CRUD, invite codes, join requests, verification | `/institutions`, `/institutions/:id/join-requests` |
| Departments / Hostels | per-institution CRUD | nested under institution |
| Players | identity, cricketId generation, affiliations, privacy, QR, claims | `/players/:cricketId` (public) |
| Teams | squad, captaincy, invitations | `/teams` |
| Matches | create, toss, playing XI, officials, visibility, finalize | `/matches` |
| **Scoring** | append / undo / edit (approval workflow), replay, projections | `POST /matches/:id/events` with `expectedVersion` |
| Live (gateway) | Socket.IO rooms `match:<slug>`, snapshot broadcast | `scoreboard`, `commentary`, `result` |
| Commentary | scorer/commentator notes linked to a ball | `/matches/:id/commentary` |
| Tournaments | create, approval, registration, squads, stages, fixtures, standings, awards | `/tournaments` |
| Statistics | aggregation jobs from finalized matches | in-process `EventsService` (`match.finalized`) |
| Ratings / Rankings | formula versions, ratings, snapshots, explanations | `/rankings`, admin `/admin/rating-formulas` |
| Analytics | player dashboards, comparisons, insights | `/players/:id/analytics`, `/compare` |
| Notifications | in-app (email later) | `/notifications` |
| Admin | national dashboard, verification centre, disputes, corrections | `/admin/*` |
| AuditLog | append-only writer used by every module | internal |

---

## 5. Phased roadmap

Master Prompt phases are numbered 1–9 and Expansion phases A–H. They are merged here so that nothing gets built twice.

| # | Phase | Deliverable / exit criteria |
|---|---|---|
| 1 + A | Architecture and schema | ✅ This document, schema (55 models) |
| 4-core | **Scoring engine** | ✅ 73 tests, including a 2,000-match randomized reconciliation test |
| 2 | Auth, profiles, institutions, RBAC guard | NestJS app, Docker Postgres, migrations, seed (8 divisions / 64 districts, demo institutions flagged `isDemo`) |
| 3 + B | Players, Cricket ID, QR, teams | cricketId sequence, public card page, QR verify, claim workflow |
| 4 | Match setup and scoring API | transactional write path, optimistic locking, correction approval, scorer UI (big-button, mobile-first) |
| 5 + E | Live scoreboard and spectator mode | Socket.IO, reconnect/resync, polling fallback, commentary, share links and QR, OG image cards |
| 6 + C | Stats, ratings, national rankings | aggregation jobs, versioned formula, Bayesian shrinkage, snapshots, explanations |
| 7 + D | Tournaments and Hall Fest | fixture generators (round robin by circle method, knockout with byes, group → knockout), approvals, awards, district → division → national qualification |
| F | Advanced analytics | form index, consistency, comparison, development dashboard (measured vs inferred clearly labelled) |
| 8 + G | National admin, notifications | verification centre, disputes, corrections queue, monitoring |
| 9 + H | Hardening | e2e tests (Playwright), tenancy tests, rate limits, load test on the socket gateway, backups, README |

---

## 6. Rating methodology (draft for Phase 6)

All parameters live in `RatingFormula.config` (versioned) and every rating stores a `breakdown` JSON:

- **Per-match impact** is computed against the *match context*: runs relative to the match run rate, strike rate relative to the match average, wickets weighted by batting position of the dismissed batter, economy relative to the match economy.
- **Shrinkage for small samples.** `rating = (n·playerMean + k·prior) / (n + k)`, where *k* (for example 5 innings) is configurable. One brilliant innings cannot top the table.
- **Consistency** is 1 − coefficient of variation of match impact over the last *N* matches.
- **Recency** uses an exponential decay weight (half-life configurable).
- **Competition level** is a multiplier by tournament level (Institution < District < Division < National). It applies only where that data exists.
- **Qualification** is set per `RankingCategory`: minimum matches and innings. Unqualified players get a rating but no rank.
- **Output** is scaled 0–100 by a logistic transform, and each component is shown on the profile.

---

## 7. Technical risks and mitigations

| Risk | Mitigation |
|---|---|
| Scoring disputes from law edge-cases | Laws are encoded with explicit validation and tests. Edge cases go to the `crossed` / `isBoundary` overrides instead of being guessed. |
| Two scorers or flaky mobile double-submits | `expectedVersion` optimistic lock plus a row lock. The client keeps a local queue keyed by version. |
| Editing an early ball invalidates later ones | Replay validation rejects the edit, and the UI shows the failing event index. |
| Fake matches and inflated stats | `FINALIZED` gate, institution-verified teams, dispute workflow, duplicate-player checks (studentId uniqueness, claims), anomaly flags. |
| Ranking recompute cost at national scale | Incremental per-player updates on finalize, nightly full rebuild via BullMQ, cached public leaderboards. |
| WebSocket scale on Hall Fest final day | Snapshot-only payloads (Socket.IO Redis adapter when scaling to several API instances), polling fallback with ETag. |
| Tenant data leaks | A central scope guard plus repository helpers that *require* a scope, and integration tests that try cross-tenant reads. |
| Developer laptop with 8 GB RAM | Run only Postgres in Docker (or install it natively). Run Next.js and Nest natively, never all of it in containers. |
| Bangla rendering and number formats | `next-intl` with `bn` messages and `Intl.NumberFormat('bn-BD')`, behind a toggle. Dates in `Asia/Dhaka`. |
| Super Over / DLS | The engine allows extra innings types later. Super Over is planned; DLS is out of scope (it needs licensed tables). |

---

## 8. Scoring rules implemented (engine reference)

| Event | Team runs | Legal ball? | Batter runs / balls | Bowler charged | Extras bucket |
|---|---|---|---|---|---|
| 0–7 off bat | n | ✔ | +n / +1 | n | n/a |
| Wide (+r run) | 1 + r | ✘ | n/a / 0 | 1 + r | wides |
| No-ball (+n off bat) | 1 + n | ✘ | +n / +1 | 1 + n | no-balls (1) |
| No-ball (+r byes/leg-byes) | 1 + r | ✘ | 0 / +1 | 1 | no-balls (1), byes/leg-byes (r) |
| Bye / leg-bye r | r | ✔ | 0 / +1 | 0 | byes / leg-byes |
| Penalty | 5 (configurable) | n/a | n/a | 0 | penalties |

- **Strike** changes on an odd number of runs *physically run* (boundaries are not run), then ends swap at the end of each over. After a catch, the new batter is on strike (MCC 2022, Law 18.11, configurable).
- **Bowler credit:** bowled, caught, LBW, stumped and hit wicket. Run out, retired out, obstructing the field and hit ball twice are *not* credited.
- **Off a no-ball or on a free hit**, only run out, obstructing the field and hit ball twice are possible. **Off a wide**, only run out, stumped, hit wicket and obstructing the field are possible.
- **Maiden:** a complete over with 0 runs charged to the bowler (byes don't spoil it; wides and no-balls do; split overs are never maidens).
- **Innings ends** on all out (team size − 1), overs complete, target reached (even mid-over or off a wide), or manually.
- **Result:** win by wickets (with balls left), win by runs, tie, or no result (abandoned).
