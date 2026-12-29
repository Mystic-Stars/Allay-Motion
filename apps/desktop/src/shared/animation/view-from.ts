// 换一个角度看三维场景（docs/code-editing-and-mcp-plan.md 10）：给本地连接取画面用，检查谁在前谁在后、有没有插进去。
// 只造一份临时文档：目标场景换成一个对准内容、不动的镜头，场景外的东西不画。不改传进来的文档。
import type { EaseEval } from './edit';
import type { VIEW_SIDES } from '../local-animation';
import type { ResolvedDoc } from './resolve';
import { isScene, sceneOf } from './scene3d';
import type { AnimationDoc, CameraPose, Layer } from './schema';
import { layerCorners, stageSize, type MeasuredBounds } from './stage-geometry';

export type ViewSide = (typeof VIEW_SIDES)[number];
export interface SceneView {
  /** 从哪一面看；yaw 往右为正（90 是从右边看），pitch 往上为正（90 是俯视） */
  from: ViewSide | { yaw: number; pitch: number };
  /** 对准哪个场景，或场景里的哪个图层；不写时是唯一的那个场景 */
  target?: string | undefined;
  /** 1 时内容正好装进画面，2 时放大一倍 */
  zoom?: number | undefined;
}

const ANGLES: Record<ViewSide, { yaw: number; pitch: number }> = {
  front: { yaw: 0, pitch: 0 },
  back: { yaw: 180, pitch: 0 },
  left: { yaw: -90, pitch: 0 },
  right: { yaw: 90, pitch: 0 },
  top: { yaw: 0, pitch: 90 },
  bottom: { yaw: 0, pitch: -90 },
};
/** 视角窄一点，前后的大小差别不会太大 */
const FOV = 30;
/** 四周留的空 */
const MARGIN = 1.1;
const LIMIT = 100_000;
const RAD = Math.PI / 180;

/** 看的是哪个场景；没有场景、目标不在场景里、有好几个场景却没说是哪个时为 null */
export function viewScene(doc: Pick<AnimationDoc, 'layers'>, target?: string): string | null {
  if (target === undefined) {
    const scenes = doc.layers.filter(isScene);
    return scenes.length === 1 ? scenes[0]!.id : null;
  }
  const layer = doc.layers.find((l) => l.id === target);
  if (!layer) return null;
  return isScene(layer) ? layer.id : sceneOf(doc, layer.id);
}

/** 装下这些点的镜头。没有点时看着原点，画面高度同舞台 */
export function framePoints(points: readonly { x: number; y: number; z: number }[], yaw: number, pitch: number, stage: { width: number; height: number }, zoom = 1): CameraPose {
  const min = { x: Infinity, y: Infinity, z: Infinity };
  const max = { x: -Infinity, y: -Infinity, z: -Infinity };
  for (const p of points)
    for (const k of ['x', 'y', 'z'] as const) {
      min[k] = Math.min(min[k], p[k]);
      max[k] = Math.max(max[k], p[k]);
    }
  const c = points.length ? { x: (min.x + max.x) / 2, y: (min.y + max.y) / 2, z: (min.z + max.z) / 2 } : { x: 0, y: 0, z: 0 };
  const [sy, cy, sp, cp] = [Math.sin(yaw * RAD), Math.cos(yaw * RAD), Math.sin(pitch * RAD), Math.cos(pitch * RAD)];
  // 镜头的右、上、后（同 camera-plane 的 YXZ；俯仰键往下看是负的）
  const right = { x: cy, y: 0, z: -sy };
  const up = { x: -sy * sp, y: cp, z: -cy * sp };
  const back = { x: sy * cp, y: sp, z: cy * cp };
  const tanV = Math.tan((FOV * RAD) / 2);
  const tanH = (tanV * stage.width) / stage.height;
  const dot = (a: typeof c, b: typeof c) => a.x * b.x + a.y * b.y + a.z * b.z;
  // 每个点都要落在视锥里：离得够远，横竖都不出画
  let distance = points.length ? 1 : stage.height / 2 / tanV;
  for (const p of points) {
    const d = { x: p.x - c.x, y: p.y - c.y, z: p.z - c.z };
    distance = Math.max(distance, dot(d, back) + (MARGIN / zoom) * Math.max(Math.abs(dot(d, right)) / tanH, Math.abs(dot(d, up)) / tanV));
  }
  const at = (k: 'x' | 'y' | 'z', from = 0) => Math.min(LIMIT, Math.max(-LIMIT, c[k] + back[k] * distance - from));
  // 镜头键的 z 从初始镜头的距离算起
  return { x: at('x'), y: at('y'), z: at('z', stage.height / 2 / tanV), pitch: -pitch, yaw, roll: 0, orbit: 0, fov: FOV };
}

