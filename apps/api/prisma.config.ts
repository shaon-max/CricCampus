import 'dotenv/config';
import path from 'node:path';
import { defineConfig } from 'prisma/config';
import { config as loadEnv } from 'dotenv';

// Load the repo-root .env as well (apps/api/.env takes precedence if present).
loadEnv({ path: path.resolve(__dirname, '../../.env') });

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations', seed: 'node dist/seed/seed.js' },
  datasource: { url: process.env.DATABASE_URL ?? '' },
});
