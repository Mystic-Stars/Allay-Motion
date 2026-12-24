// 弯肘、弯膝，和手里东西的微调（docs/02-engine.md 2.12.3）。游戏的模型手臂和腿都是一整块，没有关节：
// 这里把挂在手臂、腿上的长方体（本体、外套、盔甲、附魔光效）在中间那一圈切开，下半截绕这一圈的中线转，
// 切口上的点放在两截夹角的平分面上，所以怎么弯都不会裂开。只在创建时要求了（bend）才切，不要求的模型几何不变。
import type { HandGrip, LimbBends, LimbGoal, LimbGoals } from '@allay/template-sdk';
import * as THREE from 'three';
import type { HandSlot } from './held-items';
import { goalPoint, goalWeight, intoParentOf, solveTwoBone } from './two-bone';

/** 最多弯多少度（再大下半截就穿进上半截里了） */
export const MAX_BEND = 150;
/** 平分面上的点离中线最远放大到这么多倍：弯过 90° 以后外角不再变尖 */
const MITRE = Math.SQRT2;

interface Split {
  geometry: THREE.BufferGeometry;
  /** 伸直时的位置、法线 */
  rest: Float32Array;
  normals: Float32Array;
  /** 每个顶点：0 上半截、1 切口、2 下半截 */
  kind: Uint8Array;
}

