// 068 视野叠层：各种视野贴图怎么铺满画面、进入和退出的动作、暗角和结霜的呼吸、望远镜视野框的大小。
// 不依赖 ctx 的纯函数，验收测试直接导入。游戏里的做法凭记忆（Gui.renderTextureOverlay 一族），见 docs/templates/screen-vignette.md 第 3 节。

export type VisionKind = 'pumpkin' | 'powderSnow' | 'vignette' | 'spyglass' | 'underwater';
export const KINDS: readonly VisionKind[] = ['pumpkin', 'powderSnow', 'vignette', 'spyglass', 'underwater'];

/** 各种用哪张贴图（textures/ 下的路径） */
export const TEXTURES: Readonly<Record<VisionKind, string>> = {
  pumpkin: 'misc/pumpkinblur',
  powderSnow: 'misc/powder_snow_outline',
  vignette: 'misc/vignette',
  spyglass: 'misc/spyglass_scope',
  underwater: 'misc/underwater',
};

/** 着色器里的编号 */
export const KIND_INDEX: Readonly<Record<VisionKind, number>> = { pumpkin: 0, powderSnow: 1, vignette: 2, spyglass: 3, underwater: 4 };

/**
 * 望远镜：游戏里视野框是正方形，边长 = 画面短边 × scopeScale，放在中间，外面用黑色补满。
 * 开始用的时候 scopeScale 从 0.5 起，每刻向 1.125 靠近一半（lerp(0.5 × 刻数差, scale, 1.125)），
 * 换成连续时间是 1.125 − (1.125 − 0.5) × e^(−10 s)。
 */
export const SCOPE_START = 0.5;
export const SCOPE_END = 1.125;
export const SCOPE_RATE = 10;
export function scopeScale(s: number, end = SCOPE_END): number {
  if (s <= 0) return SCOPE_START;
  return end - (end - SCOPE_START) * Math.exp(-SCOPE_RATE * s);
}

/** 正方形视野框的边长（设计单位） */
export function scopeSide(width: number, height: number, scale: number): number {
  return Math.min(width, height) * scale;
}

/**
 * 南瓜头：戴上时整张图从画面上方滑下来（p 是进入的进度），摘下时滑回上方（q 是退出的进度）。
 * 返回图往上偏了多少（设计单位）：p = 0 或 q = 1 时偏了整个画面高，图完全在画面外。
 */
export function pumpkinOffset(p: number, q: number, height: number): number {
  return (1 - p) * height + q * height;
}

/** 结霜：从画面外往里结（进入时贴图放大 1.35 倍、慢慢缩回 1），化开时再放大出去 */
export function frostScale(p: number, q: number): number {
  return 1 + 0.35 * (1 - p) + 0.35 * q;
}

/** 呼吸：强度在 [1 − pulse, 1] 之间按余弦起伏，周期 period 秒，t = 0 时是 1 */
export function pulseFactor(t: number, pulse: number, period: number): number {
  const k = Math.max(0, Math.min(1, pulse));
  return 1 - k * 0.5 * (1 - Math.cos((2 * Math.PI * t) / Math.max(0.05, period)));
}

/**
 * 水下：水面从画面底边升上来（进入），浮出水面时从顶边落下去（退出）。水面上下起伏 ±wave。
 * 返回水面的平均高度（舞台坐标，+y 向上）：p = 0 时最高点也在底边以下，q = 1 时同样。
 */
export function waterline(p: number, q: number, height: number, wave: number): number {
  const level = p * (1 - q);
  return -height / 2 - wave + level * (height + 2 * wave);
}

/** 水下的贴图：游戏里横竖各铺 4 遍（随画面宽高拉伸），随视角转动滚动 */
export const UNDERWATER_TILES = 4;
/** 游戏里水下贴图画的不透明度（再乘贴图自己的 alpha 0.53–0.57） */
export const UNDERWATER_ALPHA_GAME = 0.1;
