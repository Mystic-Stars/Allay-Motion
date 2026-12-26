import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { build } from 'esbuild';

// 只打包代码、桌面端公开信任表与 Zod 许可。运行时只需 Node 24。
const license = readFileSync(new URL('./LICENSE', import.meta.resolve('zod')), 'utf8');
await build({
  entryPoints: [join(import.meta.dirname, 'main.ts')],
  outfile: join(import.meta.dirname, 'dist', 'server.mjs'),
  platform: 'node',
  target: 'node24',
  format: 'esm',
  bundle: true,
  banner: { js: '/*! Zod\n' + license + '\n*/' },
});
