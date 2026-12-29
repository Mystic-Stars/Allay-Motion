// 角色检查都在共同父级的坐标里做。只比较同一三维场景中真正有深度关系的物体。
// 外形用收紧的躯干和握点估算，脚用编辑器的标准人形尺寸，不据此断言已经穿模。
import { propValue, type EaseEval } from './edit';
import { surfaceAt, type GroundStructure } from './ground';
import { gripAt, hasLimbs, limbAt } from './limbs';
import type { ResolvedLayer } from './resolve';
import { roleSize } from './roles';
import type { LayerFrame } from './stage-geometry';

type Point = readonly [number, number, number];
type Role = Extract<ResolvedLayer, { type: 'player' | 'entity' }>;

export interface Person {
  layer: Role;
  center: Point;
  unit: number;
  feet?: readonly [Point, Point];
  grips: Point[];
}
export interface Floor {
  layer: Extract<ResolvedLayer, { type: 'structure' | 'block' }>;
  origin: Point;
  unit: number;
  angle: number;
  surface: GroundStructure;
}
export interface Weapon { id: string; point: Point }
const horizontal = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[2] - b[2]);
const weaponId = /(?:^|[:/_])(?:sword|axe|pickaxe|trident|spear|mace)$/;
const position = (l: ResolvedLayer, frame: LayerFrame, t: number, ease: EaseEval): Point =>
  [frame.offset.x + frame.onPath.x, frame.offset.y + frame.onPath.y, propValue(l, 'z', t, ease) + frame.onPath.z];

/** 缩放或扭转会改变竖直方向、半径或接地点，不能可靠判断的姿势留给人看。 */
function uprightUnit(l: ResolvedLayer, frame: LayerFrame, t: number, ease: EaseEval): number {
  const scale = propValue(l, 'scale', t, ease);
  if (!(scale > 0) || l.links || l.attach || l.repeat) return 0;
  if (Math.abs(propValue(l, 'rotX', t, ease)) > 1 || Math.abs(propValue(l, 'rotZ', t, ease) + frame.onPath.angle) > 1) return 0;
  for (const prop of ['scaleX', 'scaleY', 'scaleZ', 'stretch'] as const) if (propValue(l, prop, t, ease) !== 1) return 0;
  return scale;
}

export function personAt(l: Role, frame: LayerFrame, t: number, ease: EaseEval): Person | null {
  const activeFoot = (l.ik?.rightFoot && propValue(l, 'rightFootIk', t, ease) > 0) || (l.ik?.leftFoot && propValue(l, 'leftFootIk', t, ease) > 0);
  if (!hasLimbs(l) || (l.type === 'player' ? l.crouch : l.baby || l.controls) || l.sway || (l.ik?.settle && activeFoot) || propValue(l, 'fall', t, ease) > 0.02) return null;
  const unit = l.size * uprightUnit(l, frame, t, ease);
  if (!(unit > 0)) return null;
  const body: Person = { layer: l, center: position(l, frame, t, ease), unit, grips: [] };
  if (!activeFoot) {
    body.feet = [limbAt(l, 'rightFoot', t, ease), limbAt(l, 'leftFoot', t, ease)];
  }
  if (l.type === 'player' && l.items) for (const hand of ['mainHand', 'offHand'] as const) {
    const item = l.items[hand];
    if (!item || !weaponId.test(typeof item === 'string' ? item : item.id)) continue;
    if (l.ik?.[hand === 'mainHand' ? 'rightHand' : 'leftHand'] || propValue(l, hand === 'mainHand' ? 'mainHandScale' : 'offHandScale', t, ease) < 0.1) continue;
    body.grips.push(gripAt(l, hand, t, ease));
  }
  return body;
}

