// 一份结构里哪些方块画不出来、各有多少、为什么（docs/structures.md 5.7.1）。纯逻辑：
// 原因来自 bakeBlockStates 的 issues，贴图在不在由调用方查好给进来。
import type { BakedBlock } from './block-model';
import { PLACEHOLDER_TEXTURE } from './block-model';

/** 没有方块状态文件（或里面没有这个状态）、缺模型、缺贴图、只有代码渲染（资源里没有能画的形状） */
export type BlockProblem = 'no-blockstate' | 'missing-model' | 'missing-texture' | 'code-rendered';
/** 实际画成了什么：紫黑占位方块、用粒子贴图画的整方块、只画出一部分、不画 */
export type BlockDrawnAs = 'placeholder' | 'particle' | 'partial' | 'nothing';

/** 一个方块状态烘焙时遇到的问题 */
export interface BlockIssue {
  problem: BlockProblem;
  drawn: BlockDrawnAs;
  /** 缺的模型 ID */
  missing: string[];
}

export interface BlockReportEntry extends BlockIssue {
  id: string;
  count: number;
}

export interface BlockReport {
  /** 非空气的格数、方块种数 */
  total: number;
  kinds: number;
  /** 按方块 ID 合并，数量从多到少 */
  problems: BlockReportEntry[];
  /** 颜色写在模组代码里、按原贴图画的（不算画不出来） */
  untinted: { id: string; count: number }[];
}

export interface BlockReportInput {
  palette: readonly string[];
  /** 调色板每一项的格数 */
  counts: ArrayLike<number>;
  blocks: readonly (BakedBlock | null)[];
  issues: readonly (BlockIssue | null)[];
  untinted: readonly boolean[];
  /** 资源栈里没有的贴图 */
  missingTextures: ReadonlySet<string>;
}

const MAX_MISSING = 8;

/** 一个烘焙好的方块用到的全部贴图 */
export function bakedTextures(block: BakedBlock): string[] {
  const out = new Set<string>();
  for (const p of block.parts) for (const c of p.choices) for (const q of c.quads) out.add(q.texture);
  return [...out];
}

function textureIssue(block: BakedBlock, missing: ReadonlySet<string>): BlockIssue | null {
  const used = bakedTextures(block);
  const bad = used.filter((t) => t === PLACEHOLDER_TEXTURE || missing.has(t));
  if (bad.length === 0) return null;
  return { problem: 'missing-texture', drawn: bad.length === used.length ? 'placeholder' : 'partial', missing: bad.filter((t) => t !== PLACEHOLDER_TEXTURE) };
}

export function buildBlockReport(input: BlockReportInput): BlockReport {
  const found = new Map<string, BlockReportEntry & { top: number }>();
  const untinted = new Map<string, number>();
  const kinds = new Set<string>();
  let total = 0;
  input.blocks.forEach((block, i) => {
    const count = input.counts[i] ?? 0;
    if (!block || count <= 0) return;
    total += count;
    kinds.add(block.name);
    if (input.untinted[i]) untinted.set(block.name, (untinted.get(block.name) ?? 0) + count);
    const baked = input.issues[i] ?? null;
    const textures = textureIssue(block, input.missingTextures);
    // 已经用粒子贴图代替、那张贴图也没有时，画出来的是占位方块
    const issue = baked && textures && baked.drawn === 'particle' ? { ...baked, drawn: textures.drawn, missing: [...baked.missing, ...textures.missing] } : (baked ?? textures);
    if (!issue) return;
    const old = found.get(block.name);
    if (!old) {
      found.set(block.name, { id: block.name, count, problem: issue.problem, drawn: issue.drawn, missing: [...new Set(issue.missing)].slice(0, MAX_MISSING), top: count });
      return;
    }
    // 同一种方块的几个状态各有原因时，写格数最多的那个
    if (count > old.top) Object.assign(old, { problem: issue.problem, drawn: issue.drawn, top: count });
    old.count += count;
    old.missing = [...new Set([...old.missing, ...issue.missing])].slice(0, MAX_MISSING);
  });
  const byCount = (a: { id: string; count: number }, b: { id: string; count: number }) => b.count - a.count || (a.id < b.id ? -1 : 1);
  return {
    total,
    kinds: kinds.size,
    problems: [...found.values()].map(({ id, count, problem, drawn, missing }) => ({ id, count, problem, drawn, missing })).sort(byCount),
    untinted: [...untinted].map(([id, count]) => ({ id, count })).sort(byCount),
  };
}
