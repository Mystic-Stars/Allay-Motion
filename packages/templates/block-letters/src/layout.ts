// 方块拼字的格子、时间和每个方块的动作（纯函数，T-TPL-C073 直接测）。依据见 docs/templates/block-letters.md。

/** 方块总数的上限（引擎预算 5000 个实例，docs/02-engine.md 2.11，留一点余量） */
export const MAX_BLOCKS = 4800;
/** 方块种类的上限：一种一次绘制（预算 64 次） */
export const MAX_KINDS = 8;

export interface InkGrid {
  width: number;
  height: number;
  /** 行优先、第一行是顶部；1 有墨 */
  data: Uint8Array;
}

export const inkCount = (g: InkGrid): number => g.data.reduce((a, v) => a + (v ? 1 : 0), 0);

/** f × f 合成一格：块里至少一半有墨算有墨（字太长、系统字体格子太细时降分辨率） */
export function pool(g: InkGrid, f: number): InkGrid {
  if (f <= 1) return g;
  const width = Math.ceil(g.width / f);
  const height = Math.ceil(g.height / f);
  const data = new Uint8Array(width * height);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      let ink = 0;
      let all = 0;
      for (let dy = 0; dy < f; dy++)
        for (let dx = 0; dx < f; dx++) {
          const sx = x * f + dx;
          const sy = y * f + dy;
          if (sx >= g.width || sy >= g.height) continue;
          all++;
          if (g.data[sy * g.width + sx]) ink++;
        }
      if (all > 0 && ink * 2 >= all) data[y * width + x] = 1;
    }
  return { width, height, data };
}

/**
 * 加粗：一格有墨，或者它左边、上边、左上那一格有墨，就算有墨（笔画往右下长一格）。中日韩字按半个字体像素取墨时
 * Unifont 的笔画只有一格宽，拼出来是细线；加粗后两格宽，和拉丁字母一个字体像素一格时的笔画一样粗。宽高各加 1
 */
export function thicken(g: InkGrid): InkGrid {
  const width = g.width + 1;
  const height = g.height + 1;
  const at = (x: number, y: number) => (x >= 0 && y >= 0 && x < g.width && y < g.height ? g.data[y * g.width + x]! : 0);
  const data = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) data[y * width + x] = at(x, y) | at(x - 1, y) | at(x, y - 1) | at(x - 1, y - 1) ? 1 : 0;
  return { width, height, data };
}

/** 方块数（有墨的格子 × 厚度）超过上限时，先减厚度，再按最小的 f 合格子，直到放得下 */
export function fitBudget(g: InkGrid, depth: number, max = MAX_BLOCKS): { grid: InkGrid; depth: number; pooled: number } {
  let d = Math.max(1, depth);
  while (d > 1 && inkCount(g) * d > max) d--;
  let f = 1;
  let grid = g;
  while (inkCount(grid) * d > max) {
    f++;
    grid = pool(g, f);
  }
  return { grid, depth: d, pooled: f };
}

/** 墨迹里有没有中日韩等宽字（这时按半个字体像素一格取墨，Unifont 的 16 × 16 点阵才不糊） */
export const hasWideGlyphs = (text: string): boolean => /[⺀-鿿가-힯豈-﫿＀-￯]/.test(text);

/** 方块边长（设计单位）：整块字宽占舞台宽的 fill、高不超过舞台高的 45% */
export function blockSize(stage: { width: number; height: number }, cols: number, rows: number, fill: number): number {
  return Math.max(1, Math.min((stage.width * fill) / Math.max(1, cols), (stage.height * 0.45) / Math.max(1, rows)));
}

export const cubicOut = (p: number): number => (p <= 0 ? 0 : p >= 1 ? 1 : 1 - (1 - p) ** 3);

/** 每个方块落位的时间：顺序值 u（0–1）决定开始时刻，最后一个正好在时间窗结束时落定 */
export function placeTimes(u: ArrayLike<number>, start: number, end: number): { starts: Float64Array; length: number } {
  const span = Math.max(1e-4, end - start);
  const length = Math.min(0.45, span * 0.5);
  const starts = new Float64Array(u.length);
  for (let i = 0; i < u.length; i++) starts[i] = start + u[i]! * (span - length);
  return { starts, length };
}

