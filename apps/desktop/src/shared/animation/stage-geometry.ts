import { roleSize } from './roles';
// 预览里直接选中、变换图层用的平面几何（docs/animation-editor.md 6.10）。除了文字和结构有多大要引擎量（MeasuredBounds），都由编辑器自己算：
// 每个图层在舞台平面上的位置、旋转、缩放（沿父级相乘），以及它在自己坐标里的半宽半高。
// 坐标是舞台的设计单位（原点在中心、+y 向上），与 ctx.stage 和动画文档一致。
//
// 运动镜头按图层和父级的三维基向量投影并反求。静态相机沿用平面近似：只取 x、y、rotZ、scale 组成平面变换；透视相机下按图层原点的深度整体缩放（D / (D − z)，第三轮），
// 图层自己的厚度和 rotX / rotY 造成的透视变形不算，
// rotX / rotY 只用来算方块、物品在画面上投影出来的外框。引擎量出来之前，文字的宽高按字的种类估
// （中日韩文字 9 个字体像素宽，其余 6 个，高 9 个）。结构按量出的盒子的八个角投影。这些都写进 10.9。
import { basis, cameraPlane, type Basis, type Projection } from './camera-plane';
import { cameraViewAt, type CameraView } from './camera-math';
import { isPartLayer, placedLight } from './schema';
import type { Perspective } from './schema';
import { pinnedLayers } from './scene3d';
import { cameraIdAt, shotCamera } from './shots';
import { linkedFrame } from './property-links';
import { childTime, seenAt } from './composition-time';
import type { EaseEval } from './edit';
import { propValue } from './edit';
import type { ResolvedDoc, ResolvedLayer } from './resolve';
import { facingYaw } from './facing';
import { insideShape, pathAt, pathShift, pathTable, shapeHalf, type AnimPath, type PathTable } from './path';

/** 平面仿射：x' = a·x + c·y + e，y' = b·x + d·y + f */
export interface Affine {
  a: number;
  b: number;
  c: number;
  d: number;
  e: number;
  f: number;
}

export const IDENTITY: Affine = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };

export function multiply(m: Affine, n: Affine): Affine {
  return { a: m.a * n.a + m.c * n.b, b: m.b * n.a + m.d * n.b, c: m.a * n.c + m.c * n.d, d: m.b * n.c + m.d * n.d, e: m.a * n.e + m.c * n.f + m.e, f: m.b * n.e + m.d * n.f + m.f };
}

export function invert(m: Affine): Affine {
  const det = m.a * m.d - m.b * m.c || 1e-12;
  return { a: m.d / det, b: -m.b / det, c: -m.c / det, d: m.a / det, e: (m.c * m.f - m.d * m.e) / det, f: (m.b * m.e - m.a * m.f) / det };
}

export function apply(m: Affine, x: number, y: number): { x: number; y: number } {
  return { x: m.a * x + m.c * y + m.e, y: m.b * x + m.d * y + m.f };
}

/** 平移 · 旋转（度，逆时针为正）· 缩放（两个方向可以不同） */
export function trs(x: number, y: number, rotDeg: number, scale: number, scaleY = scale): Affine {
  const r = (rotDeg * Math.PI) / 180;
  const [cos, sin] = [Math.cos(r), Math.sin(r)];
  return { a: cos * scale, b: sin * scale, c: -(sin * scaleY), d: cos * scaleY, e: x, f: y };
}

/** 不算 scale 时三个方向各乘多少（同 runtime.template.js 的 stretched） */
export function stretchOf(v: (prop: 'scaleX' | 'scaleY' | 'scaleZ' | 'stretch') => number): [number, number, number] {
  const k = Math.min(100, Math.max(0.01, v('stretch')));
  const w = 1 / Math.sqrt(k);
  return [v('scaleX') * w, v('scaleY') * k, v('scaleZ') * w];
}

