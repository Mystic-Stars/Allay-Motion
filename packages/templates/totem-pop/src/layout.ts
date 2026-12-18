// 029 图腾激活的纯函数部分：物品激活动画的曲线（GameRenderer 的 40 刻动画）、时间窗、粒子的闭式运动。
// 不依赖 ctx，验收测试直接导入（tests/unit/T-TPL-C029.totem-pop.test.ts）。依据见 docs/templates/totem-pop.md。
import { overlayWindows, type PhaseWindow, type Windows } from '../../_lib/src/timing';

/** 游戏里物品激活动画的长度：40 刻 */
export const ACTIVATION_TICKS = 40;
/** 1080 高的游戏窗口在“自动”界面缩放下一个界面像素是 4 个像素；scale = 1 时按它换算 */
export const GUI_UNIT = 4;
/** 动画里物品的大小（界面像素）：50 + 175 × sin(π·g)，最大 225 */
export const BASE_SIZE = 50;
export const PEAK_GAIN = 175;
/** 偏移的幅度：画面宽、高的四分之一 */
export const OFFSET_SHARE = 0.25;
/** 粒子：游戏的发射器持续 30 刻、每刻 16 个；寿命 60–71 刻 */
export const EMIT_TICKS = 30;
export const PER_TICK = 16;
export const LIFE_TICKS = [60, 72] as const;
/** 每刻速度乘 0.6；每刻 y 速度减 0.04 × 1.25 */
export const FRICTION = 0.6;
export const GRAVITY_PER_TICK2 = 0.04 * 1.25;
/** 第一人称：粒子从玩家中心（脚下 0.9 格）发出，眼睛在脚下 1.62 格；视角 70°（游戏默认） */
export const EYE_DROP = 1.62 - 0.9;
export const FOV = 70;
/** 四分之一的粒子是黄色 */
export const ACCENT_SHARE = 0.25;

/** g(f) = 10.25 f⁵ − 24.95 f⁴ + 25.5 f³ − 13.8 f² + 4 f：f 从 0 到 1 时 g 从 0 到 1，中间在 0.5 附近停很久 */
export function activationCurve(f: number): number {
  const x = Math.min(1, Math.max(0, f));
  const x2 = x * x;
  const x3 = x * x2;
  return 10.25 * x3 * x2 - 24.95 * x2 * x2 + 25.5 * x3 - 13.8 * x2 + 4 * x;
}

export interface Pose {
  /** 物品的高（界面像素） */
  size: number;
  /** 绕竖轴转的角度（度） */
  yaw: number;
  /** 绕横轴、绕视线的摆动（度），两个相同 */
  tilt: number;
  /** 偏离中心的比例：乘上随机方向（−1–1）和画面宽高的四分之一 */
  swing: number;
}

/** 动画进度 f（0–1）时的姿态 */
export function activationPose(f: number): Pose {
  const g = activationCurve(f) * Math.PI;
  return {
    size: BASE_SIZE + PEAK_GAIN * Math.sin(g),
    yaw: 900 * Math.abs(Math.sin(g)),
    tilt: 6 * Math.cos(Math.min(1, Math.max(0, f)) * 8),
    swing: Math.abs(Math.sin(g * 2)),
  };
}

export interface TotemWindows extends Windows {
  /** 游戏的 40 刻动画实际播放的时间窗 */
  activation: PhaseWindow;
}

/** 进入（物品弹出到动画的起始大小）、激活（游戏的 40 刻）、退出（物品缩没、粒子散去） */
export function totemWindows(fps: number, inDuration: number, activation: number, outDuration: number): TotemWindows {
  const win = overlayWindows(fps, inDuration, activation, outDuration);
  return { ...win, activation: { start: win.in.end, end: win.out.start } };
}

/** 退出阶段里物品缩没用的时间（秒）：退出阶段的前一部分，最多 0.15 秒 */
export function shrinkTime(outLength: number): number {
  return Math.min(0.15, outLength * 0.6);
}

/** 每秒的阻力系数：每刻乘 friction 换成连续的 e^(−k·t) */
export const DRAG = -20 * Math.log(FRICTION);
/** 重力加速度（格 / 秒²） */
export const GRAVITY = GRAVITY_PER_TICK2 * 400;

/** 带阻力和重力的位移（格）：水平 v·(1 − e^(−k a)) / k；竖直再减去重力 */
export function particleOffset(age: number, v: readonly number[], drag = DRAG, gravity = GRAVITY): [number, number, number] {
  const [vx = 0, vy = 0, vz = 0] = v;
  const e = (1 - Math.exp(-drag * age)) / drag;
  return [vx * e, (vy + gravity / drag) * e - (gravity * age) / drag, vz * e];
}

/** 粒子的不透明度：前一半寿命不变，后一半线性降到 0（游戏里降到一半就消失，这里降到 0 免得突然没了） */
export function particleAlpha(age: number, life: number): number {
  if (age < 0 || age > life || life <= 0) return 0;
  const h = life / 2;
  return age <= h ? 1 : 1 - (age - h) / h;
}

/** 粒子贴图的帧：游戏的列表是 glitter_7 → glitter_0，按年龄均匀走过；返回 glitter_ 后面的数字 */
export function glitterFrame(age: number, life: number): number {
  const i = Math.min(7, Math.max(0, Math.floor((age * 7) / Math.max(1e-6, life))));
  return 7 - i;
}

/**
 * 物品中心离画面中心最多能偏多少（设计单位）：偏移后物品的外接框（半边 half）还在画内、离边 margin。
 * 原本的偏移（home + 偏移）超出时收进这个范围；放不下时贴着中心。
 */
export function clampCenter(home: number, offset: number, half: number, stageHalf: number, margin: number): number {
  const lim = Math.max(0, stageHalf - margin - half);
  return Math.min(lim, Math.max(-lim, home + offset));
}

/** scale 参数 → 一个界面像素的设计单位；物品最大时（225 界面像素）不超过舞台短边的 95% */
export function guiUnit(stageWidth: number, stageHeight: number, scale: number): number {
  return Math.max(0.05, Math.min(GUI_UNIT * scale, (0.95 * Math.min(stageWidth, stageHeight)) / (BASE_SIZE + PEAK_GAIN)));
}
