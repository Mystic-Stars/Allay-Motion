import type { SetupContext, StageInfo } from '@allay/template-sdk';
import { anchorTopLeft, fitScale, guiLayout, type Anchor } from '../../_lib/src/gui';
import { num, str } from '../../_lib/src/gui-kit';
import { refDurations, refFrameAt, timeAtRef } from '../../_lib/src/ref-track';
import { overlayWindows } from '../../_lib/src/timing';
import { fifth, fourth, lead, leftWing, numeral, rightWing, second, sixth, third, type Track } from './tracks';

// 引擎把终点也渲染出来。第 280 帧到第 281 帧是退出保护窗，最后的 PTS 是 281/60。
export const SEG = { inStart: 1, inEnd: 120, outStart: 186, outEnd: 280 };
export const CUE = 23;
const tracks = [lead, second, third, fourth, fifth, sixth, numeral];
const clamp = (v: number, low: number, high: number) => Math.min(high, Math.max(low, v));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

export function ramp(frame: number, start: number, end: number) {
  return clamp((frame - start) / (end - start), 0, 1);
}

export function choreography(ctx: SetupContext) {
  const { params, stage } = ctx;
  const defaults = refDurations(SEG);
  const windows = overlayWindows(stage.fps,
    clamp(num(params.inDuration, defaults.inDuration), 0.2, 3),
    clamp(num(params.hold, defaults.hold), 0.2, 12),
    clamp(num(params.outDuration, defaults.outDuration), 0.2, 3));
  const custom = params.easing && params.easing !== 'linear' ? ctx.ease.from(params.easing) : null;
  // 变速时把音效帧当作固定分界，退出和进入各自重算。保留子帧的小数。
  function frameAt(t: number) {
    if (t <= windows.in.start) return ramp(t, 0, windows.in.start);
    if (t >= windows.out.end) return SEG.outEnd + ramp(t, windows.out.end, windows.duration);
    const frame = refFrameAt(t, windows, SEG);
    if (!custom || (frame >= SEG.inEnd && frame <= SEG.outStart)) return frame;
    const start = frame < CUE ? SEG.inStart : frame < SEG.inEnd ? CUE : SEG.outStart;
    const end = frame < CUE ? CUE : frame < SEG.inEnd ? SEG.inEnd : SEG.outEnd;
    const progress = ramp(frame, start, end);
    const warped = progress === 0 || progress === 1 ? progress : clamp(custom(progress), 0, 1);
    return mix(start, end, warped);
  }
  return { windows, frameAt, cueTime: timeAtRef(CUE, windows, SEG) };
}

// 读帧外包框随长羽伸缩。窄幅在版心内收住飞行轨迹，保留底部消隐。
export function placement(stage: Pick<StageInfo, 'width' | 'height'>, anchor: Anchor, scale: number, margin: number, span: number) {
  const width = 548 + (span / 0.68 - 1) * 214;
  const height = 156;
  const unit = fitScale(stage, Math.min(stage.width / 640, stage.height / 360) * scale, width, height, margin);
  const layout = guiLayout(stage, unit);
  const { x, y } = anchorTopLeft(layout, anchor, width, height, margin / unit);
  const centerX = layout.x(x + width / 2);
  return {
    unit, centerX, centerY: layout.y(y + height / 2),
    left: 320 + (-stage.width / 2 + margin - centerX) / unit,
    right: 320 + (stage.width / 2 - margin - centerX) / unit,
    contain: stage.width <= stage.height || anchor !== 'center' || scale !== 1 || span > 0.68,
  };
}

export type Layout = ReturnType<typeof placement>;

export function readLayout(ctx: SetupContext) {
  const { params, stage } = ctx;
  const span = clamp(num(params.span, 0.68), 0.45, 0.84);
  const layout = placement(stage, str(params.anchor, 'center') as Anchor, clamp(num(params.scale, 1), 0.5, 1.5),
    clamp(num(params.margin, 48), 12, 96), span);
  return { layout, span, feathers: Math.round(clamp(num(params.feathers, 6), 3, 10)) };
}

export interface Pose {
  x: number;
  y: number;
  ax: number;
  ay: number;
  bx: number;
  by: number;
  opacity: number;
}