export interface LayerFrame {
  id: string;
  /** 父级链上的平面变换（不含图层自己的大小） */
  parent: Affine;
  /** 整个世界变换 = parent · trs(x, y, rotZ, scale) */
  world: Affine;
  /** 图层自己坐标里的外框半宽、半高（设计单位，已乘图层自己的大小） */
  halfW: number;
  halfH: number;
  /** 外框中心在图层自己坐标里的位置：文字左对齐、结构立在原点上时不在原点 */
  midX: number;
  midY: number;
  /** 立体内容投影到画面上的外框（横平竖直，设计单位）；有它时框和点选都用它 */
  outline?: { x0: number; y0: number; x1: number; y1: number };
  visible: boolean;
  /** 当前合成内的透明度，离屏组的透明度在压平后才参与 */
  opacity: number;
  solo: boolean;
  locked: boolean;
  /** 在 doc.layers 里的位置（画的顺序） */
  index: number;
  /** 高比宽多放大几倍；拖旋转手柄时把图层里的点还原成没拉伸的 */
  aspect: number;
  /** 这一刻的 x、y（有路径时是相对路径的偏移） */
  offset: { x: number; y: number };
  /** 路径在这一刻贡献的位置和朝向（没有路径时是 0）：预览里移动、旋转时要先减掉 */
  onPath: { x: number; y: number; z: number; angle: number };
  /** 铺在地上的路径（path.flat）所在的平面：x 是父级的左右，y 往远处。没有透视镜头时没有 */
  floor?: Projection;
  /** 图层原点在世界里的 z（沿父级累加，乘父级的缩放） */
  z: number;
  /**
   * 透视的缩放（第三轮）：透视相机下，深度 z 处的平面在画面上按 D / (D − z) 以画面中心缩放（D 是相机到 z = 0 平面的距离，
   * 同引擎的 createStageCamera）；正交相机时是 1。画面上的位置 = k × 平面上的位置
   */
  k: number;
  /** 画面上的变换 = 缩放 k · world（框、点选、手柄用它） */
  screen: Affine;
  origin?: Basis['origin'];
  plane?: Projection;
  movement?: Projection;
}

/** 边长 1 的立方体按 rotX / rotY 转过之后（YXZ 顺序，同 Worker 里的 Euler）在画面上的半宽、半高 */
export function projectedCubeHalf(rotXDeg: number, rotYDeg: number, dimensions: readonly number[] = [1, 1, 1]): { hw: number; hh: number } {
  const rx = (rotXDeg * Math.PI) / 180;
  const ry = (rotYDeg * Math.PI) / 180;
  let hw = 0;
  let hh = 0;
  const [x = 1, y = 1, z = 1] = dimensions;
  for (const sx of [-x / 2, x / 2])
    for (const sy of [-y / 2, y / 2])
      for (const sz of [-z / 2, z / 2]) {
        // 先绕 x 再绕 y（YXZ：R = Ry · Rx），取投影到 xy 平面的坐标
        const y1 = sy * Math.cos(rx) - sz * Math.sin(rx);
        const z1 = sy * Math.sin(rx) + sz * Math.cos(rx);
        const x2 = sx * Math.cos(ry) + z1 * Math.sin(ry);
        hw = Math.max(hw, Math.abs(x2));
        hh = Math.max(hh, Math.abs(y1));
      }
  return { hw, hh };
}

/** 引擎量出来的内容大小（ContentBounds）：文字是设计单位，结构是格 */
export type MeasuredBounds = Readonly<Record<string, {
  readonly min?: readonly number[] | undefined;
  readonly max?: readonly number[] | undefined;
  /** 挂在部位上的图层：那个部位在父级坐标里的矩阵（6.27）。没有时按父级的原点算 */
  readonly socket?: SocketMatrix | undefined;
}>>;
/** 4×4，列优先，设计单位 */
export type SocketMatrix = readonly number[];

/** 从父级的坐标走到部位的坐标 */
export function mounted(parent: Basis | undefined, socket: SocketMatrix | undefined): Basis {
  const at = parent ?? basis(undefined, { x: 0, y: 0, z: 0 }, 0, 0, 0, 1);
  if (!socket) return at;
  const go = (i: number) => {
    const axis = (k: 'x' | 'y' | 'z') => socket[i]! * at.right[k] + socket[i + 1]! * at.up[k] + socket[i + 2]! * at.back[k];
    return { x: axis('x'), y: axis('y'), z: axis('z') };
  };
  const o = go(12);
  return { origin: { x: at.origin.x + o.x, y: at.origin.y + o.y, z: at.origin.z + o.z }, right: go(0), up: go(4), back: go(8) };
}
type Extent = { hw: number; hh: number; mx?: number; my?: number };

/** 一个字大约几个字体像素宽：中日韩文字、全角标点 9，其余 6（游戏字体的常见宽度，含字间距） */
const charWidth = (c: string): number => (/[\u1100-\u11ff\u2e80-\ua4cf\uac00-\ud7af\uf900-\ufaff\ufe30-\ufe4f\uff00-\uff60\u{20000}-\u{3ffff}]/u.test(c) ? 9 : 6);

