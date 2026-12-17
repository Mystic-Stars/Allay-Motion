// 点赞提醒的版式、填充和迸发（纯函数，T-TPL-C081 直接测）。单位是界面像素，y 向下。依据见 docs/templates/like-reminder.md。

/** 心是 9 × 9 的界面图标；文字在心右边空 4，竖直居中（一行字高 8） */
export const HEART = 9;
export const TEXT_GAP = 4;
export const TEXT_H = 8;

export const HEART_STYLES = ['normal', 'hardcore', 'absorbing', 'frozen', 'poisoned', 'withered'] as const;
export type HeartStyle = (typeof HEART_STYLES)[number];

/** 1.20.2 起的精灵名（gui/sprites/hud/heart/ 下）：满心和半心；容器（空心）按是否极限模式 */
export function heartSprites(style: HeartStyle): { full: string; half: string; container: string; blinking: string } {
  const p = 'minecraft:gui/sprites/hud/heart/';
  const hardcore = style === 'hardcore';
  const kind = style === 'normal' || style === 'hardcore' ? '' : `${style}_`;
  return {
    full: `${p}${kind}${hardcore ? 'hardcore_' : ''}full`,
    half: `${p}${kind}${hardcore ? 'hardcore_' : ''}half`,
    container: `${p}container${hardcore ? '_hardcore' : ''}`,
    blinking: `${p}container${hardcore ? '_hardcore' : ''}_blinking`,
  };
}

/**
 * 1.20.1 及更早：gui/icons（256 × 256）里的位置。容器在 x = 16（闪烁的在 25），满心 x = 52 起、每种 36 一档，半心 + 9；
 * 极限模式整行下移到 y = 45。吸收的心在 160（只有普通一行）、冰冻 178。
 */
const ATLAS_X: Readonly<Record<HeartStyle, number>> = { normal: 52, hardcore: 52, poisoned: 88, withered: 124, absorbing: 160, frozen: 178 };
export function heartAtlas(style: HeartStyle): { full: [number, number, number, number]; half: [number, number, number, number]; container: [number, number, number, number]; blinking: [number, number, number, number] } {
  const y = style === 'hardcore' ? 45 : 0;
  const x = ATLAS_X[style];
  return { full: [x, y, HEART, HEART], half: [x + 9, y, HEART, HEART], container: [16, y, HEART, HEART], blinking: [25, y, HEART, HEART] };
}

/** 没有贴图时的颜色（填充 / 空心的底） */
export const PLAIN: Readonly<Record<HeartStyle, string>> = {
  normal: '#FF1313',
  hardcore: '#FF1313',
  absorbing: '#D4AF37',
  frozen: '#7FD3FF',
  poisoned: '#94861B',
  withered: '#2C2C2C',
};
export const PLAIN_CONTAINER = '#1E1E1E';

export type FillMode = 'rise' | 'halves';

/**
 * 第 k 步（0 … steps）时心填了几行（rise：从下往上，共 9 行，按步数均分取整），或者填了几半（halves：0、1、2）。
 * k = steps 时恰好满。
 */
export function filledRows(k: number, steps: number): number {
  const n = Math.max(1, Math.round(steps));
  const s = Math.min(n, Math.max(0, Math.floor(k)));
  return Math.round((HEART * s) / n);
}
export function filledHalves(k: number): number {
  return Math.min(2, Math.max(0, Math.floor(k)));
}

/** 填充的几步在停留阶段前 60% 里均匀排开：第 i 步（1 … steps）的时刻；满了之后跳、迸发 */
export const FILL_SHARE = 0.6;
export function stepTimes(holdStart: number, hold: number, steps: number): number[] {
  const n = Math.max(1, Math.round(steps));
  const span = hold * FILL_SHARE;
  return Array.from({ length: n }, (_, i) => holdStart + (span * (i + 1)) / (n + 1));
}
/** t 时刻已经走了几步 */
export function stepAt(t: number, times: readonly number[]): number {
  let k = 0;
  for (const s of times) if (t >= s) k++;
  return k;
}

/** 每填一步心闪一下（游戏里回血时心的容器白闪），闪多久 */
export const BLINK = 0.15;

/**
 * 满了之后的一跳：0.45 秒里往上跳 4 个界面像素再落回，同时放大到 1.35 再回到 1。
 * 返回 [y 偏移（向上为负）, 缩放]
 */
export const JUMP = 0.45;
export function jump(t: number, full: number): [number, number] {
  const u = (t - full) / JUMP;
  if (u <= 0 || u >= 1) return [0, 1];
  const arc = Math.sin(Math.PI * u);
  return [-4 * arc, 1 + 0.35 * arc * (1 - u * 0.5)];
}

/** 每填一步心轻轻弹一下（0.12 秒，放大到 1.12） */
export function stepPop(t: number, times: readonly number[]): number {
  let s = 1;
  for (const at of times) {
    const u = (t - at) / 0.12;
    if (u > 0 && u < 1) s = Math.max(s, 1 + 0.12 * Math.sin(Math.PI * u));
  }
  return s;
}

/**
 * 迸发的小爱心（particle/heart，8 × 8）：从心的中心往上半圈飞出去，越飞越慢、慢慢往上飘（村民爱心粒子那样），
 * 最后 30% 的寿命里缩没。angle 是出发的方向（弧度，0 朝右、向上为正），speed 是界面像素每秒。
 * 返回相对心中心的 [x, y]（y 向下）和缩放；不在寿命里时缩放为 0。
 */
export const BURST_LIFE = 0.9;
export function burstParticle(age: number, angle: number, speed: number): [number, number, number] {
  if (age <= 0 || age >= BURST_LIFE) return [0, 0, 0];
  // 阻力：位移 = v (1 − e^(−k t)) / k
  const k = 4;
  const d = (speed * (1 - Math.exp(-k * age))) / k;
  const x = Math.cos(angle) * d;
  const y = -Math.sin(angle) * d - 6 * age;
  const tail = age / BURST_LIFE;
  const scale = tail < 0.7 ? Math.min(1, age / 0.08) : 1 - (tail - 0.7) / 0.3;
  return [x, y, scale];
}

export const cubicOut = (p: number): number => (p <= 0 ? 0 : p >= 1 ? 1 : 1 - (1 - p) ** 3);
export const cubicIn = (p: number): number => (p <= 0 ? 0 : p >= 1 ? 1 : p ** 3);
/** 回弹（过冲约 10%） */
export function backOut(p: number): number {
  if (p <= 0) return 0;
  if (p >= 1) return 1;
  const c = 1.70158;
  const q = p - 1;
  return 1 + (c + 1) * q * q * q + c * q * q;
}

/** 进入：心弹出来，文字随后从左边滑进来；退出：文字先淡出，心缩没 */
export function enterExit(pin: number, pout: number): { heart: number; text: number; textShift: number } {
  const tin = Math.min(1, Math.max(0, (pin - 0.35) / 0.65));
  const tout = Math.min(1, pout / 0.6);
  return {
    heart: backOut(Math.min(1, pin / 0.7)) * (1 - cubicIn(Math.min(1, Math.max(0, (pout - 0.3) / 0.7)))),
    text: tin * (1 - tout),
    textShift: -6 * (1 - cubicOut(tin)) + 0,
  };
}
