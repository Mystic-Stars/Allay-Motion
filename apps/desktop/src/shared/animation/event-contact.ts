// 两人的世界间距取同一时刻的父级变换、路径和位置。接触按握点与武器有效长度预排，不依赖前一帧。
import { isResourceId } from '@allay/template-sdk';
import { compositionPath, toOuterTime } from './composition-time';
import { round, type EaseEval } from './edit';
import type { DuelPlan } from './event-plan';
import { resolveShared } from './resolve';
import type { AnimationDoc, Layer } from './schema';
import { layerPlanes } from './stage-geometry';

export const CONTACT = 0.78;
const REFERENCE = 0.75;
export function weaponReach(item: string) {
  const path = item.split(':').at(-1)!;
  if (/(?:^|_)(?:spear|trident)$/.test(path)) return 1.18;
  if (/(?:^|_)(?:axe|pickaxe|mace|hammer)$/.test(path)) return 0.54;
  if (/(?:^|_)(?:dagger|stick|knife)$/.test(path)) return 0.43;
  return REFERENCE;
}

/** 半间距以格为单位。横斩用刃部交接，刺击用靠近尖端的一段。反击使用换手后的武器。 */
export function contactLayout(plan: DuelPlan) {
  const { pairing } = plan;
  const lead = pairing?.reach ?? weaponReach(plan.weapon);
  const rival = pairing?.rivalReach ?? weaponReach(plan.rivalWeapon);
  const attack = pairing?.attack ?? 'sweep';
  const forward = (lead - REFERENCE) * 0.65 + (attack === 'thrust' ? lead * 0.28 : 0);
  const parry = plan.shield ? 0 : rival * 0.52;
  const guard = pairing ? Math.min(plan.distance / 2 - 0.16, CONTACT + (forward + parry) / 2) : CONTACT;
  const counter = pairing ? CONTACT + (rival - REFERENCE) * 0.33 : CONTACT;
  const side = pairing?.reverse ? -1 : 1;
  return {
    lead, rival, attack, guard, counter, side,
    approach: Math.min(plan.distance / 2 - 0.08, guard + 0.3),
    blockX: (shieldX: number) => side * (plan.shield || !pairing ? shieldX + (guard - CONTACT) : (forward - parry + REFERENCE * 0.52) / 2),
    counterX: side * (-counter + 0.25),
  };
}

type Player = Extract<Layer, { type: 'player' }>;
function hand(player: Player, key: 'mainHand' | 'offHand') {
  const item = player.items?.[key];
  const id = typeof item === 'string' ? item : item?.id;
  const full = id && !id.includes(':') ? 'minecraft:' + id : id;
  return full && isResourceId(full) ? full : undefined;
}

/** 只读取外观副本的来源，不挪动画布上的角色。跨合成、时间重映射和部位挂接没有可靠的共同坐标。 */
export function readDuelPair(doc: AnimationDoc, plan: DuelPlan, leadId: string, rivalId: string, ease: EaseEval) {
  const ids = [leadId, rivalId] as const;
  const a = doc.layers.find((l) => l.id === leadId);
  const b = doc.layers.find((l) => l.id === rivalId);
  if (leadId === rivalId || a?.type !== 'player' || b?.type !== 'player') return null;
  const paths = ids.map((id) => compositionPath(doc, id));
  if (paths[0]!.at(-1)?.id !== paths[1]!.at(-1)?.id || paths.some((path) => path.some((g) => g.remap))) return null;
  const byId = new Map(doc.layers.map((l) => [l.id, l]));
  for (const id of ids) {
    for (let layer = byId.get(id); layer; layer = byId.get(layer.parent ?? '')) if (layer.attach) return null;
  }
  const resolved = resolveShared(toOuterTime(doc));
  const { planes } = layerPlanes(resolved, plan.at, ease);
  const points = ids.map((id) => {
    const index = resolved.layers.findIndex((l) => l.id === id);
    const plane = planes[index]!;
    const player = resolved.layers[index]!;
    const size = player.type === 'player' ? player.size : 0;
    return { ...plane.origin, unit: size * Math.hypot(plane.up.x, plane.up.y, plane.up.z) };
  });
  const left = points[0]!;
  const right = points[1]!;
  const unit = (left.unit + right.unit) / 2;
  if (unit < 1e-4) return null;
  const spacing = round(Math.hypot(right.x - left.x, right.z - left.z) / unit, 2);
  if (!Number.isFinite(spacing)) return null;
  const distance = Math.min(12, Math.max(3, spacing));
  const next: DuelPlan = {
    ...plan, distance, weapon: hand(a, 'mainHand') ?? plan.weapon, rivalWeapon: hand(b, 'mainHand') ?? plan.rivalWeapon,
    shield: hand(b, 'offHand') === 'minecraft:shield', pairing: { attack: plan.pairing?.attack ?? 'sweep', reverse: left.x > right.x },
  };
  return { plan: next, spacing };
}