/** 图层自己坐标里的外框（不含 x、y、rotZ、scale）。mx、my 是框的中心，不写时就是图层的原点 */
export function layerExtent(layer: ResolvedLayer, rotX: number, rotY: number, measured?: MeasuredBounds, [ax, ay, az]: readonly [number, number, number] = [1, 1, 1]): Extent {
  // 有厚度的转过之后，厚的那一边也会露出来：先拉伸再转，最后除掉画的时候还要乘的宽和高
  const solid = ([w, h, d]: readonly [number, number, number]) => {
    const c = projectedCubeHalf(rotX, rotY, [w * Math.abs(ax), h * Math.abs(ay), d * Math.abs(az)]);
    return { hw: c.hw / (Math.abs(ax) || 1), hh: c.hh / (Math.abs(ay) || 1) };
  };
  const m = measured?.[layer.id];
  if (m?.min && m.max && (layer.type === 'text' || layer.type === 'template')) {
    const [x0, y0, x1, y1] = [m.min[0]!, m.min[1]!, m.max[0]!, m.max[1]!];
    return { hw: (x1 - x0) / 2, hh: (y1 - y0) / 2, mx: (x0 + x1) / 2, my: (y0 + y1) / 2 };
  }
  switch (layer.type) {
    case 'template':
      // 引擎量出实际舞台画幅前只标记图层原点。
      return { hw: 40, hh: 40 };
    case 'block': {
      const c = solid([1, 1, 1]);
      return { hw: c.hw * layer.size, hh: c.hh * layer.size };
    }
    // 结构、模型量出大小之前只标出原点（结构是底面中心）；量出以后按八个角投影（boxOutline）
    case 'null':
    case 'light':
    case 'structure':
    case 'model':
    case 'bone':
    case 'cell':
    case 'fx':
      return { hw: 40, hh: 40 };
    case 'shape':
      return shapeHalf(layer.points);
    case 'item':
      return { hw: layer.size / 2, hh: layer.size / 2 };
    case 'player':
    case 'entity': {
      const dimensions = roleSize(layer);
      const c = solid([dimensions[0], dimensions[1], dimensions[2]]);
      const size = Math.max(1, Math.min(4000, layer.size));
      return { hw: c.hw * size, hh: c.hh * size };
    }
    case 'text': {
      const lines = layer.text.split('\n');
      const hw = (Math.max(...lines.map((l) => [...l].reduce((n, c) => n + charWidth(c), 0))) * layer.size) / 2;
      return { hw, hh: (lines.length * 9 * layer.size) / 2, mx: layer.align === 'left' ? hw : layer.align === 'right' ? -hw : 0 };
    }
    case 'rect':
    case 'ellipse':
    case 'line':
    case 'image':
      return { hw: layer.width / 2, hh: layer.height / 2 };
    default:
      // 组：画一个小方框表示它的原点
      return { hw: 12, hh: 12 };
  }
}

/** 透视相机到 z = 0 平面的距离（同引擎的 createStageCamera：z = 0 平面恰好填满舞台）；正交相机时 null */
export function cameraDistance(doc: Pick<ResolvedDoc, 'camera'>, stageHeight: number): number | null {
  if (doc.camera.type !== 'perspective') return null;
  const f = Math.min(170, Math.max(1, doc.camera.fov));
  return stageHeight / 2 / Math.tan((f * Math.PI) / 360);
}