export function weaponAt(l: Extract<ResolvedLayer, { type: 'item' }>, frame: LayerFrame, t: number, ease: EaseEval): Weapon | null {
  if (!weaponId.test(l.item) || l.mode || l.shatter || l.links || l.repeat || l.attach || propValue(l, 'scale', t, ease) < 0.01) return null;
  return { id: l.id, point: position(l, frame, t, ease) };
}

export function floorAt(l: Floor['layer'], frame: LayerFrame, t: number, ease: EaseEval, surface: GroundStructure): Floor | null {
  if (l.path || l.shatter) return null;
  const unit = l.size * uprightUnit(l, frame, t, ease);
  if (!(unit > 0)) return null;
  const [x, y, z] = position(l, frame, t, ease);
  // 单个方块的原点在中心，结构的原点已在底面。
  return { layer: l, origin: [x, l.type === 'block' ? y - unit / 2 : y, z], unit, angle: propValue(l, 'rotY', t, ease) * Math.PI / 180, surface };
}

const sole = (p: Person) => p.center[1] - roleSize(p.layer)[1] * p.unit / 2;

/** 只算脚底附近、身体高度稳定、两脚同时水平滑动的情形。迈步时只要有一脚站稳就不报。 */
export function slideDistance(a: Person, b: Person): number {
  if (!a.feet || !b.feet || Math.abs(a.unit - b.unit) > 0.01 * b.unit || Math.abs(a.center[1] - b.center[1]) > 0.045 * b.unit) return 0;
  let distance = horizontal(a.center, b.center);
  for (const i of [0, 1] as const) {
    const left = a.feet[i], right = b.feet[i];
    if (Math.abs(left[1] - sole(a)) > 0.12 * a.unit || Math.abs(right[1] - sole(b)) > 0.12 * b.unit || Math.abs(left[1] - right[1]) > 0.08 * b.unit) return 0;
    distance = Math.min(distance, horizontal(left, right));
  }
  return distance / b.unit;
}

/** 同一结构实际画出的朝上表面。两脚都有支撑面且都离地时才报告，避开台阶边和洞口。 */
export function groundGap(person: Person, floors: readonly Floor[]): { gap: number; level: boolean } | null {
  if (!person.feet || !floors.length) return null;
  let gap = Infinity, farthest = -Infinity;
  for (const foot of person.feet) {
    if (Math.abs(foot[1] - sole(person)) > 0.1 * person.unit) return null;
    let best = -Infinity;
    for (const { origin, angle, unit, surface } of floors) {
      const [sx, , sz] = surface.data.size;
      const dx = (foot[0] - origin[0]) / unit, dz = (foot[2] - origin[2]) / unit;
      const x = Math.cos(angle) * dx - Math.sin(angle) * dz + sx / 2;
      const z = Math.sin(angle) * dx + Math.cos(angle) * dz + sz / 2;
      if (x < 0 || x >= sx || z < 0 || z >= sz) continue;
      const limit = (foot[1] - origin[1] + 0.15 * person.unit) / unit;
      const top = surfaceAt(surface, x, z, limit);
      if (top !== null && top <= limit) best = Math.max(best, origin[1] + top * unit);
    }
    if (!Number.isFinite(best)) return null;
    gap = Math.min(gap, (foot[1] - best) / person.unit);
    farthest = Math.max(farthest, (foot[1] - best) / person.unit);
  }
  // 即使只用了一份结构，两只脚也可能在不同台阶上。此时用常量 Y 无法同时让两脚落地。
  return { gap, level: farthest - gap < 0.01 };
}

export const torsosOverlap = (a: Person, b: Person) =>
  horizontal(a.center, b.center) < 0.24 * Math.min(a.unit, b.unit) && Math.abs(a.center[1] - b.center[1]) < 0.38 * Math.min(a.unit, b.unit);
export const inTorso = (point: Point, b: Person) =>
  horizontal(point, b.center) < 0.11 * b.unit && Math.abs(point[1] - b.center[1] - 0.05 * b.unit) < 0.26 * b.unit;
