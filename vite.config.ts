import { defineConfig } from 'vitest/config';
import { sweepTimeout } from './src/test/perf.ts';

// D-132: a test may generate up to 50 worlds (the campus sweep); its timeout is their measured
// cost on the reference machine ×3, scaled by this machine's speed and load (calibrated once).
const timeout = process.env.VITEST ? sweepTimeout(50) : 20000;

export default defineConfig({
  base: process.env.VITE_BASE ?? '/',
  build: {
    target: 'es2022',
    sourcemap: false,
    chunkSizeWarningLimit: 1500,
    rolldownOptions: {
      output: {
        // TASK-708: the 3D libraries change far less often than the app, so after a deploy a
        // returning visitor keeps them cached. A first visit fetches both files side by side.
        codeSplitting: {
          groups: [
            {
              name: 'vendor',
              test: /node_modules[\\/](three|postprocessing|camera-controls)[\\/]/,
            },
          ],
        },
      },
    },
  },
  server: {
    port: 5173,
    strictPort: false,
    fs: {
      // TASK-748: the dev server hands out files of the repo root; what is private lies below it. The list
      // replaces Vite's own, so that one is repeated.
      deny: [
        ...[
          '.env',
          '.env.*',
          '*.{crt,pem,key,p12,pfx,cer,der}',
          '.npmrc',
          '.yarnrc.yml',
          '**/.git/**',
        ],
        ...['**/fleet-private/**', '**/fleet/runs/**', '**/fleet/projects.json'],
      ],
    },
  },
  test: {
    include: ['src/**/*.test.ts', 'scripts/**/*.test.ts', 'server/**/*.test.ts'],
    environment: 'node',
    testTimeout: timeout,
    hookTimeout: timeout,
    tags: [
      {
        name: 'perf',
        description: 'Wall-clock limit; asserted only under PERF_STRICT=1 (pnpm test:perf, D-132)',
      },
    ],
  },
});
