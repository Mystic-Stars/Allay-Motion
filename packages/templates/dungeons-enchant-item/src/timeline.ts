// D017 每一笔支出和升级都在 setup 中排好。画面和声音使用同一组绝对时刻。
import type { ParamValues, StageInfo } from '@allay/template-sdk';
import { ENCHANT_SLOT, petalOffsets, type EnchantEntry } from '../../_lib/src/dungeons/enchant';
import { parseSlot, type SlotState } from '../../_lib/src/dungeons/item-panel';
import { refBlock } from '../../_lib/src/dungeons/layout';
import type { Anchor } from '../../_lib/src/gui';
import { num, str } from '../../_lib/src/gui-kit';
import { progress, type Windows } from '../../_lib/src/timing';

export const CARD = {
  width: 1100, height: 928,
  point: { x: 869, y: 123 },
  slots: { x: 550, y: 432, pitch: 324, zoom: 1.72, rankY: 569, labelY: 618 },
  button: { x: 867, y: 790, w: 320, h: 110 },
} as const;
export const BEATS = { focus: 0.055, selected: 0.20, spend: 0.26, single: 0.62, multiple: 0.8, spread: 0.34 } as const;
export const VISUALS = {
  '1': { face: '#201b24', header: '#302735', inset: '#16121c', seam: '#705776', violet: '#bd71ff', gold: '#ffd76b' },
  '2': { face: '#181b2a', header: '#262c40', inset: '#101523', seam: '#585b8e', violet: '#a88aff', gold: '#ffe39a' },
} as const;

export function enchantLayout(stage: Pick<StageInfo, 'width' | 'height'>, anchor: Anchor, scale: number, margin: number) {
  return refBlock(stage, CARD.width, CARD.height, { anchor, scale, margin });
}

export interface Point { x: number; y: number }

export function slotCenter(index: number): Point {
  return { x: CARD.slots.x + (index - 1) * CARD.slots.pitch, y: CARD.slots.y };
}

const offsets = petalOffsets();
export function petalCenter(index: number, petal: number): Point {
  const { x, y } = slotCenter(index);
  const [dx, dy] = offsets[petal]!;
  return { x: x + dx * CARD.slots.zoom, y: y + dy * CARD.slots.zoom };
}

export const RADIUS = {
  empty: CARD.slots.zoom * ENCHANT_SLOT.half,
  petal: CARD.slots.zoom * ENCHANT_SLOT.petal,
  chosen: CARD.slots.zoom * ENCHANT_SLOT.half * 0.8,
} as const;

function readSlot(row: string): SlotState {
  const slot = parseSlot(row);
  // 外部文本把已学的附魔留在候选列表里时，保持第一个已有等级的选项锁定。
  if (slot.kind === 'options') {
    const learned = slot.options.find((entry) => entry !== null && entry.level > 0);
    if (learned) return { kind: 'chosen', entry: learned };
  }
  return slot;
}

const bounded = (n: number, min: number, max: number) => Math.max(min, Math.min(max, Math.round(n)));

export interface Charge {
  launch: number;
  arrival: number;
  target: Point;
  bend: number;
}
export interface Upgrade {
  start: number;
  impact: number;
  end: number;
  charges: Charge[];
}

