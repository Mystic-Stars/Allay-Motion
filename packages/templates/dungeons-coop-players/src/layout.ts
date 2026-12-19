// D021。参数中的编号从 1 开始，0 或超出当前名单的编号关闭相应事件。
import type { ParamValues, StageInfo } from '@allay/template-sdk';
import { refBlock } from '../../_lib/src/dungeons/layout';
import type { Anchor } from '../../_lib/src/gui';
import { num, str } from '../../_lib/src/gui-kit';
import { overlayWindows, progress } from '../../_lib/src/timing';

const SIDES: readonly Anchor[] = ['topLeft', 'topRight', 'left', 'right', 'bottomLeft', 'bottomRight'];
const clamp = (x: number) => Math.max(0, Math.min(1, x));
const smooth = (x: number) => x * x * (3 - 2 * x);
const indexOf = (n: number, count: number) => Number.isInteger(n) && n > 0 && n <= count ? n - 1 : -1;

export function partyPlan(fps: number, params: Readonly<ParamValues>, count: number) {
  const hold = num(params.hold, 4.2);
  const win = overlayWindows(fps, num(params.inDuration, 0.4), hold, num(params.outDuration, 0.4));
  const join = indexOf(num(params.joinIndex, 0), count);
  const down = indexOf(num(params.downIndex, 0), count);
  const from = clamp(num(params.healthFrom, 1));
  const to = clamp(num(params.healthTo, 0));
  // 先移开原有行，空出完整一格后让新玩家与提示一起滑入，最后单独撤走提示。
  const span = Math.min(2, hold * 0.66);
  const start = win.in.end + Math.min(hold - span, num(params.joinAt, 0.6));
  const open = { start, end: start + span * 0.08 };
  const arrive = { start: open.end, end: start + span * 0.3 };
  const retract = { start: start + span * 0.84, end: start + span };
  // 同一玩家的掉血最早在加入完成后开始。给空血后的灰化和伤害余量留一段时间。
  const drain = Math.min(0.42, hold * 0.24);
  const settle = Math.min(0.38, hold * 0.18);
  const earliest = down === join && join >= 0 ? arrive.end : win.in.end;
  const hit = Math.max(earliest, Math.min(win.out.start - drain - settle, win.in.end + num(params.downAt, 2.55)));
  const change = { start: hit, end: hit + drain };
  const rest = { start: change.end, end: change.end + settle };
  return { ...win, join, down, from, to, open, arrive, retract, change, rest };
}

export type PartyPlan = ReturnType<typeof partyPlan>;

export function healthAt(plan: PartyPlan, index: number, base: number, t: number) {
  if (index !== plan.down || plan.from === plan.to) {
    const health = index === plan.down ? plan.from : base;
    return { health, trail: health, gray: health === 0 ? 1 : 0, hit: 0, heal: 0 };
  }
  const { from, to } = plan;
  const u = progress(t, plan.change);
  const settled = progress(t, plan.rest);
  const health = from + (to - from) * smooth(u);
  const delayed = from + (to - from) * smooth(settled);
  const gray = to === 0 ? smooth(settled) : from === 0 ? 1 - smooth(u) : 0;
  const flash = u === 1 ? 0 : Math.sin(Math.PI * u);
  return {
    health,
    trail: Math.max(health, delayed),
    gray,
    hit: from > to ? flash : 0,
    heal: from < to ? flash : 0,
  };
}

export function partyAt(plan: PartyPlan, t: number) {
  const start = progress(t, plan.in);
  const end = progress(t, plan.out);
  const entry = progress(t, plan.arrive);
  const close = progress(t, plan.retract);
  const shift = Math.pow(1 - start, 3) + end * end;
  const joinShift = Math.max(shift, Math.pow(1 - entry, 3));
  return {
    visible: t > plan.in.start && t < plan.out.end,
    shift, joinShift,
    gap: plan.join < 0 ? 1 : smooth(progress(t, plan.open)),
    joined: plan.join >= 0 && t > plan.arrive.start,
    toastVisible: plan.join >= 0 && t > plan.arrive.start && t < plan.retract.end,
    toastShift: Math.max(joinShift, close * close),
    shine: entry === 1 ? 0 : Math.sin(Math.PI * entry),
  };
}

export function partyLayout(stage: Pick<StageInfo, 'width' | 'height'>, params: Readonly<ParamValues>, count: number, join: number) {
  const anchor = SIDES.find(side => side === params.anchor) ?? 'topLeft';
  const bottom = anchor === 'bottomLeft' || anchor === 'bottomRight';
  const right = anchor === 'right' || anchor === 'topRight' || anchor === 'bottomRight';
  const compact = params.generation === '2';
  const width = compact ? 306 : 346;
  const height = compact ? 76 : 88;
  const gap = num(params.gap, 12);
  const pitch = height + gap;
  const banner = join >= 0 && str(params.joinText, '').trim() ? 54 + gap : 0;
  const rows = Math.max(height, count * pitch - gap);
  const block = refBlock(stage, width, rows + banner, {
    anchor, scale: num(params.scale, 1.2), margin: num(params.margin, 54),
  });
  const restX = block.x(0);
  const outside = right ? stage.width / 2 + 1 : -stage.width / 2 - width * block.k - 1;
  const x = (shift: number) => restX + (outside - restX) * shift;
  const y = (index: number, opened: number) => {
    let row = index;
    if (join >= 0 && index !== join) {
      if (bottom && index < join) row += 1 - opened;
      if (!bottom && index > join) row -= 1 - opened;
    }
    return block.y((bottom ? banner : 0) + pitch * row);
  };
  const toastY = block.y(bottom ? 0 : rows + gap);
  return { block, width, height, x, y, toastY, face: height - 24 };
}

export type PartyLayout = ReturnType<typeof partyLayout>;
