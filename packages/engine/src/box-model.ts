// 通用的盒子模型（F5，docs/decisions.md“生物和方块实体模型的接口”）：生物和箱子、潜影盒这类实体渲染的方块都是
// “部件树 + 每个部件若干长方体”，长方体按贴图布局展开（和玩家模型同一套规则，见 player-model.ts 文件头）。
// 这里只有构建器；每种实体的数据在 entity-models/ 里，是我们按公开的贴图布局量出来写的数值。
// 额外的规则：
// - 镜像（mirror）的长方体：先照常展开，再以长方体在 x 上的中线为轴把位置翻过去（贴图坐标不变），所以左右两面的贴图对调、每面左右翻转。
// - 部件的转动：先移到枢轴，按 Z、Y、X 的顺序转（rotation = Rz·Ry·Rx，弧度），子部件跟着父部件。
import * as THREE from 'three';
import { boxFaces } from './player-model';

export type Vec3 = readonly [number, number, number];

export interface ModelBox {
  /** 贴图里展开图的左上角（贴图像素） */
  uv: readonly [number, number];
  /** 最小角和尺寸（模型像素，y 朝下，正面朝 −z） */
  from: Vec3;
  size: Vec3;
  /** 往外扩（不改贴图） */
  grow?: number;
  mirror?: boolean;
  /** 贴图坐标（连同 uv）按宽、高乘多少：长方体不是一像素对一像素贴的（箭、经验球）、贴图比 texSize 高的（带箱子的船） */
  uvScale?: readonly [number, number];
  /** 不画的面（模型空间的方向：down 是 y 小的那面，north 是 z 小的那面），床的身子和床腿有不画的面；镜像前按名字算，同游戏 */
  hide?: readonly BoxFaceName[];
}

/** 长方体六个面的名字，顺序同 modelBoxFaces 的输出（游戏的 Direction） */
export const BOX_FACE_NAMES = ['down', 'up', 'west', 'north', 'east', 'south'] as const;
export type BoxFaceName = (typeof BOX_FACE_NAMES)[number];

export interface ModelPart {
  name: string;
  pivot: Vec3;
  /** 初始转角（弧度） */
  rotation?: Vec3;
  /** 整个部件（连同子部件）以枢轴为中心等比缩放（末影龙头颅 0.75）；先转再缩，和游戏的 PartPose.scaled 一样 */
  scale?: number;
  boxes: readonly ModelBox[];
  children?: readonly ModelPart[];
}

export interface BoxFace {
  corners: [number, number, number][];
  normal: [number, number, number];
  uv: [number, number][];
}

/** 一个长方体的六个面（模型像素、贴图像素）；处理镜像 */
export function modelBoxFaces(b: ModelBox): BoxFace[] {
  const all = boxFaces({ uv: [b.uv[0], b.uv[1]], from: [b.from[0], b.from[1], b.from[2]], size: [b.size[0], b.size[1], b.size[2]], grow: b.grow ?? 0 });
  const [ku, kv] = b.uvScale ?? [1, 1];
  const faces = (b.hide ? all.filter((_, i) => !b.hide!.includes(BOX_FACE_NAMES[i]!)) : all).map((f) => (b.uvScale ? { ...f, uv: f.uv.map(([u, v]): [number, number] => [u * ku, v * kv]) } : f));
  if (!b.mirror) return faces;
  const mid = 2 * b.from[0] + b.size[0];
  return faces.map((f) => ({
    corners: f.corners.map(([x, y, z]) => [mid - x, y, z] as [number, number, number]).reverse(),
    normal: [-f.normal[0], f.normal[1], f.normal[2]],
    uv: [...f.uv].reverse(),
  }));
}

/** 若干长方体合成一个几何体（模型像素；贴图坐标按贴图尺寸归一）；没有长方体时为 null */
export function boxesGeometry(boxes: readonly ModelBox[], texW: number, texH: number): THREE.BufferGeometry | null {
  if (boxes.length === 0) return null;
  const pos: number[] = [];
  const nor: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  for (const b of boxes)
    for (const f of modelBoxFaces(b)) {
      // 厚度为 0 的长方体（翅膀、鳍这类面片）只有两面有面积；面积为 0 的面不画
      const [a, c] = [f.corners[0]!, f.corners[2]!];
      const flat = [0, 1, 2].filter((k) => a[k] === c[k]).length > 1;
      if (flat) continue;
      const base = pos.length / 3;
      for (let i = 0; i < 4; i++) {
        pos.push(...f.corners[i]!);
        nor.push(...f.normal);
        // 引擎的贴图第一行在 v = 1（数据在 CPU 上翻过），所以 v 取 1 − v
        uv.push(f.uv[i]![0] / texW, 1 - f.uv[i]![1] / texH);
      }
      idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

export interface BuiltModel {
  /** 模型空间（模型像素，y 朝下）的根；外面由调用方放到世界里 */
  root: THREE.Group;
  /** 按部件名找枢轴（名字在一棵树里唯一） */
  parts: ReadonlyMap<string, THREE.Group>;
  /** 每个部件的初始转角，setPose 在它上面加 */
  rest: ReadonlyMap<string, Vec3>;
  geometries: THREE.BufferGeometry[];
}

/** 用部件树建模型：每个部件一个 Group（位置 = 枢轴，转角 ZYX），长方体的网格挂在上面 */
export function buildBoxModel(parts: readonly ModelPart[], texSize: readonly [number, number], material: THREE.Material): BuiltModel {
  const root = new THREE.Group();
  const map = new Map<string, THREE.Group>();
  const rest = new Map<string, Vec3>();
  const geometries: THREE.BufferGeometry[] = [];
  const add = (spec: ModelPart, parent: THREE.Group) => {
    if (map.has(spec.name)) throw new Error(`duplicate part ${spec.name}`);
    const g = new THREE.Group();
    g.name = spec.name;
    g.position.set(...spec.pivot);
    const r = spec.rotation ?? [0, 0, 0];
    g.rotation.set(r[0], r[1], r[2], 'ZYX');
    if (spec.scale !== undefined) g.scale.setScalar(spec.scale);
    const geom = boxesGeometry(spec.boxes, texSize[0], texSize[1]);
    if (geom) {
      geometries.push(geom);
      g.add(new THREE.Mesh(geom, material));
    }
    parent.add(g);
    map.set(spec.name, g);
    rest.set(spec.name, r);
    for (const c of spec.children ?? []) add(c, g);
  };
  for (const p of parts) add(p, root);
  return { root, parts: map, rest, geometries };
}

/** 部件树里所有的长方体（连同所在部件的名字），给测试和覆盖检查用 */
export function allBoxes(parts: readonly ModelPart[]): { part: string; box: ModelBox }[] {
  const out: { part: string; box: ModelBox }[] = [];
  const walk = (p: ModelPart) => {
    for (const box of p.boxes) out.push({ part: p.name, box });
    for (const c of p.children ?? []) walk(c);
  };
  for (const p of parts) walk(p);
  return out;
}