/** 在 y = h 切开一份长方体几何（每个面 4 个顶点、6 个下标，boxesGeometry 和 partGeometry 的写法），就地改 */
export function splitBoxes(geometry: THREE.BufferGeometry, h: number): Split {
  const P = geometry.getAttribute('position');
  const N = geometry.getAttribute('normal');
  const U = geometry.getAttribute('uv');
  const pos: number[] = [];
  const nor: number[] = [];
  const uv: number[] = [];
  const kind: number[] = [];
  const idx: number[] = [];
  type Vertex = [number, number, number, number, number, number];
  const quad = (vs: readonly Vertex[], n: number, side: 0 | 2) => {
    const base = pos.length / 3;
    for (const v of vs) {
      pos.push(v[0], v[1], v[2]);
      nor.push(N.getX(n), N.getY(n), N.getZ(n));
      uv.push(v[3], v[4]);
      kind.push(v[5] === 1 ? 1 : side);
    }
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  };
  const cut = (a: Vertex, b: Vertex): Vertex => {
    const k = (h - a[1]) / (b[1] - a[1]);
    return [a[0] + (b[0] - a[0]) * k, h, a[2] + (b[2] - a[2]) * k, a[3] + (b[3] - a[3]) * k, a[4] + (b[4] - a[4]) * k, 1];
  };
  for (let q = 0; q + 3 < P.count; q += 4) {
    const v = [0, 1, 2, 3].map((i): Vertex => [P.getX(q + i), P.getY(q + i), P.getZ(q + i), U.getX(q + i), U.getY(q + i), 0]) as [Vertex, Vertex, Vertex, Vertex];
    const upper = v.map((p) => p[1] < h);
    if (upper.every((u) => u === upper[0])) quad(v, q, upper[0] ? 0 : 2);
    else if (upper[0] === upper[1]) {
      const [a, b] = [cut(v[1], v[2]), cut(v[0], v[3])];
      quad([v[0], v[1], a, b], q, upper[0] ? 0 : 2);
      quad([b, a, v[2], v[3]], q, upper[0] ? 2 : 0);
    } else {
      const [a, b] = [cut(v[0], v[1]), cut(v[3], v[2])];
      quad([v[0], a, b, v[3]], q, upper[0] ? 0 : 2);
      quad([a, v[1], v[2], b], q, upper[0] ? 2 : 0);
    }
  }
  const rest = new Float32Array(pos);
  const normals = new Float32Array(nor);
  geometry.setAttribute('position', new THREE.BufferAttribute(rest.slice(), 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(normals.slice(), 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(idx);
  // 弯起来以后仍在这个球里，不用每帧重算
  let radius = 0;
  for (let i = 0; i < rest.length; i += 3) radius = Math.max(radius, Math.hypot(rest[i]!, rest[i + 1]! - h, rest[i + 2]!));
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, h, 0), radius * MITRE);
  return { geometry, rest, normals, kind: new Uint8Array(kind) };
}

/** 按转角 a（弧度，绕 x）摆好一份切开的几何 */
export function bendSplit(s: Split, h: number, a: number): void {
  const pos = s.geometry.getAttribute('position').array as Float32Array;
  const nor = s.geometry.getAttribute('normal').array as Float32Array;
  const [c, d] = [Math.cos(a), Math.sin(a)];
  const len = Math.min(MITRE, 1 / Math.cos(a / 2));
  const [mc, ms] = [Math.cos(a / 2) * len, Math.sin(a / 2) * len];
  for (let i = 0; i < s.kind.length; i++) {
    const k = i * 3;
    const y = s.rest[k + 1]! - h;
    const z = s.rest[k + 2]!;
    const ring = s.kind[i] === 1;
    const low = s.kind[i] === 2;
    pos[k + 1] = h + (ring ? -z * ms : low ? y * c - z * d : y);
    pos[k + 2] = ring ? z * mc : low ? y * d + z * c : z;
  }
  // 法线：切口两边的面各按自己那一截的方向，所以按面（4 个顶点）里不在切口上的顶点判断
  for (let q = 0; q < s.kind.length; q += 4) {
    const low = s.kind[q] === 2 || s.kind[q + 1] === 2 || s.kind[q + 2] === 2;
    for (let i = q; i < q + 4; i++) {
      const k = i * 3;
      const y = s.normals[k + 1]!;
      const z = s.normals[k + 2]!;
      nor[k + 1] = low ? y * c - z * d : y;
      nor[k + 2] = low ? y * d + z * c : z;
    }
  }
  s.geometry.getAttribute('position').needsUpdate = true;
  s.geometry.getAttribute('normal').needsUpdate = true;
}

/** 一条手臂或腿 */
class Limb {
  private readonly splits: Split[] = [];
  private readonly hinge: number;
  /** 末端的中心：手掌、脚底（部件坐标） */
  private readonly tip: THREE.Vector3;
  /** 下半截上挂的东西（手里的物品） */
  private readonly lower = new THREE.Group();
  private angle = 0;

  constructor(readonly part: THREE.Object3D, private readonly sign: 1 | -1) {
    // 关节在本体（第一个网格）的正中间
    const meshes = part.children.filter((o): o is THREE.Mesh<THREE.BufferGeometry> => o instanceof THREE.Mesh);
    const box = new THREE.Box3();
    if (meshes[0]) box.setFromBufferAttribute(meshes[0].geometry.getAttribute('position') as THREE.BufferAttribute);
    this.hinge = meshes[0] ? (box.min.y + box.max.y) / 2 : 4;
    // 末端只看第一个长方体（24 个顶点）：同一份几何里后面的是外层皮肤，鼓出去一圈
    const core = meshes[0]?.geometry.getAttribute('position');
    if (core) box.makeEmpty();
    for (let i = 0; core && i < Math.min(24, core.count); i++) box.expandByPoint(new THREE.Vector3().fromBufferAttribute(core, i));
    this.tip = core ? new THREE.Vector3((box.min.x + box.max.x) / 2, box.max.y, (box.min.z + box.max.z) / 2) : new THREE.Vector3(0, 10, 0);
    // 附魔光效和它底下那层共用一份几何，所以只切每一份几何一次
    for (const g of new Set(meshes.map((m) => m.geometry))) this.splits.push(splitBoxes(g, this.hinge));
    this.lower.name = 'lower';
    this.lower.matrixAutoUpdate = false;
    for (const o of [...part.children]) if (o.name.startsWith('hand:')) this.lower.add(o);
    part.add(this.lower);
  }

  set(degrees: number): void {
    const a = (this.sign * Math.min(MAX_BEND, Math.max(0, Number.isFinite(degrees) ? degrees : 0)) * Math.PI) / 180;
    if (a === this.angle) return;
    this.angle = a;
    for (const s of this.splits) bendSplit(s, this.hinge, a);
    this.lower.matrix.makeTranslation(0, this.hinge, 0).multiply(new THREE.Matrix4().makeRotationX(a)).multiply(new THREE.Matrix4().makeTranslation(0, -this.hinge, 0));
    this.lower.matrixWorldNeedsUpdate = true;
  }

  /** 末端伸直了还差多少才能放低到 goal（部件上一层的坐标，y 朝下） */
  short(goal: THREE.Vector3): number {
    const p = this.part.position;
    const reach = this.tip.length() * this.part.scale.x * 0.999;
    const flat = Math.hypot(goal.x - p.x, goal.z - p.z);
    return goal.y - p.y - Math.sqrt(Math.max(0, reach * reach - flat * flat));
  }

  /** 从摆好的姿势（degrees 是肘或膝）转到末端碰着 goal，按 weight 混合 */
  reach(goal: THREE.Vector3, weight: number, pole: number, degrees: number): void {
    const { position: a, quaternion: q, scale } = this.part;
    const at = (y: number) => new THREE.Vector3(this.tip.x, y, this.tip.z).multiply(scale).applyQuaternion(q).add(a);
    const axis = new THREE.Vector3(this.sign, 0, 0).applyQuaternion(q);
    const r = solveTwoBone(a, at(this.hinge), at(this.tip.y), axis, goal, pole, (MAX_BEND * Math.PI) / 180);
    q.slerp(r.swing.multiply(q), weight);
    const from = Math.min(MAX_BEND, Math.max(0, Number.isFinite(degrees) ? degrees : 0));
    this.set(from + ((r.angle * 180) / Math.PI - from) * weight);
  }
}

export interface LimbParts {
  rightArm: THREE.Object3D;
  leftArm: THREE.Object3D;
  rightLeg: THREE.Object3D;
  leftLeg: THREE.Object3D;
}

const GOALS = [['rightFoot', 'rightKnee'], ['leftFoot', 'leftKnee'], ['rightHand', 'rightElbow'], ['leftHand', 'leftElbow']] as const;
/** 身体最多往下沉几个模型像素（腿长 12） */
const MAX_SETTLE = 8;

/**
 * 给四肢加上关节。盔甲和手里的东西都挂好以后再调用；返回按度数、按目标摆的函数，在部件都摆好以后调。
 * object 是整个角色：目标点在它所在的坐标系里
 */
export function addLimbBends(parts: LimbParts, object: THREE.Object3D): (bends: LimbBends | undefined, reach?: LimbGoals) => void {
  // 模型空间 y 朝下、正面朝 −z：前臂往前弯是绕 x 负转，小腿往后弯是正转
  const limbs = { rightElbow: new Limb(parts.rightArm, -1), leftElbow: new Limb(parts.leftArm, -1), rightKnee: new Limb(parts.rightLeg, 1), leftKnee: new Limb(parts.leftLeg, 1) };
  return (bends, reach) => {
    const goals = GOALS.flatMap(([end, joint]) => {
      const goal: LimbGoal | undefined = reach?.[end];
      const weight = goal ? goalWeight(goal.weight) : 0;
      const point = weight > 0 ? goalPoint(goal?.point) : null;
      if (point && goal) return [{ limb: limbs[joint], joint, weight, point, pole: Number.isFinite(goal.pole) ? ((goal.pole ?? 0) * Math.PI) / 180 : 0 }];
      limbs[joint].set(bends?.[joint] ?? 0);
      return [];
    });
    if (goals.length === 0) return;
    const into = intoParentOf(parts.rightLeg, object);
    for (const g of goals) g.point.applyMatrix4(into);
    if (reach?.settle === true) {
      // 脚够不着地时整个身体往下沉，两只脚里要得多的那只说了算
      const drop = Math.min(MAX_SETTLE, goals.reduce((max, g) => (g.joint.endsWith('Knee') ? Math.max(max, g.limb.short(g.point) * g.weight) : max), 0));
      if (drop > 0) for (const o of parts.rightLeg.parent?.children ?? []) o.position.y += drop;
    }
    for (const g of goals) g.limb.reach(g.point, g.weight, g.pole, bends?.[g.joint] ?? 0);
  };
}

/** 握着的地方（手臂部件坐标，像素）：手臂末端的中间，ItemInHandLayer 把物品原点放在这附近 */
const GRIP = { right: [-1, 10, -2], left: [1, 10, -2] } as const;

/** 手里的东西再挪、再转、再放大（绕握着的地方）。没给过的时候什么都不加 */
export function setHandGrip(slot: HandSlot, hand: 'right' | 'left', grip: HandGrip | undefined): void {
  let holder = slot.group.children.find((o) => o.name === 'grip');
  if (!holder) {
    if (!grip) return;
    holder = new THREE.Group();
    holder.name = 'grip';
    holder.matrixAutoUpdate = false;
    holder.add(...slot.group.children);
    slot.group.add(holder);
  }
  const n = (v: number | undefined, fallback = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);
  const r = THREE.MathUtils.degToRad;
  const [x, y, z] = GRIP[hand];
  const scale = Math.max(0.001, n(grip?.scale, 1));
  // 位移按角色自己的方向（手臂垂下时）：x 往角色的左边、y 往上、z 往前；模型空间的 y、z 是反的。转角和部件的转动同向
  holder.matrix
    .makeTranslation(x + n(grip?.x), y - n(grip?.y), z - n(grip?.z))
    .multiply(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(r(n(grip?.rotX)), r(n(grip?.rotY)), r(n(grip?.rotZ)), 'ZYX')))
    .multiply(new THREE.Matrix4().makeScale(scale, scale, scale))
    .multiply(new THREE.Matrix4().makeTranslation(-x, -y, -z));
  holder.matrixWorldNeedsUpdate = true;
}
