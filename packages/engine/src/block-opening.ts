// 方块怎么打开（docs/structures.md 6.6）：箱子、潜影盒掀盖，门、活板门、栅栏门绕合页转，拉杆扳动，按钮按下去，别的（木桶）换状态。纯计算，不碰显卡。
// 合上、打开两头的样子都是资源栈里那个方块自己的模型，中间是把合着的模型刚体转过去，所以资源包、模组的方块一样能用。
// 认方块靠它有哪些状态，不靠名字：hinge + half + open 是门，half + facing + open 是活板门，in_wall + open 是栅栏门，powered + face 是拉杆和按钮。
import { canonicalBlockState, parseBlockState, type BakedBlock, type BakedQuad } from '@allay/assets';
import * as THREE from 'three';
import { blockEntityOpening } from './block-entities';

/** 会一起动的一组面 */
export interface MovingPart {
  quads: BakedQuad[];
  /** 打开到 k（0 合着、1 全开，可以稍微过头）时在方块内坐标里的变换 */
  at(k: number): THREE.Matrix4;
}
export interface Opening {
  still: BakedQuad[];
  moving: MovingPart[];
  /** 换状态的方块：打开过半时整个换成这些面 */
  opened?: BakedQuad[];
}

const D = Math.PI / 180;
const DIRS: Readonly<Record<string, readonly [number, number]>> = { north: [0, -1], south: [0, 1], west: [-1, 0], east: [1, 0] };
const OPENED = { open: 'true', powered: 'true' } as const;

const parse = (state: string) => parseBlockState(state);
const withProps = (name: string, props: Readonly<Record<string, string>>, patch: Readonly<Record<string, string>>) => canonicalBlockState({ name, props: { ...props, ...patch } });

/** 合着、打开时各是哪个状态；这个方块不能开合时为 null。箱子和潜影盒没有这个状态，两头都是自己 */
export function openStates(state: string): { closed: string; opened: string } | null {
  const b = parse(state);
  if (!b) return null;
  // 发射红石信号的方块很多（红石火把、压力板），只有拉杆和按钮有 face
  const key = 'open' in b.props ? 'open' : 'powered' in b.props && 'face' in b.props ? 'powered' : null;
  if (key) return { closed: withProps(b.name, b.props, { [key]: 'false' }), opened: withProps(b.name, b.props, { [key]: OPENED[key] }) };
  return blockEntityOpening(state) ? { closed: state, opened: state } : null;
}

/** 这个状态本来开着没有（0 或 1）：没写开合时照它画 */
export function restOpen(state: string): number {
  const b = parse(state);
  return b && (b.props.open === 'true' || ('face' in b.props && b.props.powered === 'true')) ? 1 : 0;
}

/**
 * 和这一格是同一个东西的另一格（门和高的植物的上下两半、大箱子、床）：往哪边、它的哪个状态不同；单独一格的为 null
 */
export function partnerOf(state: string): { step: readonly [number, number, number]; prop: string; value: string } | null {
  const b = parse(state);
  if (!b) return null;
  const { half, type, part, facing } = b.props;
  if (half === 'upper') return { step: [0, -1, 0], prop: 'half', value: 'lower' };
  if (half === 'lower') return { step: [0, 1, 0], prop: 'half', value: 'upper' };
  const [x, z] = DIRS[facing ?? ''] ?? [0, 0];
  if (x === 0 && z === 0) return null;
  if (part === 'foot') return { step: [x, 0, z], prop: 'part', value: 'head' };
  if (part === 'head') return { step: [-x, 0, -z], prop: 'part', value: 'foot' };
  // 游戏的 ChestBlock.getConnectedDirection：左半的另一半在朝向的顺时针一侧
  if (type === 'left' && /chest$/.test(b.name)) return { step: [-z, 0, x], prop: 'type', value: 'right' };
  if (type === 'right' && /chest$/.test(b.name)) return { step: [z, 0, -x], prop: 'type', value: 'left' };
  return null;
}