function frameSampler(doc: ResolvedDoc, outer: number, ease: EaseEval, stageHeight: number, localClocks: boolean, targetPaths?: Map<AnimPath, PathTable>, space = false, measured?: MeasuredBounds) {
  const source = doc;
  doc = linkedFrame(doc, outer, ease, localClocks);
  const D = cameraDistance(doc, stageHeight);
  const byId = new Map(doc.layers.map((l, i) => [l.id, i]));
  const clocks = new Map<string, { t: number; seen: number; ok: boolean }>();
  // 铺在地上的路径要按父级的三个方向画
  const spatial = space || doc.layers.some((l) => l.path?.flat) || (doc.camera.type === 'perspective' && doc.camera.motion);
  const planes: Basis[] = [];
  /** 各层里 z 方向一个单位有多长 */
  const depths = new Map<string, number>();
  const parents: Basis[] = [];
  const out: (LayerFrame | undefined)[] = new Array(doc.layers.length);
  const visit = (i: number, depth: number): LayerFrame => {
    const done = out[i];
    if (done) return done;
    const l = doc.layers[i]!;
    const pi = l.parent !== undefined ? byId.get(l.parent) : undefined;
    const parentFrame = pi !== undefined && depth < 64 ? visit(pi, depth + 1) : null;
    // 舞台用原始文档，父级决定子层的采样时刻；对齐命令传入的则是已平移的视图。
    const clock = parentFrame ? clocks.get(parentFrame.id) : undefined;
    const t = clock?.t ?? outer;
    // 出入点另取一个时刻，只在末帧和 t 不同
    const seen = clock?.seen ?? seenAt(source, outer);
    if (localClocks && l.type === 'group' && l.composite) {
      const cs = childTime(l, seen, ease);
      clocks.set(l.id, { t: childTime(l, t, ease), seen: cs, ok: l.length === undefined || (cs >= -1e-9 && cs < l.length - 1e-9) });
    } else if (clock) clocks.set(l.id, clock);
    const v = (p: Parameters<typeof propValue>[1]) => propValue(l, p, t, ease);
    // 路径：位置是路径上的点加上 x、y；自动朝向时 rotZ 加上切线方向（同 Worker）
    let on = null;
    if (l.path) {
      // 同一文档的路径缩略图采样共用长度表，改文档时整批释放。
      const table = targetPaths?.get(l.path) ?? pathTable(l.path);
      targetPaths?.set(l.path, table);
      on = pathShift(l.path, pathAt(l.path, table, v('progress')));
    }
    const yaw = v('rotY') + (on?.rotY ?? 0) + facingYaw(source.layers[i]!, t, ease, source);
    const depthAt = v('z') + (on?.z ?? 0);
    const s = v('scale');
    const axes = stretchOf(v);
    const socket = parentFrame && l.attach !== undefined ? measured?.[l.id]?.socket : undefined;
    let from = parentFrame ? parentFrame.world : IDENTITY;
    if (socket) from = multiply(from, { a: socket[0]!, b: socket[1]!, c: socket[4]!, d: socket[5]!, e: socket[12]!, f: socket[13]! });
    const world = multiply(from, trs(v('x') + (on?.x ?? 0), v('y') + (on?.y ?? 0), v('rotZ') + (on?.rotZ ?? 0), s * axes[0], s * axes[1]));
    if (spatial) {
      const rad = Math.PI / 180;
      const on3 = parentFrame ? planes[parentFrame.index] : undefined;
      const base = socket ? mounted(on3, socket) : on3;
      const pos = { x: v('x') + (on?.x ?? 0), y: v('y') + (on?.y ?? 0), z: depthAt };
      parents[i] = basis(base, { x: 0, y: 0, z: pos.z }, 0, 0, 0, 1);
      // 方块自身的旋转已计入估算外框，子层仍继承完整姿态。
      planes[i] = basis(base, pos, v('rotX') * rad, yaw * rad, (v('rotZ') + (on?.rotZ ?? 0)) * rad, [s * axes[0], s * axes[1], s * axes[2]]);
    }
    const { hw, hh, mx = 0, my = 0 } = layerExtent(l, v('rotX'), yaw, measured, axes);
    const unitZ = parentFrame ? depths.get(parentFrame.id)! : 1;
    depths.set(l.id, unitZ * Math.abs(s * axes[2]));
    const z = (parentFrame ? parentFrame.z : 0) + unitZ * (depthAt + (socket?.[14] ?? 0));
    // 透视：越近越大；到了相机后面（z ≥ D）就不画了，这里钳住免得除以零
    const k = D === null ? 1 : D / Math.max(D * 0.02, D - z);
    const inside = seen >= (l.from ?? 0) - (clock ? 1e-9 : 0) && seen < (l.to ?? Infinity) - (clock ? 1e-9 : 0) && l.hidden !== true && clock?.ok !== false;
    const parent = parentFrame && doc.layers[parentFrame.index];
    const parentOpacity = parent?.type === 'group' && parent.composite ? 1 : parentFrame?.opacity ?? 1;
    const frame: LayerFrame = {
      id: l.id,
      parent: from,
      world,
      halfW: hw,
      halfH: hh,
      midX: mx,
      midY: my,
      // 骨骼没有自己的位置可点、可拖
      visible: !isPartLayer(l.type) && inside && (parentFrame ? parentFrame.visible : true),
      opacity: Math.min(1, Math.max(0, v('opacity'))) * parentOpacity,
      solo: (l.solo === true && !isPartLayer(l.type)) || parentFrame?.solo === true,
      locked: l.locked === true,
      index: i,
      aspect: axes[1] / (axes[0] || 1),
      offset: { x: v('x'), y: v('y') },
      onPath: on ? { x: on.x, y: on.y, z: on.z, angle: on.rotZ } : { x: 0, y: 0, z: 0, angle: 0 },
      z,
      k,
      screen: multiply({ a: k, b: 0, c: 0, d: k, e: 0, f: 0 }, world),
    };
    out[i] = frame;
    return frame;
  };
  return { doc, byId, planes, parents, visit, out, clocks };
}

/** 只解算跟踪目标及其父级，不投影无关图层。路径表由同一文档的所有采样时刻共用。 */
export function targetOrigin(doc: ResolvedDoc, time: number, ease: EaseEval, paths: Map<AnimPath, PathTable>) {
  const target = doc.camera.type === 'perspective' && doc.camera.motion?.target;
  if (!target) return undefined;
  const { byId, planes, visit } = frameSampler(doc, time, ease, 1080, true, paths);
  const index = byId.get(target);
  if (index === undefined) return undefined;
  visit(index, 0);
  return planes[index]!.origin;
}

/** 每个图层在三维里的位置和方向，以及父级的（按 doc.layers 的顺序）；所有图层都取同一个时刻，和相机无关 */
export function layerPlanes(doc: ResolvedDoc, t: number, ease: EaseEval, measured?: MeasuredBounds): { planes: readonly Basis[]; parents: readonly Basis[] } {
  const { planes, parents, visit } = frameSampler(doc, t, ease, 1080, false, undefined, true, measured);
  for (let i = 0; i < doc.layers.length; i++) visit(i, 0);
  return { planes, parents };
}

