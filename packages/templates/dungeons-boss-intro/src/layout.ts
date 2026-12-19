// D024。标题、立绘按一块排版，顶部血条按 D011 独立停靠。全部单位为 1080p 参考像素。
import type { ParamValues, StageInfo } from '@allay/template-sdk';
import { refBlock } from '../../_lib/src/dungeons/layout';
import type { Anchor } from '../../_lib/src/gui';
import { bool, num } from '../../_lib/src/gui-kit';
import { overlayWindows, progress } from '../../_lib/src/timing';

// 与 D011 的 layout.ts、D0 的 bar_fill 和 bar_tick 取值一致。内置模板之间不能直接导入。
export const BAR = { width: 727, height: 90, margin: 35, y: 72, h: 16, nameY: 15, nameSize: 2.6, dot: 10 };
export const CARD = { width: 1056, height: 320, portraitWidth: 352, portraitHeight: 404, gap: 38 };
const ANCHORS: readonly Anchor[] = ['topLeft', 'top', 'topRight', 'left', 'center', 'right', 'bottomLeft', 'bottom', 'bottomRight'];
type Stage = Pick<StageInfo, 'width' | 'height'>;
const smooth = (v: number) => v * v * (3 - 2 * v);
const clamp = (v: number) => Math.max(0, Math.min(1, v));

export function introLayout(stage: Stage, params: Readonly<ParamValues>, portrait: boolean) {
  const side = params.side === 'right' ? 1 : -1;
  const second = params.generation === '2';
  const bar = bool(params.withBar, true) ? refBlock(stage, BAR.width, BAR.height, {
    anchor: 'top', margin: BAR.margin, scale: num(params.barScale, 1),
  }) : null;
  const reserve = bar ? (BAR.margin + BAR.height) * bar.k + 22 : 0;
  const stack = portrait && stage.width < stage.height * 1.25;
  const horizontal = portrait && !stack;
  const width = CARD.width + (horizontal ? CARD.portraitWidth + CARD.gap : 0);
  const height = stack ? CARD.height + CARD.portraitHeight : horizontal ? CARD.portraitHeight + 24 : CARD.height;
  const anchor = ANCHORS.find(a => a === params.anchor) ?? 'center';
  const margin = num(params.margin, 38);
  const block = refBlock({ width: stage.width, height: stage.height - reserve }, width, height, {
    anchor, margin, scale: num(params.scale, 1.18),
  });
  const center = block.point(width / 2, height / 2);
  // 居中停靠优先对准屏幕中心，放不下时只下移避开血条所需的距离。
  const middle = anchor === 'center' || anchor === 'left' || anchor === 'right';
  const topLimit = stage.height / 2 - reserve - (height / 2 + margin) * block.k;
  center.y = middle ? Math.min(0, topLimit) : center.y - reserve / 2;
  const textX = horizontal ? -side * (CARD.portraitWidth + CARD.gap) / 2 : 0;
  const textY = stack ? -CARD.portraitHeight / 2 : 0;
  const portraitX = horizontal ? side * (CARD.width + CARD.gap) / 2 : 0;
  const portraitY = stack ? CARD.height / 2 : 0;
  const outsideX = side * (stage.width / 2 + width * block.k / 2 + 1);
  return { bar, block, side, second, center, textX, textY, portraitX, portraitY, stack, outsideX };
}

export type IntroLayout = ReturnType<typeof introLayout>;

export function textFit(width: number, height: number, boxWidth: number, boxHeight: number) {
  return Math.min(1, boxWidth / Math.max(1, width), boxHeight / Math.max(1, height));
}

export function introTiming(fps: number, params: Readonly<ParamValues>) {
  const win = overlayWindows(fps, num(params.inDuration, 0.92), num(params.hold, 2.65), num(params.outDuration, 0.62));
  const at = (u: number) => win.in.start + (win.in.end - win.in.start) * u;
  const stay = win.out.start - win.in.end;
  const hasBar = bool(params.withBar, true);
  // 极短停留也必须先看见完整装饰线，再展开血条，最后给满血条留出独立显示时间。
  return {
    ...win, hasBar,
    dim: { start: win.in.start, end: at(0.32) },
    slide: { start: at(0.12), end: at(0.57) },
    title: { start: at(0.34), end: at(0.72) },
    ornament: { start: at(0.49), end: at(0.94) },
    bar: { start: win.in.end, end: win.in.end + Math.min(0.5, stay * 0.36) },
    retire: hasBar ? { start: win.in.end + stay * 0.56, end: win.in.end + stay * 0.88 } : win.out,
    hit: at(0.49),
  };
}

export type IntroTiming = ReturnType<typeof introTiming>;

export function introAt(plan: IntroTiming, t: number) {
  const slide = progress(t, plan.slide);
  const retire = progress(t, plan.retire);
  const opacity = smooth(clamp(slide * 2.7)) * (1 - smooth(retire));
  const line = progress(t, plan.ornament);
  const bar = plan.hasBar ? smooth(progress(t, plan.bar)) : 0;
  const exit = smooth(progress(t, plan.out));
  return {
    visible: t > plan.in.start && t < plan.out.end,
    dim: smooth(progress(t, plan.dim)) * (1 - smooth(retire)),
    travel: (1 - slide) ** 3 + 0.09 * retire * retire,
    name: opacity,
    epithet: opacity * smooth(progress(t, plan.title)),
    line: (1 - (1 - line) ** 3) * (1 - smooth(retire)),
    flash: Math.sin(Math.PI * line),
    bar, barAlpha: bar * (1 - exit),
    elapsed: Math.max(0, t - plan.hit),
  };
}

export type IntroFrame = ReturnType<typeof introAt>;

/** 血条在中间向两侧揭开，贴图、分段点始终用展开后的坐标。 */
export function barSlice(open: number, phases: number) {
  const count = Math.min(6, Math.max(1, Math.round(phases)));
  const left = BAR.width * (1 - clamp(open)) / 2;
  const right = BAR.width - left;
  return {
    left, right,
    dots: Array.from({ length: count - 1 }, (_, i) => {
      const x = BAR.width * (i + 1) / count;
      const from = Math.max(left, x - BAR.dot / 2);
      const to = Math.min(right, x + BAR.dot / 2);
      return { x, from, to, u: (from - x) / BAR.dot + 0.5, v: (to - x) / BAR.dot + 0.5 };
    }),
  };
}