/** 绕过 at 点、方向是 axis 的轴转 angle 弧度 */
function hinge(axis: THREE.Vector3, at: THREE.Vector3, angle: number): THREE.Matrix4 {
  return new THREE.Matrix4().makeTranslation(at.x, at.y, at.z).multiply(new THREE.Matrix4().makeRotationAxis(axis, angle)).multiply(new THREE.Matrix4().makeTranslation(-at.x, -at.y, -at.z));
}
const swing = (quads: BakedQuad[], axis: THREE.Vector3, at: THREE.Vector3, angle: number): MovingPart => ({ quads, at: (k) => hinge(axis, at, angle * k) });
const UP = new THREE.Vector3(0, 1, 0);
const HALF_THICK = 1.5 / 16;

/** 一个面在 dir 方向上的范围 */
function span(q: BakedQuad, [dx, dz]: readonly [number, number]): [number, number] {
  const v = [0, 1, 2, 3].map((i) => q.pos[i * 3]! * Math.abs(dx) + q.pos[i * 3 + 2]! * Math.abs(dz));
  return [Math.min(...v), Math.max(...v)];
}

const corner = (q: BakedQuad, i: number) => new THREE.Vector3(q.pos[i * 3], q.pos[i * 3 + 1], q.pos[i * 3 + 2]);
/** 一个面自己的坐标系：角 0 是原点，两条边和法线是轴 */
function frame(q: BakedQuad): { m: THREE.Matrix4; w: number; h: number } | null {
  const o = corner(q, 0);
  const u = corner(q, 1).sub(o);
  const v = corner(q, 3).sub(o);
  const [w, h] = [u.length(), v.length()];
  if (w < 1e-5 || h < 1e-5) return null;
  u.divideScalar(w);
  v.divideScalar(h);
  return { m: new THREE.Matrix4().makeBasis(u, v, new THREE.Vector3().crossVectors(u, v)).setPosition(o), w, h };
}

/** 两个状态的模型逐面对应、动的面都是同一个转动（拉杆）：求出那根轴和角度；对不上时为 null */
function rotated(from: readonly BakedQuad[], to: readonly BakedQuad[]): Opening | null {
  if (from.length !== to.length) return null;
  const still: BakedQuad[] = [];
  const moving: BakedQuad[] = [];
  let turn: THREE.Matrix4 | null = null;
  for (const [i, a] of from.entries()) {
    const b = to[i]!;
    if (a.pos.every((v, k) => Math.abs(v - b.pos[k]!) < 1e-4)) {
      still.push(a);
      continue;
    }
    const [fa, fb] = [frame(a), frame(b)];
    if (!fa || !fb || Math.abs(fa.w - fb.w) > 1e-3 || Math.abs(fa.h - fb.h) > 1e-3) return null;
    const m = fb.m.multiply(fa.m.invert());
    if (turn && !turn.elements.every((v, k) => Math.abs(v - m.elements[k]!) < 1e-3)) return null;
    turn ??= m;
    moving.push(a);
  }
  if (!turn) return null;
  const q = new THREE.Quaternion().setFromRotationMatrix(turn).normalize();
  const angle = 2 * Math.acos(Math.min(1, Math.abs(q.w)));
  if (angle < 1e-3 || angle > Math.PI - 1e-3) return null;
  const axis = new THREE.Vector3(q.x, q.y, q.z).multiplyScalar(q.w < 0 ? -1 : 1).normalize();
  const shift = new THREE.Vector3().setFromMatrixPosition(turn);
  // 沿轴有平移就不是绕一根轴转
  if (Math.abs(shift.dot(axis)) > 1e-3) return null;
  // 轴上离原点最近的点：c = t/2 + (轴 × t) / (2·tan(角/2))
  const at = shift.clone().multiplyScalar(0.5).add(new THREE.Vector3().crossVectors(axis, shift).multiplyScalar(0.5 / Math.tan(angle / 2)));
  return { still, moving: [swing(moving, axis, at, angle)] };
}