export interface BlockPose {
  /** 相对落定位置的位移（方块边长） */
  dx: number;
  dy: number;
  dz: number;
  /** 绕自己中心的转角（弧度） */
  rx: number;
  ry: number;
  rz: number;
  /** 缩放（0 = 看不见） */
  scale: number;
}

export const SETTLED: Readonly<BlockPose> = { dx: 0, dy: 0, dz: 0, rx: 0, ry: 0, rz: 0, scale: 1 };
const GONE: Readonly<BlockPose> = { dx: 0, dy: 0, dz: 0, rx: 0, ry: 0, rz: 0, scale: 0 };

/** 落下的高度（方块边长） */
export const DROP = 7;

/**
 * 落位：p 是这个方块自己的进度。从上方 DROP 格、朝镜头偏 2 格处加速落下（y = DROP × (1 − p²)），
 * 带着转角落下、到位时转正；开头 20% 从 0 长到原大。p ≤ 0 看不见，p ≥ 1 精确落定。
 */
export function placePose(p: number, spin: number): BlockPose {
  if (p <= 0) return GONE;
  if (p >= 1) return SETTLED;
  const rest = 1 - p * p;
  const turn = spin * (1 - p) * (1 - p);
  return { dx: 0, dy: DROP * rest, dz: 2 * rest, rx: turn * 1.2, ry: turn, rz: turn * 0.6, scale: Math.min(1, p * 5) };
}

/**
 * 散开：q 是这个方块自己的退出进度。速度 (vx, vy, vz)（格 / 单位进度）加向下的重力，边飞边转，
 * 后半段缩到 0。q ≤ 0 精确落定，q ≥ 1 看不见。
 */
export function scatterPose(q: number, vx: number, vy: number, vz: number, spin: number): BlockPose {
  if (q <= 0) return SETTLED;
  if (q >= 1) return GONE;
  const g = 14;
  return {
    dx: vx * q,
    dy: vy * q - g * q * q,
    dz: vz * q,
    rx: spin * q * 4,
    ry: spin * q * 3,
    rz: spin * q * 2,
    scale: q < 0.4 ? 1 : 1 - ((q - 0.4) / 0.6) ** 2,
  };
}

/** 散开的初速度：从整块字的中心往外（x、y 是格子中心离字中心的格数），加上随机量 r1、r2、r3（0–1） */
export function scatterVelocity(x: number, y: number, r1: number, r2: number, r3: number): [number, number, number] {
  const len = Math.hypot(x, y) || 1;
  const speed = 6 + 8 * r1;
  return [(x / len) * speed + (r2 - 0.5) * 4, (y / len) * speed * 0.6 + 6 + 6 * r3, 4 + 10 * r2];
}

/** 退出时每个方块晚多少开始（占退出阶段的比例，最多 30%） */
export const SCATTER_SPREAD = 0.3;

/** 没有原版方块贴图时的纯色：ID 里带染料名的用染料色，其余按 ID 散列成几种石头、木头的颜色 */
const DYE: Readonly<Record<string, string>> = {
  white: '#E9ECEC', orange: '#F07613', magenta: '#BD44B3', light_blue: '#3AAFD9', yellow: '#F8C527', lime: '#70B919', pink: '#ED8DAC', gray: '#3E4447',
  light_gray: '#8E8E86', cyan: '#158991', purple: '#792AAC', blue: '#35399D', brown: '#724728', green: '#546D1B', red: '#A12722', black: '#141519',
};
const NAMED: Readonly<Record<string, string>> = { gold: '#F5DA2A', diamond: '#62DBD5', emerald: '#2ACB57', iron: '#DCDCDC', tnt: '#DB2F1D', grass: '#5E9C3A', obsidian: '#1B1529', quartz: '#ECE6DF', glowstone: '#F9D38B', stone: '#7F7F7F', oak: '#A2834F', moss: '#596E2D' };
const STONES = ['#7F7F7F', '#8B8B8B', '#6E6E6E', '#A2834F', '#9C7F4E'];

export function fallbackColor(id: string): string {
  const name = id.replace(/^.*:/, '');
  const dye = Object.keys(DYE).sort((a, b) => b.length - a.length).find((d) => name.startsWith(`${d}_`));
  if (dye) return DYE[dye]!;
  const named = Object.keys(NAMED).find((k) => name.includes(k));
  if (named) return NAMED[named]!;
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return STONES[h % STONES.length]!;
}
