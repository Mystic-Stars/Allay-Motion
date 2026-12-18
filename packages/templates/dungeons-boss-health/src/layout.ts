// D011 Boss 血条的纯函数：版式（参考像素，docs/template-catalog-dungeons.md P-D3）和时间公式。不依赖 ctx，测试直接导入。
// 版式在一代 Boss 战（腐化大锅）的截图上量（800 × 450 的 JPEG，按 1920 宽换算，只能参考布局和颜色）：
// 条居中、宽约 727、高约 16，上沿约在 107 行；名字居中在条的上方，中线约在 50 行；分段点是条上的白色小圆点。

/** 整块（名字 + 条）的参考尺寸：宽同条，高从名字的上沿到条的下沿 */
export const BLOCK_W = 727;
export const BLOCK_H = 90;
/** 块的上沿离屏幕上沿（参考像素） */
export const TOP_MARGIN = 35;
/** 条在块里的位置 */
export const BAR_Y = 72;
export const BAR_H = 16;
/** 名字的中线在块里的位置、字号（设计单位 / 字体像素，embedded 字体约 10 字体像素一个 em） */
export const NAME_Y = 15;
export const NAME_SIZE = 2.6;
/** 分段点的直径（参考像素） */
export const DOT = 10;

const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : Number.isFinite(x) ? x : 0);
const smooth = (x: number) => x * x * (3 - 2 * x);

/** 出现时条从中间往两边展开：0 → 1（进入阶段的进度） */
export function expandAt(p: number): number {
  return smooth(clamp01(p));
}

/** 血量（0–1）：hit 秒之前是 from，之后直接是 to（游戏里前景条立刻缩短） */
export function healthAt(t: number, from: number, to: number, hit: number): number {
  return clamp01(t < hit ? from : to);
}

/** 残血条：hit 之后先停 delay 秒，再用 duration 秒平滑跟到 to */
export function trailAt(t: number, from: number, to: number, hit: number, delay: number, duration: number): number {
  const a = clamp01(from);
  const b = clamp01(to);
  if (t < hit + delay) return a;
  const p = duration > 0 ? clamp01((t - hit - delay) / duration) : 1;
  return a + (b - a) * smooth(p);
}

/** 分段点的位置（0–1，沿条）：分成 phases 段时在 1/phases、2/phases……处；1 段没有点 */
export function phaseMarks(phases: number): number[] {
  const n = Math.max(1, Math.min(6, Math.round(phases)));
  return Array.from({ length: n - 1 }, (_, i) => (i + 1) / n);
}
