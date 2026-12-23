import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = resolve(import.meta.dirname, '../..');

describe('T-TPL-HASH 着色器里的随机数不随显卡变', () => {
  it('assembly-orbit、bench-test-report 不用 fract(sin(x) * 大数)，用 shader-kit 的整数哈希', () => {
    const files = (dir: string): string[] => readdirSync(dir).flatMap((n) => (statSync(join(dir, n)).isDirectory() ? files(join(dir, n)) : [join(dir, n)]));
    for (const id of ['assembly-orbit', 'bench-test-report']) {
      const code = files(join(ROOT, 'packages/templates', id, 'src')).map((f) => readFileSync(f, 'utf8').replace(/\/\/.*$/gm, '')).join('\n');
      expect(code, id).not.toMatch(/fract\s*\(\s*sin/);
      expect(code, id).toContain('GLSL_NOISE');
    }
  });
});
