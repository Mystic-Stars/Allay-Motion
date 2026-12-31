import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { build } from 'esbuild';

const license = readFileSync(new URL('./LICENSE', import.meta.resolve('zod')), 'utf8');
await build({
  entryPoints: [join(import.meta.dirname, 'main.ts')],
  outfile: join(import.meta.dirname, 'dist', 'mirror.mjs'),
  platform: 'node', target: 'node24', format: 'esm', bundle: true,
  banner: { js: '/*! Zod\n' + license + '\n*/' },
});
