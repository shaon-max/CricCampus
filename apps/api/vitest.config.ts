import swc from 'unplugin-swc';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [swc.vite({ module: { type: 'es6' } })],
  test: { include: ['test/**/*.test.ts'], testTimeout: 60_000, env: { NODE_ENV: 'test' }, hookTimeout: 60_000, pool: 'forks', fileParallelism: false },
});
