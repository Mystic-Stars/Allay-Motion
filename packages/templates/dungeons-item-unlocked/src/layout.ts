// D014。一行对应一个固定停靠位。出场和入场沿同一路径，逐张按原顺序退出。
import type { ParamValues, StageInfo } from '@allay/template-sdk';
import { refBlock } from '../../_lib/src/dungeons/layout';
import type { Anchor } from '../../_lib/src/gui';
import { num } from '../../_lib/src/gui-kit';
import { overlayWindows, progress } from '../../_lib/src/timing';

const SIDES: readonly Anchor[] = ['topLeft', 'topRight', 'left', 'right', 'bottomLeft', 'bottomRight'];
export const FRAME = {
  first: { width: 520, height: 132, slot: 104, inset: 14, textX: 139, divider: 416 },
  second: { width: 478, height: 112, slot: 88, inset: 12, textX: 117, divider: 386 },
};
export type Frame = typeof FRAME.first;
export const BLEED = 8;

export function stackLayout(stage: Pick<StageInfo, 'width' | 'height'>, params: Readonly<ParamValues>, count: number) {
  const frame = params.generation === '2' ? FRAME.second : FRAME.first;
  const anchor = SIDES.find(a => a === params.anchor) ?? 'topRight';
  const side = anchor === 'left' || anchor === 'topLeft' || anchor === 'bottomLeft' ? -1 : 1;
  const pitch = frame.height + num(params.gap, 18);
  const height = frame.height + Math.max(0, count - 1) * pitch;
  const block = refBlock(stage, frame.width + 2 * BLEED, height + 2 * BLEED, {
    anchor,
    margin: num(params.margin, 56),
    scale: num(params.scale, 1.15),
  });
  const up = params.stack === 'up';
  const slotY = (i: number) => block.y(BLEED + frame.height / 2 + (up ? count - 1 - i : i) * pitch);
  const restX = block.x(block.width / 2);
  // 消失时整个投影也在屏幕以外，横竖屏均按实际舞台边缘计算行程。
  const outsideX = side * (stage.width / 2 + block.width * block.k / 2 + 1);
  return { frame, block, restX, outsideX, slotY };
}

/**
 * 时间轴的进入、退出段各容纳整列动作。最后一张进完时第一张已停了 (n - 1) 个间隔，
 * 第一张也提前同样时间退出，因此每张在停靠点都恰好停满 lifetime。
 */
export function stackTiming(fps: number, params: Readonly<ParamValues>, count: number) {
  const win = overlayWindows(fps, num(params.inDuration, 1.15), num(params.lifetime, 1.9), num(params.outDuration, 1.05));
  const available = Math.min(win.in.end - win.in.start, win.out.end - win.out.start);
  // 极短时间轴仍留出至少 30% 的进出段给滑动；常规时长留 0.24 秒。
  const reserve = Math.min(0.24, available * 0.3);
  const stagger = count < 2 ? 0 : Math.min(num(params.stagger, 0.35), (available - reserve) / (count - 1));
  const entries = Array.from({ length: count }, (_, i) => {
    const lead = (count - 1 - i) * stagger;
    const enter = { start: win.in.start + i * stagger, end: win.in.end - lead };
    const leave = { start: win.out.start - lead, end: win.out.end - lead };
    const cueAt = enter.start + (enter.end - enter.start) * 0.22;
    return { enter, leave, cueAt };
  });
  return { duration: win.duration, entries, stagger };
}

type Entry = ReturnType<typeof stackTiming>['entries'][number];

export function cardAt(entry: Entry, t: number) {
  const enter = progress(t, entry.enter);
  const leave = progress(t, entry.leave);
  const age = Math.max(0, t - entry.cueAt);
  const pop = Math.min(1, age / 0.32);
  const flash = Math.sin(Math.PI * pop) * (1 - leave);
  return {
    visible: t > entry.enter.start && t < entry.leave.end,
    // 0 在停靠位，1 完全出画。入场减速，退场加速。
    shift: Math.pow(1 - enter, 3) + leave * leave,
    iconScale: (0.84 + 0.16 * enter + 0.12 * flash) * (1 - 0.14 * leave),
    flash,
    sweep: Math.min(1, age / 0.61),
    pulse: 0.5 + 0.5 * Math.cos(age * Math.PI * 1.3),
  };
}