export function sampleTrack(track: Track, frame: number): Pose {
  let lo = 0;
  let hi = track.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (frame < track[mid]![0]) hi = mid;
    else lo = mid;
  }
  const a = track[lo]!;
  const b = track[hi]!;
  const t = ramp(frame, a[0], b[0]);
  const first = track[0]![0];
  const last = track[track.length - 1]![0];
  return {
    x: mix(a[1], b[1], t), y: mix(a[2], b[2], t),
    ax: mix(a[3], b[3], t), ay: mix(a[4], b[4], t),
    bx: mix(a[5], b[5], t), by: mix(a[6], b[6], t),
    opacity: ramp(frame, first, first + 1) * (1 - ramp(frame, last - 1, last)),
  };
}

function containX(pose: Pose, layout: Layout) {
  if (layout.contain) {
    const extent = Math.abs(pose.ax) + Math.abs(pose.bx) + 1;
    pose.x = clamp(pose.x, layout.left + extent, layout.right - extent);
  }
  return pose;
}

export function wingPose(frame: number, side: 'left' | 'right', span: number, layout: Layout) {
  const p = sampleTrack(side === 'left' ? leftWing : rightWing, frame);
  const factor = span / 0.68;
  const mirror = side === 'left' ? 1 : -1;
  // 长羽和短羽共用一个根。改变长度时同时补偿沿横轴的位移。
  p.x += mirror * p.ax * (1 - factor);
  p.y += mirror * p.ay * (1 - factor);
  p.ax *= mirror * factor;
  p.ay *= mirror * factor;
  if (layout.contain) p.opacity *= ramp(frame, 18, 26) * (1 - ramp(frame, 264, 280));
  return containX(p, layout);
}

export function splitText(text: string, limit: number) {
  const letters: string[] = [];
  for (const { segment } of new Intl.Segmenter('en', { granularity: 'grapheme' }).segment(text)) {
    if (letters.length === limit) break;
    letters.push(segment);
  }
  return letters;
}

export interface TitleSlot {
  glyph: string;
  track: number;
  offset: number;
  width: number;
  height: number;
}

export function titleSlots(text: string): TitleSlot[] {
  const glyphs = splitText(text, 40);
  const letters = glyphs.filter(glyph => glyph.trim());
  if (letters.length === 0) return [];
  // 六个字位、一个空格和数字各有原位，替换等长字词时也保留原片的不等宽排版。
  if (glyphs.length === 8 && !glyphs[6]!.trim() && letters.length === 7) {
    return letters.map((glyph, track) => ({ glyph, track, offset: 0, width: 1, height: 1 }));
  }
  const widths = glyphs.map(glyph => !glyph.trim() ? 0.46 : /[ilI1.,!]/.test(glyph) ? 0.55 : /[\u2e80-\uffff]/u.test(glyph) ? 1.48 : 1);
  const gap = 0.13;
  const total = widths.reduce((sum, width) => sum + width + gap, -gap);
  const unit = Math.min(45, 300 / total);
  let cursor = 312 - total * unit / 2;
  const slots: TitleSlot[] = [];
  for (const [index, glyph] of glyphs.entries()) {
    const width = widths[index]! * unit;
    const center = cursor + width / 2;
    cursor += width + gap * unit;
    if (!glyph.trim()) continue;
    const track = letters.length === 1 ? 3 : Math.round(6 * slots.length / (letters.length - 1));
    const rest = sampleTrack(tracks[track]!, 140);
    const height = Math.min(1, unit / 29);
    slots.push({ glyph, track, offset: center - rest.x, width: width / (2 * rest.ax), height });
  }
  return slots;
}

export function letterPose(frame: number, slot: TitleSlot, layout: Layout) {
  const pose = sampleTrack(tracks[slot.track]!, frame);
  pose.x += slot.offset;
  pose.ax *= slot.width;
  pose.ay *= slot.width;
  pose.bx *= slot.height;
  pose.by *= slot.height;
  return containX(pose, layout);
}

// 开头两帧是失焦的铜色弧，读帧要分清羽缝；末帧残弧恢复暖金色。
export function metalAt(frame: number) {
  const rush = 1 - ramp(frame, 1, 15);
  const fall = ramp(frame, 265, 275) * (1 - ramp(frame, 275, 279));
  const copper = 1 - ramp(frame, 2, 6);
  return {
    blur: .64 + 4.65 * rush * rush + 1.13 * fall,
    glow: .044 + .028 * rush,
    red: 1 + .64 * copper,
    green: 1 + .28 * copper,
    warmth: 1 - .76 * ramp(frame, 274, 279),
    wing: .48 + .52 * ramp(frame, 22, 32),
  };
}
