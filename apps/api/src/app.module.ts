import { Controller, Get, Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ScheduleModule } from '@nestjs/schedule';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { AccessModule } from './common/access.service';
import { AuditModule } from './common/audit.service';
import { Public } from './common/auth.decorators';
import { EventsModule } from './common/events.service';
import { JobsModule } from './common/jobs.service';
import { MailerModule } from './common/mailer.service';
import { PrismaModule, PrismaService } from './prisma/prisma.service';
import { AdminController } from './modules/admin/admin.controller';
import { AnalyticsController } from './modules/analytics/analytics.controller';
import { AuthController } from './modules/auth/auth.controller';
import { AuthGuard } from './modules/auth/auth.guard';
import { AuthService } from './modules/auth/auth.service';
import { DashboardController } from './modules/dashboard/dashboard.controller';
import { InstitutionsController } from './modules/institutions/institutions.controller';
import { InstitutionsService } from './modules/institutions/institutions.service';
import { LiveGateway } from './modules/matches/live.gateway';
import { MatchesController } from './modules/matches/matches.controller';
import { MatchesService } from './modules/matches/matches.service';
import { ScoringService } from './modules/matches/scoring.service';
import { PlayersController } from './modules/players/players.controller';
import { PlayersService } from './modules/players/players.service';
import { LeaderboardService } from './modules/rankings/leaderboard.service';
import { RankingsController } from './modules/rankings/rankings.controller';
import { RankingsService } from './modules/rankings/rankings.service';
import { PerfService } from './modules/stats/perf.service';
import { StatsService } from './modules/stats/stats.service';
import { TeamsController } from './modules/teams/teams.controller';
import { TournamentsController } from './modules/tournaments/tournaments.controller';
import { TournamentsService } from './modules/tournaments/tournaments.service';
import { UsersController } from './modules/users/users.controller';
import { UsersService } from './modules/users/users.service';

@Controller('health')
class HealthController {
  constructor(private readonly prisma: PrismaService) {}
  @Public()
  @Get()
  async health() {
    await this.prisma.$queryRaw`SELECT 1`;
    return { ok: true, service: 'criccampus-api', time: new Date().toISOString() };
  }
}

@Module({ providers: [UsersService], controllers: [UsersController], exports: [UsersService] })
class UsersModule {}

@Module({ providers: [InstitutionsService], controllers: [InstitutionsController], exports: [InstitutionsService] })
class InstitutionsModule {}

@Module({ providers: [PerfService, StatsService], exports: [PerfService, StatsService] })
class StatsModule {}

@Module({ imports: [InstitutionsModule, StatsModule], providers: [PlayersService], controllers: [PlayersController], exports: [PlayersService] })
class PlayersModule {}

@Module({ imports: [UsersModule, PlayersModule, InstitutionsModule], providers: [AuthService], controllers: [AuthController] })
class AuthModule {}

@Module({ controllers: [TeamsController] })
class TeamsModule {}

@Module({ providers: [MatchesService, ScoringService, LiveGateway], controllers: [MatchesController], exports: [MatchesService, ScoringService, LiveGateway] })
class MatchesModule {}

@Module({ imports: [StatsModule], providers: [LeaderboardService, RankingsService], controllers: [RankingsController], exports: [LeaderboardService, RankingsService] })
class RankingsModule {}

@Module({ imports: [MatchesModule, StatsModule, RankingsModule], providers: [TournamentsService], controllers: [TournamentsController] })
class TournamentsModule {}

@Module({ imports: [StatsModule], controllers: [AnalyticsController] })
class AnalyticsModule {}

@Module({ imports: [StatsModule, RankingsModule], controllers: [DashboardController] })
class DashboardModule {}

@Module({ imports: [MatchesModule], controllers: [AdminController] })
class AdminModule {}

@Module({
  imports: [
    ScheduleModule.forRoot(),
    ThrottlerModule.forRoot({ throttlers: [{ name: 'default', ttl: 60_000, limit: Number(process.env.RATE_LIMIT_PER_MINUTE ?? 300) }], skipIf: () => process.env.NODE_ENV === 'test' }),
    PrismaModule, AccessModule, AuditModule, MailerModule, EventsModule, JobsModule,
    UsersModule, InstitutionsModule, StatsModule, PlayersModule, AuthModule, TeamsModule, MatchesModule,
    RankingsModule, TournamentsModule, AnalyticsModule, DashboardModule, AdminModule,
  ],
  controllers: [HealthController],
  providers: [
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_GUARD, useClass: AuthGuard },
  ],
})
export class AppModule {}