/** 某一刻每个图层的平面框（按 doc.layers 的顺序）。stageHeight 是舞台的设计高度（透视相机时用来算相机距离） */
export function layerFrames(source: ResolvedDoc, outer: number, ease: EaseEval, stageHeight = 1080, localClocks = false, measured?: MeasuredBounds): LayerFrame[] {
  const box = (l: ResolvedLayer) => solidBox(source, l, measured);
  const boxed = source.layers.some((l) => box(l) !== null);
  const owned = source.layers.some((l) => l.type === 'group' && l.camera);
  const { doc, byId, planes, parents, visit, out, clocks } = frameSampler(source, outer, ease, stageHeight, localClocks, undefined, boxed || owned, measured);
  for (let i = 0; i < doc.layers.length; i++) visit(i, 0);
  const frames = out as LayerFrame[];
  const camera = doc.camera;
  let project: Project = projector(null, cameraDistance(doc, stageHeight));
  const pinned = pinnedLayers(doc);
  let still: CameraView | null = null;
  let main: CameraView | null = null;
  const viewOf = (lens: Perspective, t: number) => {
    const target = planes[byId.get(lens.motion?.target ?? '') ?? -1]?.origin;
    const motion = lens.motion ?? { curve: 'linear', shake: 0, keys: [{ t: 0, x: 0, y: 0, z: 0, pitch: 0, yaw: 0, roll: 0, orbit: 0, fov: lens.fov }] };
    return cameraViewAt({ ...lens, motion }, t, stageHeight, target?.x ?? 0, target?.y ?? 0, target?.z ?? 0, {});
  };
  // 有自己镜头的三维场景：场景和里面的图层都按它投影
  const own = new Map<string, CameraView>();
  if (owned) for (const l of doc.layers) if (l.type === 'group' && l.scene3d && l.camera) {
    const camera = shotCamera(l, cameraIdAt(l, outer, doc.duration)) ?? l.camera;
    own.set(l.id, viewOf(camera, clocks.get(l.parent ?? '')?.t ?? outer));
  }
  const lensOf = (id: string): CameraView | null => {
    if (own.size) for (let p: string | undefined = id, i = 0; p && i <= doc.layers.length; p = doc.layers[byId.get(p) ?? -1]?.parent, i++) if (own.has(p)) return own.get(p)!;
    return main && still && pinned.has(id) ? still : main;
  };
  if (camera.type === 'perspective' && camera.motion) {
    const view = (main = viewOf(camera, outer));
    project = projector(view, null);
    // 固定在画面上的按不动的镜头投影（位置、视角都是镜头轨起作用之前的）
    const D = cameraDistance(doc, stageHeight)!;
    still = { ...view, x: 0, y: 0, z: D, pitch: 0, yaw: 0, roll: 0, focal: D };
  }
  if (main || own.size) {
    for (const f of frames) {
      const lens = lensOf(f.id);
      if (!lens) continue;
      const plane = planes[f.index]!;
      const layer = doc.layers[f.index]!;
      // 方块有厚度，用计入自身旋转后的包围框作近似。
      const bounds = layer.type === 'block' || layer.type === 'entity' || layer.type === 'player' ? basis(parents[f.index], { x: f.offset.x + f.onPath.x, y: f.offset.y + f.onPath.y, z: 0 }, 0, 0,
        Math.atan2(f.world.b, f.world.a) - Math.atan2(f.parent.b, f.parent.a), [Math.hypot(f.world.a, f.world.b) / (Math.hypot(f.parent.a, f.parent.b) || 1), Math.hypot(f.world.c, f.world.d) / (Math.hypot(f.parent.c, f.parent.d) || 1), 1]) : plane;
      f.plane = cameraPlane(lens, bounds);
      f.movement = cameraPlane(lens, parents[f.index]!);
      f.origin = plane.origin;
      f.z = plane.origin.z;
      f.visible &&= f.plane.visible;
      f.k = lens.focal / Math.max(lens.near, f.plane.depth);
      const origin = f.plane.project(0, 0), x = f.plane.project(1, 0), y = f.plane.project(0, 1);
      f.screen = { a: x.x - origin.x, b: x.y - origin.y, c: y.x - origin.x, d: y.y - origin.y, e: origin.x, f: origin.y };
    }
  }
  for (const f of frames) {
    const lens = doc.layers[f.index]!.path?.flat ? lensOf(f.id) ?? (camera.type === 'perspective' ? viewOf(camera, outer) : null) : null;
    if (!lens) continue;
    const { origin, right, up, back } = parents[f.index]!;
    const on = (k: 'x' | 'y' | 'z') => origin[k] + up[k] * f.offset.y - back[k] * f.onPath.z;
    f.floor = cameraPlane(lens, { origin: { x: on('x'), y: on('y'), z: on('z') }, right, up: { x: -back.x, y: -back.y, z: -back.z }, back: up });
  }
  if (boxed) {
    for (const f of frames) {
      const b = box(doc.layers[f.index]!);
      const lens = b && lensOf(f.id);
      if (b) f.outline = boxOutline(planes[f.index]!, b.min, b.max, lens ? projector(lens, null) : project) ?? undefined;
    }
  }
  return frames;
}

