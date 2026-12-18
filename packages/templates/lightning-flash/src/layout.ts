// 059 闪电：闪电的折线、多层棱柱的四边形、闪光和闪电在各阶段的强度。不依赖 ctx 的纯函数，验收测试直接导入。
// 折线照游戏的 LightningBoltRenderer（凭记忆，见 docs/templates/lightning-flash.md 第 3 节）：主干 8 段、每段 16 格高，
// 每往下一段横向随机偏 −5…5 格；分支从主干某个节点岔出去，往下走 3 段，每段偏 −15…15 格。
// 游戏里是 4 层同心的半透明棱柱（半宽 0.1、0.3、0.5、0.7 格），主干越往上越宽。这里在画面平面上画成 4 层错切的四边形。

/** 主干的段数（游戏里 8 段） */
export const SEGMENTS = 8;
/** 一段的高度（格）：横向偏移按它归一化 */
export const SEGMENT_BLOCKS = 16;
/** 层数和各层的半宽（格，由内到外） */
export const LAYER_HALF_WIDTHS: readonly number[] = [0.1, 0.3, 0.5, 0.7];
/** 分支走几段 */
export const BRANCH_SEGMENTS = 3;
/** 分支数的上限 */
export const MAX_BRANCHES = 5;

/** 折线的点：x 以“段高”为单位（0 是落点），y 是第几个节点（0 在地面，8 在顶上） */
export type Point = readonly [x: number, y: number];

export interface BoltShape {
  /** 主干的 9 个节点，从地面（y = 0）到顶上（y = 8） */
  trunk: Point[];
  /** 每条分支 4 个点，从岔出的主干节点往下 */
  branches: Point[][];
}

/** [lo, hi] 里的随机整数（next 给 [0, 1)），对应 Java 的 lo + nextInt(hi − lo + 1) */
const randInt = (next: () => number, lo: number, hi: number) => lo + Math.min(hi - lo, Math.floor(next() * (hi - lo + 1)));

/**
 * 一道闪电的折线。主干从顶上往下逐段偏移，最后平移到落点 x = 0；第 b 条分支从第 7 − (b mod 5) 个节点岔出
 * （游戏里两条分支在第 7、6 个节点），往下走 3 段。
 */
export function boltShape(next: () => number, branches: number): BoltShape {
  const xs = new Array<number>(SEGMENTS + 1).fill(0);
  for (let n = SEGMENTS - 1; n >= 0; n--) xs[n] = xs[n + 1]! + randInt(next, -5, 5) / SEGMENT_BLOCKS;
  const shift = xs[0]!;
  const trunk: Point[] = xs.map((x, n) => [x - shift, n]);
  const out: Point[][] = [];
  const nb = Math.max(0, Math.min(MAX_BRANCHES, Math.floor(branches)));
  for (let b = 0; b < nb; b++) {
    const start = SEGMENTS - 1 - (b % 5);
    let x = trunk[start]![0];
    const pts: Point[] = [[x, start]];
    for (let k = 1; k <= BRANCH_SEGMENTS; k++) {
      x += randInt(next, -15, 15) / SEGMENT_BLOCKS;
      pts.push([x, start - k]);
    }
    out.push(pts);
  }
  return { trunk, branches: out };
}

export interface BoltPlacement {
  /** 落点（舞台坐标） */
  x: number;
  y: number;
  /** 一段的高度（设计单位） */
  segment: number;
  /** 最内层的半宽（设计单位），其余层按 0.1 : 0.3 : 0.5 : 0.7 放大 */
  coreHalfWidth: number;
}

/** 一个四边形：左下、右下、右上、左上（舞台坐标），layer 0 是最内层 */
export interface Quad {
  corners: [number, number, number, number, number, number, number, number];
  layer: number;
}

/**
 * 多层棱柱的四边形：每段一块错切的四边形（上下边是水平的，相邻两段在节点处正好接上，不重叠）。
 * 先外层后内层（画的时候后画的盖在上面，内层最亮）。主干的宽度按节点往上放大（游戏里 × (节点 × 0.1 + 1)），分支不放大。
 */
export function boltQuads(shape: BoltShape, at: BoltPlacement): Quad[] {
  const quads: Quad[] = [];
  const unit = at.coreHalfWidth / LAYER_HALF_WIDTHS[0]!;
  const toStage = (p: Point): [number, number] => [at.x + p[0] * at.segment, at.y + p[1] * at.segment];
  for (let layer = LAYER_HALF_WIDTHS.length - 1; layer >= 0; layer--) {
    const w = LAYER_HALF_WIDTHS[layer]! * unit;
    const strip = (pts: readonly Point[], taper: boolean) => {
      for (let i = 0; i + 1 < pts.length; i++) {
        // 按 y 从低到高排：a 在下、b 在上
        const [lo, hi] = pts[i]![1] < pts[i + 1]![1] ? [pts[i]!, pts[i + 1]!] : [pts[i + 1]!, pts[i]!];
        const a = toStage(lo);
        const b = toStage(hi);
        const wa = taper ? w * (lo[1] * 0.1 + 1) : w;
        const wb = taper ? w * (hi[1] * 0.1 + 1) : w;
        quads.push({ corners: [a[0] - wa, a[1], a[0] + wa, a[1], b[0] + wb, b[1], b[0] - wb, b[1]], layer });
      }
    };
    strip(shape.trunk, true);
    for (const br of shape.branches) strip(br, false);
  }
  return quads;
}

