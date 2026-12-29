// 动作、相机、音效、特效和标记都从同一组事件时刻排起，便于改速度、改落点和事后对齐。
import { round } from './edit';
import type { DuelPlan, EventCueName, EventPlan, MiningPlan } from './event-plan';

// 可见区间是半开区间。保留起点的精确帧时间，避免 2/30 秒被舍入成 0.0667 而晚出现一帧。
export const eventTime = (plan: EventPlan, elapsed: number) => elapsed === 0 ? plan.at : round(plan.at + elapsed / plan.speed);

/** 预览取动作刚显现的画面。例如成就卡的入点还在画外，翻滚的入点还没起身。 */
export function cuePreviewTime(plan: EventPlan, cue: EventCue) {
  const offset: Record<string, number> = {
    dash: 0.1, draw: 0.11, slash: 0.09, guard: 0.03, shove: 0.12, roll: 0.32, counter: 0.04,
    mine: 0.11, tap: 0.02, fracture: 0.16, pickup: 0.33, reward: 0.41,
  };
  return cue.at + (offset[cue.label] ?? 0) / plan.speed;
}

/** 以下两个时刻表以动作本身的秒数表示。出现在文档上时才统一换成主时间轴的时刻。 */
export function duelTimes(plan: DuelPlan) {
  const guard = plan.impact;
  const roll = guard + 0.55;
  const counter = guard + (plan.ending === 'counter' ? 1.17 : 1.84);
  return {
    draw: guard * 0.48, slash: guard * 0.8, guard, shove: guard + 0.09,
    roll, counter, end: plan.ending === 'roll' ? roll + 1.45 : counter + 0.94,
  };
}

export function miningTimes(plan: MiningPlan) {
  const strikes = Array.from({ length: plan.swings }, (_, i) => (i + 0.68) * plan.period);
  const fracture = strikes.at(-1)!;
  return { strikes, fracture, pickup: fracture + 0.99, reward: fracture + 1.18, end: fracture + 2.88 };
}

export interface EventCue {
  key: string;
  label: EventCueName;
  at: number;
  sound?: string | undefined;
  gain: number;
  rate: number;
}

export const eventEnd = (plan: EventPlan) => eventTime(plan, (plan.kind === 'duel' ? duelTimes(plan) : miningTimes(plan)).end);

/** cue.key 是图层组内的稳定名称。标记和音效分别和组 ID 拼起来，在两个名单里共用这个名字。 */
export function eventCues(plan: EventPlan): EventCue[] {
  const cue = (label: EventCueName, dt: number, fallback?: string, gain = 1, rate = 1, key: string = label): EventCue => {
    const override = plan.soundOverrides?.[label];
    const sound = override === undefined ? fallback : override ?? undefined;
    return { key, label, at: eventTime(plan, dt), sound, gain: round(plan.gain * gain), rate };
  };
  if (plan.kind === 'duel') {
    const t = duelTimes(plan);
    return [
      cue('dash', 0),
      cue('draw', t.draw, 'minecraft:item.armor.equip_iron', 0.5, 1.3),
      cue('slash', t.slash, 'minecraft:entity.player.attack.sweep', 0.78),
      cue('guard', t.guard, plan.shield ? 'minecraft:item.shield.block' : 'minecraft:block.anvil.land', 0.76, 1.15),
      cue('shove', t.shove, 'minecraft:entity.player.attack.knockback', 0.55),
      ...(plan.ending === 'counter' ? [] : [cue('roll', t.roll, 'minecraft:entity.player.small_fall', 0.56, 0.9)]),
      ...(plan.ending === 'roll' ? [] : [cue('counter', t.counter, 'minecraft:entity.player.attack.crit', 0.88)]),
    ];
  }
  const t = miningTimes(plan);
  return [
    cue('mine', 0),
    ...t.strikes.slice(0, -1).map((dt, i) => cue('tap', dt, 'minecraft:block.stone.hit', 0.53, 0.96 + i * 0.04, `tap-${i + 1}`)),
    cue('fracture', t.fracture, 'minecraft:block.stone.break', 0.94),
    cue('pickup', t.pickup, 'minecraft:entity.item.pickup', 0.74, 1.28),
    cue('reward', t.reward, 'minecraft:entity.experience_orb.pickup', 0.74, 1.1),
  ];
}