/** 要按八个角投影的立体内容在图层自己坐标里的盒子：量过大小的结构和模型、三维场景里的单个方块；别的为 null */
function solidBox(doc: ResolvedDoc, l: ResolvedLayer, measured?: MeasuredBounds): { min: number[]; max: number[] } | null {
  if (l.type === 'structure' || l.type === 'model') {
    const m = measured?.[l.id];
    return m?.min && m.max ? { min: m.min.map((n) => n * l.size), max: m.max.map((n) => n * l.size) } : null;
  }
  if (l.type !== 'block' || l.repeat) return null;
  for (let p = doc.layers.find((x) => x.id === l.parent); p; p = doc.layers.find((x) => x.id === p!.parent)) {
    if (p.type !== 'group' || !p.composite) continue;
    const h = l.size / 2;
    return p.scene3d === true ? { min: [-h, -h, -h], max: [h, h, h] } : null;
  }
  return null;
}

type Point3 = { x: number; y: number; z: number };
type Project = (p: Point3) => { x: number; y: number } | null;

/** 世界里的一点在画面上的位置；在相机后面时为 null。view 是会动的相机，distance 是固定的透视相机（正交时为 null） */
function projector(view: CameraView | null, distance: number | null): Project {
  if (view) {
    return (p) => {
      const at = cameraPlane(view, { origin: p, right: ZERO, up: ZERO, back: ZERO });
      return at.depth >= view.near ? at.project(0, 0) : null;
    };
  }
  return (p) => {
    if (distance === null) return { x: p.x, y: p.y };
    const d = distance - p.z;
    return d > distance * 0.02 ? { x: (p.x * distance) / d, y: (p.y * distance) / d } : null;
  };
}
const ZERO: Point3 = { x: 0, y: 0, z: 0 };

/** 盒子的八个角投影后的外框；有角在相机后面时框没有意义，为 null（退回只标原点） */
function boxOutline(at: Basis, min: readonly number[], max: readonly number[], project: Project): LayerFrame['outline'] | null {
  const box = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  for (const x of [min[0]!, max[0]!])
    for (const y of [min[1]!, max[1]!])
      for (const z of [min[2]!, max[2]!]) {
        const axis = (k: keyof Point3) => at.origin[k] + x * at.right[k] + y * at.up[k] + z * at.back[k];
        const p = project({ x: axis('x'), y: axis('y'), z: axis('z') });
        if (!p) return null;
        box.x0 = Math.min(box.x0, p.x);
        box.y0 = Math.min(box.y0, p.y);
        box.x1 = Math.max(box.x1, p.x);
        box.y1 = Math.max(box.y1, p.y);
      }
  return box;
}

export function projectLocal(f: LayerFrame, x: number, y: number) {
  return f.plane ? f.plane.project(x, y) : apply(f.screen, x, y);
}

export function localPoint(f: LayerFrame, x: number, y: number) {
  return f.plane ? f.plane.local(x, y) : apply(invert(f.screen), x, y);
}

export function parentPoint(f: LayerFrame, x: number, y: number) {
  return f.movement ? f.movement.local(x, y) : apply(invert(f.parent), x / f.k, y / f.k);
}

export function projectParent(f: LayerFrame, x: number, y: number) {
  if (f.movement) return f.movement.project(x, y);
  const p = apply(f.parent, x, y);
  return { x: p.x * f.k, y: p.y * f.k };
}

/** 一个框在舞台上的四个角（设计单位）：左上、右上、右下、左下 */
export function corners(f: LayerFrame): { x: number; y: number }[] {
  const o = f.outline;
  if (o) return [{ x: o.x0, y: o.y1 }, { x: o.x1, y: o.y1 }, { x: o.x1, y: o.y0 }, { x: o.x0, y: o.y0 }];
  const { midX: x, midY: y, halfW: w, halfH: h } = f;
  return [projectLocal(f, x - w, y + h), projectLocal(f, x + w, y + h), projectLocal(f, x + w, y - h), projectLocal(f, x - w, y - h)];
}