/** 换了角度时一组点在画面上的外框（舞台坐标，y 向上）；有点落到镜头后面时为 null */
export function projectBox(points: readonly { x: number; y: number; z: number }[], pose: CameraPose, stageHeight: number): { x0: number; y0: number; x1: number; y1: number } | null {
  const focal = stageHeight / 2 / Math.tan((FOV * RAD) / 2);
  const [sy, cy, sp, cp] = [Math.sin(pose.yaw * RAD), Math.cos(pose.yaw * RAD), Math.sin(-pose.pitch * RAD), Math.cos(-pose.pitch * RAD)];
  const box = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  for (const p of points) {
    const d = { x: p.x - pose.x, y: p.y - pose.y, z: p.z - pose.z - focal };
    const depth = -(d.x * sy * cp + d.y * sp + d.z * cy * cp);
    if (depth <= 1e-6) return null;
    const x = ((d.x * cy - d.z * sy) * focal) / depth;
    const y = ((-d.x * sy * sp + d.y * cp - d.z * cy * sp) * focal) / depth;
    box.x0 = Math.min(box.x0, x);
    box.x1 = Math.max(box.x1, x);
    box.y0 = Math.min(box.y0, y);
    box.y1 = Math.max(box.y1, y);
  }
  return points.length > 0 ? box : null;
}

/** 图层是不是 id 自己或在它里面 */
function ancestry(doc: AnimationDoc): (l: Layer, id: string) => boolean {
  const byId = new Map(doc.layers.map((l) => [l.id, l]));
  return (l, id) => {
    for (let p: Layer | undefined = l; p; p = p.parent === undefined ? undefined : byId.get(p.parent)) if (p.id === id) return true;
    return false;
  };
}

/** 看这个场景的镜头：times 里几个时刻的内容都装得下 */
export function viewPose(doc: AnimationDoc, resolved: ResolvedDoc, scene: string, view: SceneView, times: readonly number[], output: { width: number; height: number }, ease: EaseEval, measured?: MeasuredBounds): CameraPose {
  const under = ancestry(doc);
  const focus = view.target ?? scene;
  const wanted = new Set(doc.layers.filter((l) => l.id !== scene && under(l, focus)).map((l) => l.id));
  const points = times.flatMap((t) => layerCorners(resolved, t, ease, wanted, measured));
  const { yaw, pitch } = typeof view.from === 'string' ? ANGLES[view.from] : view.from;
  return framePoints(points, yaw, pitch, stageSize(output), view.zoom);
}

/** 临时文档：times 里几个时刻的内容都装得下，几张画面的镜头相同，好比较 */
export function viewedFrom(doc: AnimationDoc, resolved: ResolvedDoc, scene: string, view: SceneView, times: readonly number[], output: { width: number; height: number }, ease: EaseEval, measured?: MeasuredBounds): AnimationDoc {
  return applyView(doc, scene, viewPose(doc, resolved, scene, view, times, output, ease, measured));
}

/** 临时文档：场景换成这个镜头。图层的次序和 id 不变 */
export function applyView(doc: AnimationDoc, scene: string, pose: CameraPose): AnimationDoc {
  const under = ancestry(doc);
  const root = doc.layers.find((l) => l.id === scene)!;
  const layers = doc.layers.map((l): Layer => {
    if (l.id === scene && l.type === 'group') {
      // 雾、景深、浮尘按原来的镜头调的，换了远近会把东西盖住
      const look = l.look && { ...l.look };
      delete look?.fog;
      delete look?.focus;
      delete look?.motes;
      const { matte: _matte, look: _look, shots: _shots, ...rest } = l;
      return { ...rest, ...(look ? { look } : {}), camera: { type: 'perspective', fov: FOV, motion: { curve: 'linear', shake: 0, keys: [{ ...pose, t: 0 }] } } };
    }
    if (under(l, scene)) return l;
    // 场景外画得出来的都不画；装着场景的组留着，免得场景跟着没了
    if (under(root, l.id)) {
      const { matte: _matte, ...rest } = l;
      return rest as Layer;
    }
    // 独显也去掉，免得只剩它们
    const { solo: _solo, ...rest } = l;
    return { ...rest, ...(l.type === 'group' || l.type === 'null' ? {} : { hidden: true }) } as Layer;
  });
  return { ...doc, layers };
}
