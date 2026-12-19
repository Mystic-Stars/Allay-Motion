// D013。落点为局部原点，尺寸用 1080p 参考像素。画幅只改变整组的缩放和停靠位置。
import type { ParamValues, StageInfo } from '@allay/template-sdk';
import { DUNGEONS_VIEW } from '../../_lib/src/dungeons/camera';
import { refBlock } from '../../_lib/src/dungeons/layout';
import type { Anchor } from '../../_lib/src/gui';
import { num } from '../../_lib/src/gui-kit';
import { overlayWindows, progress } from '../../_lib/src/timing';

const ANCHORS: readonly Anchor[] = ['topLeft', 'top', 'topRight', 'left', 'center', 'right', 'bottomLeft', 'bottom', 'bottomRight'];
export const FIELD = { halfWidth: 310, above: 476, below: 188, floorWidth: 324, labelY: 250 };
const TURN = 2 * Math.PI;
const clamp = (v: number) => Math.max(0, Math.min(1, v));
const smooth = (v: number) => v * v * (3 - 2 * v);

export function lootLayout(stage: Pick<StageInfo, 'width' | 'height'>, params: Readonly<ParamValues>) {
  const generation = params.generation === '2' ? 2 : 1;
  const view = DUNGEONS_VIEW[generation];
  const pitch = view.pitch * Math.PI / 180;
  const block = refBlock(stage, 2 * FIELD.halfWidth, FIELD.above + FIELD.below, {
    anchor: ANCHORS.find((anchor) => anchor === params.anchor) ?? 'center',
    margin: num(params.margin, 44),
    scale: num(params.scale, 1.35),
  });
  const origin = block.point(FIELD.halfWidth, FIELD.above);
  // 镜头和舞台短边的换算随竖屏高度改变。物品、地面和正对相机的名牌共用这一比例。
  return { view, pitch, block, origin, worldPerUnit: view.viewHeight / stage.height, second: generation === 2 };
}

/** 以结构实际外接盒为界，顶面中心对准落点，长条、高台也留在画内。 */
export function floorScale(size: readonly number[], pitch: number): number {
  const [x = 1, y = 1, z = 1] = size;
  const span = Math.hypot(x, z);
  const lower = span * Math.sin(pitch) / 2 + y * Math.cos(pitch);
  return Math.min(FIELD.floorWidth / Math.max(1, span), (FIELD.below - 4) / Math.max(1, lower));
}

export function lootTiming(fps: number, params: Readonly<ParamValues>) {
  const win = overlayWindows(fps, num(params.inDuration, 0.9), num(params.hold, 3), num(params.outDuration, 0.5));
  const impact = win.in.start + (win.in.end - win.in.start) * 0.56;
  const rise = { start: impact, end: win.in.end };
  const holdTime = win.out.start - win.in.end;
  const approach = win.in.end + Math.min(holdTime * 0.65, num(params.labelDelay, 0.32));
  return {
    ...win,
    flight: { start: win.in.start, end: impact },
    rise,
    label: { start: approach, end: approach + Math.min(0.22, holdTime * 0.3) },
    faceAt: Math.min(4, win.duration) / 2,
    bounce: num(params.bounce, 1),
    spin: num(params.spin, 0.26),
    source: params.source === 'right' ? 1 : -1,
  };
}

export type LootTiming = ReturnType<typeof lootTiming>;

/** 飞行时重力恒定，落地后再跳一次，随后交给悬浮。高度指屏幕上物品中心到脚下阴影的距离。 */
export function lootAt(plan: LootTiming, t: number) {
  const u = progress(t, plan.flight);
  const v = progress(t, plan.rise);
  const exit = progress(t, plan.out);
  const elapsed = Math.max(0, t - plan.rise.start);
  const lift = smooth(clamp((v - 0.36) / 0.64));
  const rebound = clamp(v / 0.54);
  const bounce = 4 * rebound * (1 - rebound) * plan.bounce;
  const arc = 4 * u * (1 - u);
  const bob = Math.sin(TURN * elapsed * 0.78);
  const flash = 1 - Math.pow(1 - exit, 3);
  const fading = 1 - smooth(exit);
  const entry = smooth(clamp(u / 0.23));
  const x = plan.source * 168 * (1 - u);
  const groundY = 36 * (1 - u);
  const height = 48 + 28 * (1 - u) + 160 * arc + 33 * bounce + lift * (56 + 9 * bob) + 48 * flash;
  const pulse = 0.5 + 0.5 * Math.sin(TURN * (elapsed * 0.93 + 0.05));
  const light = smooth(clamp(v * 5)) * fading;
  const label = smooth(progress(t, plan.label)) * (1 - smooth(clamp(exit * 2)));
  return {
    visible: t > plan.in.start && t < plan.out.end,
    x, groundY, height, elapsed, pulse, light, label,
    alpha: entry * fading,
    scale: entry * (1 + 0.08 * bounce + 0.06 * flash) * (1 - exit * exit),
    roll: -plan.source * (1 - u) * 1.05 + (1 - lift) * 0.12 * bounce,
    yaw: TURN * (plan.spin * (t - plan.faceAt) + plan.source * (1 - u) * 0.57),
    reach: (1 - Math.pow(1 - v, 2)) * (1 - exit * exit),
    shock: clamp(v / 0.86),
  };
}

export type LootFrame = ReturnType<typeof lootAt>;