/** 点选只区分全透明、部分透明和不透明。图片、文字、模型仍以外框估算，不回读 GPU。 */
function coverage(f: LayerFrame, layer: ResolvedLayer, x: number, y: number): number {
  if (!f.visible || !f.opacity) return 0;
  if (f.outline) return x >= f.outline.x0 && x <= f.outline.x1 && y >= f.outline.y0 && y <= f.outline.y1 ? f.opacity : 0;
  if (Math.abs(f.screen.a * f.screen.d - f.screen.b * f.screen.c) < 1e-18) return 0;
  const at = localPoint(f, x, y);
  if (!at) return 0;
  const local = { x: at.x - f.midX, y: at.y - f.midY };
  const dx = Math.abs(local.x) - f.halfW;
  const dy = Math.abs(local.y) - f.halfH;
  if (dx > 0 || dy > 0) return 0;
  if (layer.type === 'ellipse' && Math.hypot(local.x / f.halfW, local.y / f.halfH) > 1) return 0;
  // 闭合的自由形状按轮廓点选（折线近似）；开放的只有描边，按外框估
  if (layer.type === 'shape' && layer.closed && !insideShape(layer, local.x, local.y)) return 0;
  const radius = layer.type === 'rect' ? layer.radius : layer.type === 'line' && layer.cap === 'round' ? f.halfH : 0;
  if (radius) {
    const r = Math.min(radius, f.halfW, f.halfH);
    if (Math.hypot(Math.max(0, dx + r), Math.max(0, dy + r)) > r) return 0;
  }
  if (!('mask' in layer && layer.mask)) return f.opacity;
  const mask = layer.mask;
  const mx = Math.abs((local.x / f.halfW * 100 - mask.x * 2) / mask.width);
  const my = Math.abs((local.y / f.halfH * 100 - mask.y * 2) / mask.height);
  const edge = mask.shape === 'ellipse' ? Math.hypot(mx, my) : Math.max(mx, my);
  const inside = edge >= 1 ? 0 : edge <= 1 - mask.feather / 100 ? 1 : 0.5;
  return f.opacity * (mask.invert ? 1 - inside : inside);
}

/** 离屏组按组的位置压平。遮罩源只用于计算透明度，除非用户已在面板中选中它来编辑。 */
export function hitTest(frames: readonly LayerFrame[], doc: ResolvedDoc, x: number, y: number, primary?: string | null, inside?: string | null): string | null {
  const byId = new Map(frames.map((f) => [f.id, f]));
  const sources = new Set(doc.layers.flatMap((l) => l.matte ? [l.matte.source] : []));
  const anySolo = frames.some((f) => f.solo);
  // 文档校验已排除遮罩环，锁定源仍参与遮罩。
  const alpha = (f: LayerFrame): number => {
    const layer = doc.layers[f.index]!;
    const a = coverage(f, layer, x, y);
    if (!a || !layer.matte) return a;
    const src = byId.get(layer.matte.source);
    const m = src ? alpha(src) : 0;
    return a * (layer.matte.mode === 'alpha' ? m : 1 - m);
  };
  const active = primary && (sources.has(primary) || doc.layers.some((l) => l.id === primary && (l.type === 'null' || l.type === 'light' || l.type === 'fx'))) && byId.get(primary);
  if (active && !active.locked && alpha(active)) return active.id;
  const scenes = new Map<string | undefined, LayerFrame[]>();
  for (const f of frames) {
    if (!f.visible || !f.opacity || sources.has(f.id)) continue;
    const layer = doc.layers[f.index]!;
    // 调整层不画东西，点不到；它下面的图层照常可选
    if (layer.type === 'adjust' || isPartLayer(layer.type)) continue;
    // 环境光、平行光没有位置，不挡住别的东西
    if (layer.type === 'light' && !placedLight(layer.kind)) continue;
    if (layer.type === 'group' ? !layer.composite : f.locked || (anySolo && !f.solo)) continue;
    let parent = layer.parent;
    while (parent) {
      const frame = byId.get(parent);
      const p = frame && doc.layers[frame.index];
      if (!p || (p.type === 'group' && p.composite)) break;
      parent = p.parent;
    }
    const scene = scenes.get(parent) ?? [];
    scene.push(f);
    scenes.set(parent, scene);
  }
  const pick = (scene?: string): string | null => {
    // 三维场景里近的挡住远的，和图层顺序无关
    const box = scene === undefined ? undefined : byId.get(scene);
    const owner = box && doc.layers[box.index];
    const deep = owner?.type === 'group' && owner.scene3d === true;
    for (const f of (scenes.get(scene) ?? []).sort((a, b) => (deep ? b.k - a.k || b.z - a.z : 0) || b.index - a.index)) {
      if (doc.layers[f.index]!.type === 'group') {
        const child = pick(f.id);
        if (child) return child;
      } else if (alpha(f)) return f.id;
    }
    return null;
  };
  return pick(inside ?? undefined);
}

/**
 * 吸附：拖动时图层中心（舞台坐标）靠近舞台中线、别的图层的中心时吸过去。tolerance 是设计单位。
 * 返回吸附后的点和画参考线用的位置（竖线的 x、横线的 y）。
 */
