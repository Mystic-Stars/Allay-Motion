// D005 关卡完成结算的纯函数：整屏版式（参考像素，docs/template-catalog-dungeons.md P-D3）、各元素出场的时刻、数字的跳涨、
// 经验条（可以跨过升级）、几种形状（菱形、六边形）的覆盖率。不依赖 ctx，测试直接导入。
//
// 版式在一代的关卡完成截图上量（refs/dungeons/steam-12.jpg，3840 × 2160，俄语界面；量出的数 ÷ 2 换成 1080p）：
// - 上方居中：金色小标题（#F3CD4E，字高 59–78.5 行），下面白色粗像素字的任务名（95–138 行，带几乎全黑的硬投影，往右下偏约 6）。
// - 中间：金色菱形徽记（中心约 (960, 280)，半对角约 118；截图里是角色头像加两侧的银色月桂，这里不画角色和月桂），
//   徽记左上一个暗底紫边的六边形等级牌（495–572 列 × 190–280 行，上面一个紫色螺旋图标、“等级”小字、粗的数字），
//   徽记下面白色无衬线的玩家名（354–368 行），再下面一个大数字（380–418 行，粗像素字）和灰色的说明（430–443 行）。
// - 左下：“任务结果”粗像素小字（66 列起，464–477 行）；一条进度条（136.5–991.5 列 × 496.5–506.5 行，暗槽、橙红填充），
//   条右上灰字“下一级称号：16”（右对齐 991 列）；条下面四个格子（左沿 63、300、536.5、773.5 列，550–664 行，218 × 114，
//   灰边暗底），格子左上灰字说明（中线约 575 行）、下面粗像素的白色数字（603–635 行）。
// - 右下：金色菱形里的奖励箱（约 1055–1220 列 × 475–665 行），右边一个小的金色菱形按钮。
// 出场的顺序和节奏没有录像参考，全凭记忆。
import { refBlock, refBlockScale, type RefBlock } from '../../_lib/src/dungeons/layout';

type StageSize = { width: number; height: number };

export const BLOCK_W = 1920;
export const BLOCK_H = 1080;
export const CX = 960;

export const KICKER = { y: 59, size: 2.85 } as const;
export const NAME = { y: 95, size: 6.15, shadow: 6, maxW: 1500 } as const;
export const EMBLEM = { cx: 960, cy: 282, half: 118, frame: 0.1 } as const;
export const BADGE = { cx: 533.5, cy: 235, w: 77, h: 90, line: 5, icon: 16, iconY: 205, labelY: 228, labelSize: 1.35, numY: 242, numSize: 2.6 } as const;
export const PLAYER = { y: 361, size: 2 } as const;
export const HEADLINE = { y: 380, size: 5.4, labelY: 436.5, labelSize: 1.9 } as const;
export const RESULTS = { x: 66, y: 464, size: 1.9 } as const;
export const BAR = { x: 136.5, y: 496.5, w: 855, h: 10, labelX: 70, nextY: 478, nextSize: 1.75 } as const;
export const BOXES = { x: [63, 300, 536.5, 773.5], y: 550, w: 218, h: 114, border: 3, labelX: 21, labelY: 575, labelSize: 2.1, valueY: 603, valueSize: 4.6 } as const;
export const REWARD = { cx: 1137, cy: 570, half: 84, icon: 70, button: { cx: 1185, cy: 556, half: 30 } } as const;

/** 整屏块：16:9 时一比一，别的画幅整块缩小放进去（居中） */
export function screenBlock(stage: StageSize, scale = 1): RefBlock {
  const k = refBlockScale(stage, BLOCK_W, BLOCK_H, scale);
  return refBlock(stage, BLOCK_W, BLOCK_H, { anchor: 'center', scale: k });
}

/** 各元素出场的时刻（相对进入段的开始，秒）；按 pace 整体伸缩（进入段默认 3.2 秒，pace = 进入段 / 3.2） */
export const CUES = {
  kicker: 0,
  name: 0.15,
  emblem: 0.6,
  badge: 0.8,
  headline: 0.9,
  results: 1.3,
  bar: 1.45,
  boxes: 1.6,
  boxStagger: 0.12,
  reward: 2.75,
} as const;
/** 数字跳涨、经验条涨的时长；砸下、弹出的时长 */
export const COUNT = 0.9;
export const BAR_FILL = 1.1;
export const SLAM = 0.4;
export const POP = 0.35;

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
export const easeOutCubic = (x: number) => 1 - Math.pow(1 - clamp01(x), 3);