/** 一道闪电的四边形数：(8 + 3 × 分支数) × 4 层 */
export function quadCount(branches: number): number {
  const nb = Math.max(0, Math.min(MAX_BRANCHES, Math.floor(branches)));
  return (SEGMENTS + BRANCH_SEGMENTS * nb) * LAYER_HALF_WIDTHS.length;
}

/** 进入阶段里第 b 道闪电开始往下劈、劈到地面的进度（0–1） */
export const STRIKE_START = 0.05;
export const STRIKE_LENGTH = 0.22;
export const STRIKE_STAGGER = 0.12;

/** 第 b 道闪电往下劈了多少（0 还没出现，1 劈到地面），p 是进入阶段的进度 */
export function strikeReveal(p: number, b: number): number {
  const s = STRIKE_START + b * STRIKE_STAGGER;
  return Math.min(1, Math.max(0, (p - s) / STRIKE_LENGTH));
}

/** 第 b 道闪电劈到地面时的进入进度 */
export function strikeHit(b: number): number {
  return STRIKE_START + b * STRIKE_STAGGER + STRIKE_LENGTH;
}

const lerp = (a: number, b: number, x: number) => a + (b - a) * x;
const seg = (x: number, a: number, b: number) => Math.min(1, Math.max(0, (x - a) / (b - a)));

/**
 * 进入阶段的白光（0–1）：第一道劈到地面前是 0；劈到时闪一下（0.6）、回落到 0.3，再一路亮到 1（剪辑点前全满）。
 * 两端精确：p ≤ 0 时 0，p ≥ 1 时 1。
 */
export function flashIn(p: number): number {
  if (p >= 1) return 1;
  const hit = strikeHit(0);
  if (p <= hit) return 0;
  if (p < hit + 0.06) return lerp(0, 0.6, seg(p, hit, hit + 0.06));
  if (p < hit + 0.18) return lerp(0.6, 0.3, seg(p, hit + 0.06, hit + 0.18));
  const x = seg(p, hit + 0.18, 1);
  return lerp(0.3, 1, x * x);
}

/** 余光那一下的时刻（退出进度）：从 AFTER_START 起闪、AFTER_PEAK 最亮、AFTER_END 灭 */
export const AFTER_START = 0.4;
export const AFTER_PEAK = 0.47;
export const AFTER_END = 0.75;

/**
 * 退出阶段的白光：从 1 在前 0.35 里褪到 0；余光（after > 0 时）在 0.4–0.75 里再闪一下，最亮 0.55 × after。
 * 两端精确：q ≤ 0 时 1，q ≥ 1 时 0。
 */
export function flashOut(q: number, after: number): number {
  if (q <= 0) return 1;
  if (q >= 1) return 0;
  const fade = q < 0.35 ? 1 - seg(q, 0, 0.35) : 0;
  let bump = 0;
  if (after > 0 && q > AFTER_START && q < AFTER_END) bump = q < AFTER_PEAK ? seg(q, AFTER_START, AFTER_PEAK) : 1 - seg(q, AFTER_PEAK, AFTER_END);
  return Math.max(fade * fade, 0.55 * after * bump);
}

/** 退出阶段里剪辑前那道闪电的残影：白光褪开时露出来，0.3 之前淡掉 */
export function residualAlpha(q: number): number {
  if (q <= 0 || q >= 0.3) return 0;
  return 1 - q / 0.3;
}

/**
 * 余光里换了形状的那道闪电（游戏里闪电每闪一次换一个种子）：0.4–0.55 亮，0.55–0.6 灭一下，0.6–0.75 再亮一下并淡掉。
 * after = 0 时没有。
 */
export function afterBoltAlpha(q: number, after: number): number {
  if (after <= 0 || q <= AFTER_START || q >= AFTER_END) return 0;
  if (q < 0.55) return after;
  if (q < 0.6) return 0;
  return after * (1 - seg(q, 0.6, AFTER_END));
}

/**
 * 白光的覆盖率：离落点越远越淡，F = 1 时整屏都是 1。g 是到落点的距离 / 舞台对角线（0–1）。
 * a = F + 0.6 (F − g)：F = 1 时 ≥ 1（全满），F = 0 时 ≤ 0（全空），两端都不靠浮点凑巧。
 */
export function flashCoverage(f: number, g: number): number {
  return Math.min(1, Math.max(0, f + 0.6 * (f - g)));
}