export function snapPoint(p: { x: number; y: number }, targets: readonly { x: number; y: number }[], tolerance: number): { x: number; y: number; guideX: number | null; guideY: number | null } {
  let x = p.x;
  let y = p.y;
  let guideX: number | null = null;
  let guideY: number | null = null;
  let bx = tolerance;
  let by = tolerance;
  for (const t of [{ x: 0, y: 0 }, ...targets]) {
    const dx = Math.abs(t.x - p.x);
    const dy = Math.abs(t.y - p.y);
    if (dx <= bx) {
      bx = dx;
      x = t.x;
      guideX = t.x;
    }
    if (dy <= by) {
      by = dy;
      y = t.y;
      guideY = t.y;
    }
  }
  return { x, y, guideX, guideY };
}

/** 舞台的设计尺寸（短边恒为 1080，同引擎的 computeStage；这里不引用引擎，免得把 three 带进界面的主包） */
export function stageSize(output: { width: number; height: number }): { width: number; height: number } {
  const k = 1080 / Math.min(output.width, output.height);
  return { width: output.width * k, height: output.height * k };
}

// ---- 换角度看场景（view-from.ts）用的外框 ----

/** 复制器的每一份离图层最多偏多少：每个方向的最小、最大（同运行时的 copiesOf，抖动按最大算，不算每份自己转的角度） */
function copyRange(r: NonNullable<ResolvedLayer['repeat']>): { min: Point3; max: Point3 } {
  const span = (step: number, n: number, centred: boolean) => {
    const w = step * (n - 1);
    return centred ? [-Math.abs(w) / 2, Math.abs(w) / 2] : [Math.min(0, w), Math.max(0, w)];
  };
  const ring = [-r.radius, r.radius];
  const grid = r.mode === 'grid';
  const [x, y, z] = r.mode === 'radial' ? [ring, ring, [0, 0]] : [span(r.spacing.x, grid ? r.cols : r.count, grid), span(r.spacing.y, grid ? r.rows : r.count, grid), span(r.spacing.z, grid ? r.layers : r.count, grid)];
  const j = r.jitter ?? { x: 0, y: 0, z: 0 };
  return { min: { x: x![0]! - j.x, y: y![0]! - j.y, z: z![0]! - j.z }, max: { x: x![1]! + j.x, y: y![1]! + j.y, z: z![1]! + j.z } };
}

/** t 时刻看得见的这些图层，外框的角在它们所在合成里的位置。组、空对象、灯和没量出大小的结构不算 */
export function layerCorners(source: ResolvedDoc, t: number, ease: EaseEval, ids: ReadonlySet<string>, measured?: MeasuredBounds): Point3[] {
  return [...layerBoxes(source, t, ease, ids, measured).values()].flat();
}

/** 同上，按图层分开 */
export function layerBoxes(source: ResolvedDoc, t: number, ease: EaseEval, ids: ReadonlySet<string>, measured?: MeasuredBounds): Map<string, Point3[]> {
  const { doc, planes, parents, visit } = frameSampler(source, t, ease, 1080, true, undefined, true, measured);
  return new Map(doc.layers.flatMap((l, i): [string, Point3[]][] => {
    if (!ids.has(l.id) || l.type === 'group' || l.type === 'null' || l.type === 'light' || isPartLayer(l.type)) return [];
    const frame = visit(i, 0);
    if (!frame.visible || frame.opacity <= 0) return [];
    let box: { min: readonly number[]; max: readonly number[] } | null;
    if (l.type === 'structure' || l.type === 'model') box = solidBox(source, l, measured);
    else {
      const { hw, hh, mx = 0, my = 0 } = layerExtent(l, 0, 0, measured);
      // 方块、玩家、生物有厚度：转 90° 之后的宽就是它
      const hd = l.type === 'block' || l.type === 'player' || l.type === 'entity' ? layerExtent(l, 0, 90, measured).hw : 0;
      box = { min: [mx - hw, my - hh, -hd], max: [mx + hw, my + hh, hd] };
    }
    if (!box) return [];
    const { min, max } = box;
    const at = planes[i]!;
    const up = parents[i]!;
    const moves = l.repeat ? copyRange(l.repeat) : { min: ZERO, max: ZERO };
    const out: Point3[] = [];
    const axis = (k: keyof Point3, x: number, y: number, z: number, m: Point3) => at.origin[k] + x * at.right[k] + y * at.up[k] + z * at.back[k] + m.x * up.right[k] + m.y * up.up[k] + m.z * up.back[k];
    for (let c = 0; c < (l.repeat ? 64 : 8); c++) {
      const pick = (bit: number, k: number) => (c & bit ? max[k]! : min[k]!);
      const move = { x: (c & 8 ? moves.max : moves.min).x, y: (c & 16 ? moves.max : moves.min).y, z: (c & 32 ? moves.max : moves.min).z };
      const [x, y, z] = [pick(1, 0), pick(2, 1), pick(4, 2)];
      out.push({ x: axis('x', x, y, z, move), y: axis('y', x, y, z, move), z: axis('z', x, y, z, move) });
    }
    return [[l.id, out]];
  }));
}
