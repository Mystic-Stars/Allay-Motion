// 端到端测试的分片（tests/e2e/shard.ts，ci.yml 的 e2e 作业）。
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { e2eShardFiles, e2eShardFilter, E2E_SHARD_TOTAL, parseE2eShard, PINNED } from '../e2e/shard';

const root = join(import.meta.dirname, '../..');
const specs = readdirSync(join(root, 'tests/e2e')).filter((f) => /\.spec\.ts$/.test(f)).sort();

describe('T-E2E-SHARD 端到端测试的分片', () => {
  it('不设环境变量：跑全部，不改 Playwright 的默认挑选', () => {
    expect(e2eShardFilter(undefined)).toEqual({});
    expect(e2eShardFilter('')).toEqual({});
    expect(e2eShardFiles(specs, undefined)).toEqual(specs);
  });

  it('固定的文件都存在，每个只出现在一份里，最后一份不固定任何文件', () => {
    expect(PINNED).toHaveLength(E2E_SHARD_TOTAL - 1);
    const pinned = PINNED.flat();
    expect(new Set(pinned).size).toBe(pinned.length);
    for (const f of pinned) expect(specs, f).toContain(f);
  });

  it('n 份合起来正好是全部测试文件，互不重叠，每份都不空', () => {
    const parts = Array.from({ length: E2E_SHARD_TOTAL }, (_, i) => e2eShardFiles(specs, `${i + 1}/${E2E_SHARD_TOTAL}`));
    for (const p of parts) expect(p.length).toBeGreaterThan(0);
    expect(parts.flat().sort()).toEqual(specs);
    expect(new Set(parts.flat()).size).toBe(specs.length);
  });

  it('新加的测试文件落在最后一份', () => {
    const withNew = [...specs, 'zz-new.spec.ts'];
    expect(e2eShardFiles(withNew, `${E2E_SHARD_TOTAL}/${E2E_SHARD_TOTAL}`)).toContain('zz-new.spec.ts');
  });

  it('前几份用 testMatch 只挑固定文件，最后一份用 testIgnore 排除它们', () => {
    expect(e2eShardFilter(`1/${E2E_SHARD_TOTAL}`)).toEqual({ testMatch: PINNED[0]!.map((f) => `**/${f}`) });
    expect(e2eShardFilter(`${E2E_SHARD_TOTAL}/${E2E_SHARD_TOTAL}`)).toEqual({ testIgnore: PINNED.flat().map((f) => `**/${f}`) });
  });

  it('写错的分片直接报错，不悄悄跑全部', () => {
    for (const bad of ['0/3', '4/3', '1/4', '2', 'a/b', '1/0', '-1/3']) expect(() => parseE2eShard(bad), bad).toThrow(/ALLAY_E2E_SHARD/);
    expect(parseE2eShard(` 2/${E2E_SHARD_TOTAL} `)).toEqual({ index: 2, total: E2E_SHARD_TOTAL });
  });
});

describe('T-E2E-SHARD CI 的分片配置（.github/workflows/ci.yml）', () => {
  const yml = readFileSync(join(root, '.github/workflows/ci.yml'), 'utf8');
  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { scripts: Record<string, string> };

  it('e2e 作业的矩阵正好是 1…n，每份跑 pnpm test:e2e 并带上份数', () => {
    const matrix = /e2e_shard:\s*\[([\d,\s]+)\]/.exec(yml);
    expect(matrix).not.toBeNull();
    const shards = matrix![1]!.split(',').map((s) => Number(s.trim())).sort((a, b) => a - b);
    expect(shards).toEqual(Array.from({ length: E2E_SHARD_TOTAL }, (_, i) => i + 1));
    expect(yml).toMatch(new RegExp(`ALLAY_E2E_SHARD:\\s*\\$\\{\\{\\s*matrix\\.e2e_shard\\s*\\}\\}/${E2E_SHARD_TOTAL}\\b`));
    expect(yml).toContain('run: pnpm test:e2e');
  });

  it('本地的 pnpm check 仍然跑全部端到端；CI 的 check 作业换成不含端到端的同一串检查', () => {
    const check = pkg.scripts.check!;
    expect(check.endsWith(' && pnpm test:e2e')).toBe(true);
    expect(pkg.scripts['check:ci']).toBe(check.slice(0, -' && pnpm test:e2e'.length));
    expect(yml).toContain('run: pnpm check:ci');
    expect(yml).not.toMatch(/run: pnpm check\s*$/m);
  });
});