/** 砸下：从 from 倍缩到 1，略微压过头再回来（u 是 0–1） */
export function slamScale(u: number, from = 1.35): number {
  const c = clamp01(u);
  if (c >= 1) return 1;
  if (c < 0.6) return from + (0.94 - from) * easeOutCubic(c / 0.6);
  return 0.94 + 0.06 * easeOutCubic((c - 0.6) / 0.4);
}

/** 弹出：从 0 放大，冲过 1.12 再回到 1 */
export function popScale(u: number): number {
  const c = clamp01(u);
  if (c >= 1) return 1;
  if (c < 0.65) return 1.12 * easeOutCubic(c / 0.65);
  return 1.12 - 0.12 * easeOutCubic((c - 0.65) / 0.35);
}

/** 出场的透明度：at 之后 dur 秒淡入 */
export function appear(t: number, at: number, dur = 0.25): number {
  return clamp01((t - at) / Math.max(1e-6, dur));
}

/** 数字跳涨：从 at 起 COUNT 秒，从 0 缓出到 value，取整 */
export function countUp(t: number, at: number, value: number, dur = COUNT): number {
  return Math.round(value * easeOutCubic((t - at) / Math.max(1e-6, dur)));
}

export interface StatValue {
  label: string;
  /** 数字部分（没有数字时为 null，原样显示 text） */
  value: number | null;
  /** 数字后面的后缀（“%”之类） */
  suffix: string;
  text: string;
}

/** “说明=数值”一行 → 说明和数值；数值是带千位逗号的整数、可带后缀（“87%”） */
export function parseStat(line: string): StatValue {
  const i = line.indexOf('=');
  const label = (i >= 0 ? line.slice(0, i) : line).trim();
  const text = (i >= 0 ? line.slice(i + 1) : '').trim();
  const m = /^(-?[\d,]+)(.*)$/.exec(text);
  if (!m) return { label, value: null, suffix: '', text };
  const v = Number.parseInt(m[1]!.replace(/,/g, ''), 10);
  return { label, value: Number.isFinite(v) ? v : null, suffix: m[2]!, text };
}

/** 千位加逗号（游戏里是“30,866”）；负数按 0 */
export function formatCount(n: number): string {
  const v = Math.max(0, Math.round(Number.isFinite(n) ? n : 0));
  return String(v).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/**
 * 经验条：从 from 涨到 to（to 可以大于 1：跨过几次就升几级）；u 是 0–1 的进度（缓入缓出）。
 * 返回条的填充（0–1）和已经升了几级
 */
export function barAt(u: number, from: number, to: number): { fill: number; ups: number } {
  const c = clamp01(u);
  const e = c * c * (3 - 2 * c);
  const v = from + (to - from) * e;
  if (c >= 1 && Number.isInteger(to) && to > 0) return { fill: 1, ups: Math.max(0, to - 1) };
  const ups = Math.max(0, Math.floor(v));
  return { fill: v - ups, ups };
}

/** 菱形（正方形转 45°）的有向距离（size × size 的框、像素中心 (x, y)；里面为负，单位像素） */
export function diamondDistance(x: number, y: number, size: number): number {
  const c = size / 2;
  return (Math.abs(x - c) + Math.abs(y - c) - c) / Math.SQRT2;
}

/** 尖顶六边形（w × h 的框，两条竖边、上下两个尖）的有向距离（里面为负） */
export function hexDistance(x: number, y: number, w: number, h: number): number {
  const hw = w / 2;
  const hh = h / 2;
  const t = hh / 2 / hw;
  const dx = Math.abs(x - hw);
  const dy = Math.abs(y - hh);
  return Math.max(dx - hw, (dy + dx * t - hh) / Math.hypot(1, t));
}

/** 有向距离 → 覆盖率（边缘 1 像素抗锯齿） */
export const coverage = (d: number): number => clamp01(0.5 - d);
