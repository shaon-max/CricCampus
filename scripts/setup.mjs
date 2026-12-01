#!/usr/bin/env node
/**
 * One-command local setup (Windows, macOS, Linux):
 *   npm install
 *   npm run setup            → .env, build engine, Prisma client, migrations, demo seed
 *   npm run setup -- --no-seed
 */
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const api = path.join(root, 'apps', 'api');
const args = process.argv.slice(2);
const c = { g: (s) => `\x1b[32m${s}\x1b[0m`, y: (s) => `\x1b[33m${s}\x1b[0m`, r: (s) => `\x1b[31m${s}\x1b[0m`, b: (s) => `\x1b[1m${s}\x1b[0m` };

function step(title, cmd, cwd = root) {
  console.log(`\n${c.b('▶ ' + title)}\n  ${cmd}`);
  const r = spawnSync(cmd, { cwd, stdio: 'inherit', shell: true, env: process.env });
  if (r.status !== 0) {
    console.error(c.r(`\n✖ Failed: ${title}`));
    if (title.includes('migration')) {
      console.error(c.y('  Is PostgreSQL running and does DATABASE_URL in .env match your database user/password?'));
      console.error(c.y('  Docker users: npm run db:up   ·   Native install: see README "Database" section.'));
    }
    process.exit(r.status ?? 1);
  }
}

const [major, minor] = process.versions.node.split('.').map(Number);
if (major < 20 || (major === 20 && minor < 19)) {
  console.error(c.r(`Node ${process.versions.node} detected. CricCampus needs Node 20.19+ (Node 22 LTS recommended).`));
  process.exit(1);
}

const envPath = path.join(root, '.env');
if (!fs.existsSync(envPath)) {
  let env = fs.readFileSync(path.join(root, '.env.example'), 'utf8');
  env = env.replace('generate_a_long_random_string', crypto.randomBytes(48).toString('base64url')).replace('generate_another_long_random_string', crypto.randomBytes(48).toString('base64url'));
  fs.writeFileSync(envPath, env);
  console.log(c.g('✔ Created .env with fresh JWT secrets (edit DATABASE_URL if your Postgres password differs).'));
} else {
  console.log(c.g('✔ .env already exists — keeping it.'));
}

step('Build the scoring engine', 'npm run build --workspace=@criccampus/scoring-engine');
step('Generate the Prisma client', 'npx prisma generate', api);
step('Apply database migrations', 'npx prisma migrate deploy', api);
step('Build the API', 'npx nest build', api);
if (!args.includes('--no-seed')) step('Seed demo data (fictional, marked "Demo data")', `node dist/seed/seed.js${args.includes('--reset') ? ' --reset' : ''}`, api);

console.log(`\n${c.g(c.b('✔ Setup complete!'))}
  Start everything:   ${c.b('npm run dev')}
  Website:            http://localhost:3000
  API + Swagger docs: http://localhost:4000/api/docs
  Demo login:         player@criccampus.test / Demo@1234   (super admin: superadmin@criccampus.test / Admin@1234)
`);