/** closed、opened 是两头的状态烘焙好的面（opened 只有换状态、拉杆要用） */
export function openingOf(state: string, closed: BakedQuad[], opened: BakedQuad[] | null): Opening | null {
  const entity = blockEntityOpening(state);
  if (entity) return { still: entity.still, moving: [{ quads: entity.moving, at: entity.at }] };
  const b = parse(state);
  if (!b) return null;
  const { facing, half, hinge: side, face } = b.props;
  const dir = DIRS[facing ?? ''];
  const swap: Opening | null = opened ? { still: closed, moving: [], opened } : null;
  if ('open' in b.props && dir) {
    const [x, z] = dir;
    // 门：合着时贴在朝向的背面，绕合页那一侧的竖轴转 90°
    if (side === 'left' || side === 'right') {
      const s = side === 'left' ? 1 : -1;
      // 面朝 facing 时的左手边是 (z, −x)
      const at = new THREE.Vector3(0.5 + (-x + s * z) * (0.5 - HALF_THICK), 0, 0.5 + (-z - s * x) * (0.5 - HALF_THICK));
      return { still: [], moving: [swing(closed, UP, at, s * 90 * D)] };
    }
    if ('in_wall' in b.props) {
      // 栅栏门：两边的柱子不动，两扇绕柱子朝 facing 转开
      const across: [number, number] = [Math.abs(z), Math.abs(x)];
      const still: BakedQuad[] = [];
      const leaves: [BakedQuad[], BakedQuad[]] = [[], []];
      for (const q of closed) {
        const [lo, hi] = span(q, across);
        if (hi <= 2 / 16 + 1e-3 || lo >= 14 / 16 - 1e-3) still.push(q);
        else if (hi <= 0.5 + 1e-3) leaves[0].push(q);
        else if (lo >= 0.5 - 1e-3) leaves[1].push(q);
        else return swap;
      }
      const post = (v: number) => new THREE.Vector3(across[0] ? v : 0.5, 0, across[1] ? v : 0.5);
      // 从低坐标那根柱子伸出去的一扇（方向 across）转到 facing：绕 y 转的方向由叉积的符号定
      const s = across[1] * x - across[0] * z;
      return { still, moving: [swing(leaves[0], UP, post(1 / 16), s * 90 * D), swing(leaves[1], UP, post(15 / 16), -s * 90 * D)] };
    }
    if (half === 'top' || half === 'bottom') {
      // 活板门：打开时贴在朝向的背面
      const up = half === 'bottom' ? 1 : -1;
      const at = new THREE.Vector3(0.5 - x * (0.5 - HALF_THICK), half === 'bottom' ? HALF_THICK : 1 - HALF_THICK, 0.5 - z * (0.5 - HALF_THICK));
      return { still: [], moving: [swing(closed, new THREE.Vector3(-z, 0, x), at, up * 90 * D)] };
    }
  }
  if (face !== undefined && 'powered' in b.props && opened) {
    const lever = rotated(closed, opened);
    if (lever) return lever;
    // 按钮：陷进它贴着的那一面 1/16 格
    const n = face === 'floor' ? new THREE.Vector3(0, -1, 0) : face === 'ceiling' ? new THREE.Vector3(0, 1, 0) : dir ? new THREE.Vector3(-dir[0], 0, -dir[1]) : null;
    if (n) return { still: [], moving: [{ quads: closed, at: (k) => new THREE.Matrix4().makeTranslation((n.x * k) / 16, (n.y * k) / 16, (n.z * k) / 16) }] };
  }
  return swap;
}

/** 一个烘焙好的方块在这个位置画哪些面（带权重的变体已经挑好） */
export function quadsOf(b: BakedBlock, pick: (part: number, weights: readonly number[]) => number): BakedQuad[] {
  return b.parts.flatMap((p, i) => (p.choices.length === 1 ? p.choices[0]! : p.choices[pick(i, p.choices.map((c) => c.weight))]!).quads);
}
