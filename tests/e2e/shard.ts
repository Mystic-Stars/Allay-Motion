// 端到端测试的分片：CI 上按环境变量把 tests/e2e 分成几份，在几个作业里并行跑（.github/workflows/ci.yml 的 e2e 作业）。
// 挑的是“跑哪些文件”，被挑中的文件里每条测试照常跑，一条不少。
//
// - ALLAY_E2E_SHARD="i/n"：只跑第 i 份（i 从 1 起）。n 必须等于 E2E_SHARD_TOTAL。
// - 不设时跑全部（本机的 pnpm test:e2e、pnpm check 就是这样）。
//
// 为什么不用 playwright test --shard：它按测试条数平均切，不看时长，而且同一个文件不拆开。
// 在 CI 上 m4.spec.ts 一个文件就要 22 分钟左右，export.spec.ts 12 分钟、smoke.spec.ts 8 分钟，
// 按条数切时这几个慢文件挤在同一份里（2026-12-17 的运行算下来三份是 7、40、18 分钟）。
// 所以前几份固定放慢文件，最后一份放其余全部：新加的测试文件自动落在最后一份，不会被漏掉。
// 文件时长变了要重新平衡时只改 PINNED（tests/unit/T-E2E-SHARD.e2e-shards.test.ts 核对文件存在、ci.yml 的份数对得上）。

export const E2E_SHARD_TOTAL = 3;

/** 第 1 … n-1 份各自固定跑的文件（tests/e2e 下的文件名）；第 n 份跑其余全部 */
export const PINNED: readonly (readonly string[])[] = [
  // 约 22 分钟：T-UI-4 两种语言各 7 分钟、T-UI-1 逐模板 5 分钟
  ['m4.spec.ts'],
  // 约 24 分钟：六个模板 1080p60 导出、四种冒烟、悦灵图集。
  // gallery.spec.ts 留在最后一份、紧跟 gallery-perf.spec.ts（和不分片时的顺序一样）：
  // 放在这一份、紧跟导出跑时 T-GAL-12 在 CI 上两次都等不空封面队列（docs/decisions.md 2026-12-18）
  ['export.spec.ts', 'smoke.spec.ts', 'm5b.spec.ts'],
];

/** 解析 "i/n"；写错了直接报错，免得悄悄跑了全部或一个都没跑 */
export function parseE2eShard(value: string): { index: number; total: number } {
  const m = /^(\d+)\/(\d+)$/.exec(value.trim());
  const index = m ? Number(m[1]) : NaN;
  const total = m ? Number(m[2]) : NaN;
  if (!Number.isInteger(index) || !Number.isInteger(total) || total !== E2E_SHARD_TOTAL || index < 1 || index > total) {
    throw new Error(`ALLAY_E2E_SHARD must look like "i/${E2E_SHARD_TOTAL}" (1 ≤ i ≤ ${E2E_SHARD_TOTAL}), got "${value}"`);
  }
  return { index, total };
}

/** 给 playwright.config.ts 用：这一份的 testMatch / testIgnore；不分片时返回空对象（用 Playwright 的默认值，跑全部） */
export function e2eShardFilter(value: string | undefined): { testMatch?: string[]; testIgnore?: string[] } {
  if (value === undefined || value.trim() === '') return {};
  const { index, total } = parseE2eShard(value);
  const glob = (name: string): string => `**/${name}`;
  if (index < total) return { testMatch: (PINNED[index - 1] ?? []).map(glob) };
  return { testIgnore: PINNED.flat().map(glob) };
}

/** 给单元测试用：按文件名算这一份跑哪些文件（和 e2eShardFilter 同一套规则） */
export function e2eShardFiles(files: readonly string[], value: string | undefined): string[] {
  if (value === undefined || value.trim() === '') return [...files];
  const { index, total } = parseE2eShard(value);
  const pinned = PINNED.flat();
  if (index < total) return files.filter((f) => (PINNED[index - 1] ?? []).includes(f));
  return files.filter((f) => !pinned.includes(f));
}
