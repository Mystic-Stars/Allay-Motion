// D020。倒下、等待、施救和复活的所有分界都从时间轴重算，不累积帧间状态。
import type { ParamValues, StageInfo } from '@allay/template-sdk';
import { refBlock } from '../../_lib/src/dungeons/layout';
import { num } from '../../_lib/src/gui-kit';
import { overlayWindows, progress } from '../../_lib/src/timing';

export type Mode = 'solo' | 'revive' | 'team';
export const HEART = { width: 49, height: 43, pitch: 56, limit: 6 };
const clamp = (n: number) => Math.max(0, Math.min(n, 1));
const smooth = (n: number) => n * n * (3 - 2 * n);
const lives = (n: number) => Math.max(0, Math.min(HEART.limit, Math.round(n)));

export function rescuePlan(fps: number, params: Readonly<ParamValues>) {
  const hold = num(params.hold, 4);
  const win = overlayWindows(fps, num(params.inDuration, 0.5), hold, num(params.outDuration, 0.5));
  const mode: Mode = params.mode === 'solo' || params.mode === 'team' ? params.mode : 'revive';
  // 短片优先保留救援时间，先缩短等待。即使只剩很短的停留段，也留四分之一给完成反馈。
  const resultTime = Math.min(0.72, hold / 4);
  const available = hold - resultTime;
  const length = Math.min(available, num(params.reviveTime, 2.4));
  const approach = Math.min(available - length, num(params.reviveAt, 0.78));
  const start = win.in.end + approach;
  const end = start + length;
  const from = lives(num(params.livesFrom, 3));
  const to = lives(num(params.livesTo, 2));
  const loss = win.in.end + Math.min(hold * 0.24, 0.45);
  return {
    ...win, mode, from, to,
    hold: { start: win.in.end, end: win.out.start },
    rescue: { start, end },
    result: { start: end, end: end + resultTime },
    change: { start: loss, end: loss + Math.min(hold * 0.52, 0.42 + Math.abs(to - from) * 0.12) },
  };
}

export type RescuePlan = ReturnType<typeof rescuePlan>;

export function rescueLayout(stage: Pick<StageInfo, 'width' | 'height'>, params: Readonly<ParamValues>, plan: RescuePlan) {
  const anchor = params.anchor === 'top' || params.anchor === 'bottom' ? params.anchor : 'center';
  const scale = num(params.scale, 1);
  const margin = num(params.margin, 52);
  const compact = params.generation === '2';
  const block = refBlock(stage, 888, 536, { scale, margin, anchor: plan.mode === 'team' ? 'center' : anchor });
  const slots = Math.max(3, plan.from, plan.to);
  const tray = refBlock(stage, slots * HEART.pitch + 28, 108, {
    scale: Math.min(scale, 1.32) * (compact ? 0.9 : 1), margin, anchor: 'topLeft',
  });
  return { block, tray, slots, diameter: compact ? 202 : 224 };
}

export function rescueAt(plan: RescuePlan, t: number) {
  const enter = progress(t, plan.in);
  const leave = smooth(progress(t, plan.out));
  const alpha = smooth(enter) * (1 - leave);
  const hud = smooth(clamp((enter - 0.26) / 0.74)) * (1 - leave);
  const saving = plan.mode === 'revive';
  const green = saving ? progress(t, plan.rescue) : 0;
  const saved = saving && t >= plan.rescue.end;
  const result = saving ? progress(t, plan.result) : 0;
  const age = Math.max(0, t - plan.in.start);
  const beat = Math.pow(0.5 + 0.5 * Math.cos(age * 2 * Math.PI / 0.87), 4);
  const arrival = smooth(clamp(enter * 2 - 1));
  // 白圈表示等待中的剩余时间，施救后绿圈从十二点开始独立走满一圈。
  const remaining = 1 - progress(t, plan.hold);
  const seconds = Math.max(0, Math.ceil(plan.hold.end - Math.max(t, plan.hold.start) - 1e-8));
  const pulse = result === 1 ? 0 : Math.sin(Math.PI * result);
  return {
    visible: t > plan.in.start && t < plan.out.end,
    alpha, hud, remaining, green, saved, seconds, beat, pulse, result,
    helping: saving && t >= plan.rescue.start && !saved,
    dim: alpha * (1 - 0.79 * smooth(result)),
    red: alpha * (0.78 + 0.22 * beat) * (1 - green * 0.62) * (1 - smooth(result)),
    scale: 1 + 0.17 * (1 - arrival) + pulse * 0.075 - leave * 0.08,
    loss: progress(t, plan.change),
  };
}

export type RescueFrame = ReturnType<typeof rescueAt>;

/** 失去生命时从右到左熄灭，补回时反向。一次改变多颗时共享同一个受限的时间窗。 */
export function heartAt(plan: RescuePlan, index: number, change: number) {
  const full = index < plan.from;
  if (full === (index < plan.to)) return { fill: full ? 1 : 0, flash: 0, scale: 1, dy: 0 };
  const order = full ? plan.from - 1 - index : index - plan.from;
  const steps = Math.abs(plan.to - plan.from);
  const u = clamp(change * (1 + (steps - 1) * 0.55) - order * 0.55);
  const flash = u === 0 || u === 1 ? 0 : Math.sin(Math.PI * u);
  const fill = full ? 1 - smooth(u) : smooth(u);
  return { fill, flash, scale: 1 + 0.21 * flash, dy: -6 * flash };
}
