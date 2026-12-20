// D019。符文中心是停靠原点，标题和数字在下方共用一行。单位为 1080p 参考像素。
import type { ParamValues, StageInfo } from '@allay/template-sdk';
import { refBlock } from '../../_lib/src/dungeons/layout';
import type { Anchor } from '../../_lib/src/gui';
import { bool, num, str } from '../../_lib/src/gui-kit';
import { overlayWindows, progress } from '../../_lib/src/timing';

const ANCHORS: readonly Anchor[] = ['topLeft', 'top', 'topRight', 'left', 'center', 'right', 'bottomLeft', 'bottom', 'bottomRight'];
export const FIELD = { width: 880, height: 640, icon: 232, halo: 520, rowWidth: 690, rowY: -224 };
export const TURN = Math.PI * 2;
const clamp = (x: number) => Math.max(0, Math.min(x, 1));
const smooth = (x: number) => x * x * (3 - 2 * x);

export function runeLayout(stage: Pick<StageInfo, 'width' | 'height'>, params: Readonly<ParamValues>) {
  const block = refBlock(stage, FIELD.width, FIELD.height, {
    anchor: ANCHORS.find(anchor => anchor === params.anchor) ?? 'center',
    scale: num(params.scale, 1.28),
    margin: num(params.margin, 36),
  });
  const second = params.generation === '2';
  const center = block.point(block.width / 2, block.height / 2);
  return { block, center, second, iconScale: second ? 0.9 : 1, rowY: second ? -207 : FIELD.rowY };
}

export function runeContent(params: Readonly<ParamValues>) {
  const label = str(params.label, '').replace(/[\r\n]+/g, ' ').trim();
  const total = Math.min(999, Math.max(1, Math.round(num(params.total, 7))));
  const value = Math.min(total, Math.max(0, Math.round(num(params.progress, 2))));
  const show = bool(params.showProgress, true);
  return {
    label,
    current: show ? value + ' / ' + total : '',
    previous: show && value > 0 ? (value - 1) + ' / ' + total : '',
  };
}

interface Extent { width: number; height: number }

/** 先为进度翻动前后的最宽一串留位，标题再使用剩余空间。所有字宽来自实际字体。 */
export function rowLayout(title: Extent | null, before: Extent | null, after: Extent | null) {
  const digits = Math.max(before?.width ?? 0, after?.width ?? 0);
  const digitsHeight = Math.max(before?.height ?? 0, after?.height ?? 0);
  const countScale = Math.min(1, 234 / Math.max(1, digits), 54 / Math.max(1, digitsHeight));
  const countWidth = digits * countScale;
  const gap = title && countWidth > 0 ? 46 : 0;
  const titleScale = Math.min(1, (FIELD.rowWidth - gap - countWidth) / Math.max(1, title?.width ?? 0),
    60 / Math.max(1, title?.height ?? 0));
  const titleWidth = (title?.width ?? 0) * titleScale;
  const width = titleWidth + gap + countWidth;
  return {
    width, gap, countScale, titleScale,
    titleX: (titleWidth - width) / 2,
    countX: (width - countWidth) / 2,
    divider: titleWidth - width / 2 + gap / 2,
  };
}

export function runeTiming(fps: number, params: Readonly<ParamValues>) {
  const win = overlayWindows(fps, num(params.inDuration, 0.95), num(params.hold, 2.15), num(params.outDuration, 0.5));
  const at = (u: number) => win.in.start + (win.in.end - win.in.start) * u;
  const reveal = at(0.66);
  return {
    ...win,
    spin: Math.round(num(params.spin, 1)),
    rise: { start: win.in.start, end: reveal },
    title: { start: at(0.33), end: at(0.73) },
    previous: { start: at(0.54), end: reveal },
    current: { start: reveal, end: at(0.86) },
    settle: { start: reveal, end: win.in.end },
  };
}

export type RuneTiming = ReturnType<typeof runeTiming>;

export function runeAt(plan: RuneTiming, t: number) {
  const u = progress(t, plan.rise);
  const turn = smooth(u);
  const settle = progress(t, plan.settle);
  const exit = progress(t, plan.out);
  const vanish = smooth(exit);
  const age = Math.max(0, t - plan.rise.end);
  const pulse = 0.5 + 0.5 * Math.cos(age * 4.6);
  const hover = smooth(settle);
  const title = smooth(progress(t, plan.title)) * (1 - smooth(clamp(exit * 2.3)));
  const old = 1 - smooth(progress(t, plan.previous));
  const current = smooth(progress(t, plan.current));
  // 入场旋转结束时正面对镜头。停留仅小幅回摆，避免进度更新时图案侧向消失。
  const yaw = (turn - 1) * TURN * plan.spin
    + Math.sign(plan.spin) * (0.23 * hover * Math.sin(3.1 * age) + 2.66 * vanish);
  const grow = 1 - (1 - u) ** 3;
  const scale = (grow + 0.078 * (turn - hover)) * (1 - vanish);
  return {
    visible: t > plan.in.start && t < plan.out.end,
    elapsed: Math.max(0, t - plan.in.start),
    alpha: smooth(clamp(u * 2.1)) * (1 - vanish),
    scale, pulse, yaw,
    roll: Math.sign(plan.spin) * (-0.38 * (1 - turn) + 0.035 * hover * Math.sin(2.2 * age) + 0.6 * vanish),
    y: -40 * (1 - grow) + 7 * Math.sin(3.2 * age) * hover + 16 * vanish,
    flash: smooth(clamp((u - 0.78) / 0.22)) * (1 - hover),
    wave: 1 - (1 - settle) ** 2,
    title, old, current,
  };
}

export type RuneFrame = ReturnType<typeof runeAt>;