export function planEnchant(params: Readonly<ParamValues>, win: Windows) {
  const rows = str(params.slots, '').split('\n', 3);
  const slots = Array.from({ length: 3 }, (_, i) => readSlot(rows[i] ?? ''));
  const choose = bounded(num(params.choose, 2), 1, 3) - 1;
  const candidate = bounded(num(params.candidate, 2), 1, 3) - 1;
  const slot = slots[choose]!;
  let entry: EnchantEntry | null = null;
  if (slot.kind === 'chosen') entry = slot.entry;
  if (slot.kind === 'options') entry = slot.options[candidate] ?? null;
  const initial = entry?.level ?? 0;
  const points = bounded(num(params.pointsFrom, 9), 0, 9999);
  const cost = bounded(num(params.cost, 2), 1, 9);
  const requested = bounded(num(params.levels, 1), 1, 3);
  const wanted = entry ? Math.min(requested, 3 - initial) : 0;
  const count = Math.min(wanted, Math.floor(points / cost));
  const duration = win.out.start - win.in.end;
  const at = (p: number) => win.in.end + p * duration;
  const end = count > 1 ? BEATS.multiple : BEATS.single;
  const span = (end - BEATS.spend) / Math.max(1, count);
  const upgrades: Upgrade[] = [];
  for (let i = 0; i < count; i++) {
    const start = at(BEATS.spend + i * span);
    const impact = at(BEATS.spend + (i + 1) * span);
    const spread = cost === 1 ? 0 : (impact - start) * BEATS.spread;
    const target = slotCenter(choose);
    const charges = Array.from({ length: cost }, (_, j) => {
      const u = cost === 1 ? 0.5 : j / (cost - 1);
      return {
        launch: start + u * spread,
        arrival: impact - (1 - u) * spread,
        target,
        bend: 66 + (u - 0.5) * 138,
      };
    });
    upgrades.push({ start, impact, end: impact + Math.min(duration * 0.16, (impact - start) * 0.88), charges });
  }
  return {
    slots, choose, candidate, entry, initial, points, cost, wanted, upgrades,
    focus: { start: at(BEATS.focus), end: at(BEATS.selected) },
    reject: { start: at(BEATS.spend), end: at(BEATS.spend + 0.17) },
  };
}

export type Plan = ReturnType<typeof planEnchant>;

export function flightPoint(charge: Charge, t: number) {
  const u = progress(t, { start: charge.launch, end: charge.arrival });
  const from = CARD.point;
  const to = charge.target;
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const length = Math.hypot(dx, dy);
  const bend = 4 * u * (1 - u) * charge.bend / length;
  return {
    x: from.x + dx * u + dy * bend,
    y: from.y + dy * u - dx * bend,
    u,
  };
}

export function enchantFrame(t: number, plan: Plan) {
  let level = plan.initial;
  let points = plan.points;
  let press = 0;
  let pulse = 0;
  let burst = 1;
  let collapse = plan.initial > 0 ? 1 : 0;
  for (const upgrade of plan.upgrades) {
    const { start, impact, end, charges } = upgrade;
    for (const charge of charges) {
      if (t >= charge.launch) points--;
      const depart = progress(t, { start: charge.launch, end: charge.launch + (impact - start) * 0.23 });
      pulse = Math.max(pulse, Math.sin(Math.PI * depart));
    }
    const push = progress(t, { start, end: start + (impact - start) * 0.24 });
    if (push < 1) press = Math.sin(Math.PI * push);
    // 第一笔点数飞来时合拢其余花瓣，最后一颗落位才点亮这一阶。
    collapse = Math.max(collapse, progress(t, { start: start + (impact - start) * 0.24, end: charges[0]!.arrival }));
    if (t >= impact) {
      level++;
      burst = progress(t, { start: impact, end });
    }
  }
  const short = plan.upgrades.length < plan.wanted && level === plan.initial + plan.upgrades.length;
  const status = !plan.entry ? 'empty' : level === 3 ? 'max' : short ? 'short' : level === plan.initial + plan.wanted ? 'done' : 'ready';
  const reject = progress(t, plan.reject);
  const focus = plan.entry ? progress(t, plan.focus) : 0;
  return {
    level, points, status, press, pulse, burst, focus,
    collapse: collapse * collapse * (3 - 2 * collapse),
    shake: short && !plan.upgrades.length ? Math.sin(4 * Math.PI * reject) * Math.sin(Math.PI * reject) : 0,
  };
}

export type EnchantFrame = ReturnType<typeof enchantFrame>;
