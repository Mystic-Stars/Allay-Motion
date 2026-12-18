// 结构登场（docs/structures.md 13.2 S4、13.7）的纯计算部分：搭建顺序、剖开、镜头。全是 t 和参数的纯函数，单元测试直接测。

// 剖开视角和方块格子的类型挪到了 _lib（C101 也用），这里照旧导出
import type { Cell } from '../../_lib/src/structure-cutaway';
export { cutawayVisible, nearSides, type Cell, type CutawayOptions } from '../../_lib/src/structure-cutaway';

export type BuildOrder = 'layers' | 'distance' | 'order' | 'random' | 'build';

/**
 * 按搭建顺序时的分组（docs/structures.md 13.4）：同一步放下的方块是一组，同时出现；不知道步号的方块各自一组、按方块序号排在最前。
 * 一个步号都没有（导入的、原版的结构）时退到按方块序号，每个方块一组。返回每个方块的组号和组数
 */
export function buildGroups(cells: readonly Cell[]): { group: Int32Array; count: number } {
  const n = cells.length;
  const group = new Int32Array(n);
  const steps = [...new Set(cells.map((c) => c.step ?? 0).filter((s) => s > 0))].sort((a, b) => a - b);
  let unknown = 0;
  for (let i = 0; i < n; i++) if (!((cells[i]!.step ?? 0) > 0)) group[i] = unknown++;
  const rankOf = new Map(steps.map((s, k) => [s, unknown + k]));
  for (let i = 0; i < n; i++) {
    const s = cells[i]!.step ?? 0;
    if (s > 0) group[i] = rankOf.get(s)!;
  }
  return { group, count: unknown + steps.length };
}

/**
 * 按搭建顺序回放时进入阶段的时长：每一步隔 stepTime 秒开始（单个方块的动画占进入阶段的 span），至少 minDuration；
 * 步数很多时最长 maxDuration（几百步的大建筑不至于搭一分钟，每一步的时间按比例缩短）
 */
export function buildDuration(groups: number, stepTime: number, span: number, minDuration = 0.3, maxDuration = 12): number {
  return Math.min(Math.max(minDuration, maxDuration), Math.max(minDuration, ((Math.max(1, groups) - 1) * Math.max(0, stepTime)) / (1 - span)));
}

/**
 * 每个方块开始出现的先后（0 = 最先，1 = 最后）。
 * - layers：从下往上一层层，同一层里按到中心的距离（近的先）
 * - distance：按到结构底面中心的距离，由里向外
 * - order：按方块序号（结构文件里 y、z、x 的顺序）
 * - random：按种子打乱（random 由调用方给，同一种子同一结果）
 * - build：按在结构编辑器里搭的顺序（buildGroups），同一步的方块名次相同、同时出现
 */
export function buildRanks(cells: readonly Cell[], size: readonly [number, number, number], order: BuildOrder, random: () => number): Float64Array {
  const n = cells.length;
  const out = new Float64Array(n);
  if (n === 0) return out;
  if (order === 'build') {
    const { group, count } = buildGroups(cells);
    for (let i = 0; i < n; i++) out[i] = count > 1 ? group[i]! / (count - 1) : 0;
    return out;
  }
  const cx = size[0] / 2;
  const cz = size[2] / 2;
  const key = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const c = cells[i]!;
    const dx = c.x + 0.5 - cx;
    const dz = c.z + 0.5 - cz;
    const flat = Math.sqrt(dx * dx + dz * dz);
    if (order === 'layers') key[i] = c.y * 1e4 + flat;
    else if (order === 'distance') key[i] = Math.sqrt(flat * flat + (c.y + 0.5) * (c.y + 0.5));
    else if (order === 'order') key[i] = i;
    else key[i] = random();
  }
  // 按 key 排名（相同时按序号），再归一到 0–1：先后只取决于名次，不取决于 key 的分布
  const idx = Array.from({ length: n }, (_, i) => i).sort((a, b) => key[a]! - key[b]! || a - b);
  idx.forEach((i, rank) => (out[i] = n > 1 ? rank / (n - 1) : 0));
  return out;
}

export interface OrbitOptions {
  /** 起始方位角（度），0 在南 */
  start: number;
  /** 整段时间里转过的角度（度） */
  sweep: number;
  /** 仰角（度） */
  elevation: number;
}

/** t 时刻镜头的方位角和仰角（弧度）：方位角在整段时长里匀速转 sweep 度 */
export function orbitAt(t: number, duration: number, o: OrbitOptions): { azimuth: number; elevation: number } {
  const k = duration > 0 ? Math.min(1, Math.max(0, t / duration)) : 0;
  return { azimuth: ((o.start + o.sweep * k) * Math.PI) / 180, elevation: (Math.min(89, Math.max(-89, o.elevation)) * Math.PI) / 180 };
}

/** 结构包围球半径对应的镜头距离：竖直视角 fov（度）里刚好放下半径 r，再乘 zoom 的倒数 */
export function fitDistance(radius: number, fovDeg: number, aspect: number, zoom: number): number {
  const half = (fovDeg * Math.PI) / 360;
  // 竖着放下和横着放下取较远的那个
  const v = radius / Math.sin(half);
  const h = radius / Math.sin(Math.atan(Math.tan(half) * aspect));
  return Math.max(v, h) / Math.max(0.1, zoom);
}

/** 单个方块的入场：局部进度 p（0–1）→ 平移的高度（格）和缩放 */
export function blockEntrance(style: 'drop' | 'grow', p: number, ease: (x: number) => number, dropHeight: number): { dy: number; scale: number } {
  if (p <= 0) return { dy: 0, scale: 0 };
  if (p >= 1) return { dy: 0, scale: 1 };
  const e = ease(p);
  return style === 'drop' ? { dy: (1 - e) * dropHeight, scale: 1 } : { dy: 0, scale: Math.max(0, e) };
}

// ---- 镜头预设（docs/structures.md 13.4，S6） ----

export type CameraMove = 'orbit' | 'pushIn' | 'dive' | 'flyThrough';

/** 第一人称穿行的竖直视角（度）：游戏默认的 70°（其余镜头 30°，像长焦） */
export const FLY_FOV = 70;

export interface CameraContext {
  /** 结构尺寸（格），结构中心在原点 */
  size: readonly [number, number, number];
  /** 环绕时刚好放下结构的距离 */
  distance: number;
  orbit: OrbitOptions;
}

type V3 = [number, number, number];

function onSphere(azimuth: number, elevation: number, distance: number): V3 {
  return [Math.sin(azimuth) * Math.cos(elevation) * distance, Math.sin(elevation) * distance, Math.cos(azimuth) * Math.cos(elevation) * distance];
}

/**
 * t 时刻的镜头（相机位置、看向点），t 的纯函数：
 * - orbit：绕着转（原来的镜头）
 * - pushIn：从 1.6 倍距离推近到 0.75 倍，同时稍微转一点
 * - dive：从高处（仰角 75°、1.4 倍距离）俯冲到低处（仰角 12°、0.9 倍距离），看向结构中心偏下
 * - flyThrough：第一人称穿行，眼睛高度（离结构底面 1.62 格）沿南北中线从南边外面走进结构、停在中心（两边的柱子、墙和屋顶的边都还在画面里），看着前方；视角按游戏的 70°（FLY_FOV）
 * ease 用在推近、俯冲、穿行的进度上
 */
export function cameraPose(move: CameraMove, t: number, duration: number, c: CameraContext, ease: (x: number) => number): { pos: V3; look: V3 } {
  const k = duration > 0 ? Math.min(1, Math.max(0, t / duration)) : 0;
  const e = Math.min(1, Math.max(0, ease(k)));
  const [X, Y, Z] = c.size;
  if (move === 'pushIn') {
    const az = ((c.orbit.start + c.orbit.sweep * 0.25 * k) * Math.PI) / 180;
    const el = (Math.min(89, Math.max(-89, c.orbit.elevation)) * Math.PI) / 180;
    return { pos: onSphere(az, el, c.distance * (1.6 + (0.75 - 1.6) * e)), look: [0, 0, 0] };
  }
  if (move === 'dive') {
    const az = (c.orbit.start * Math.PI) / 180;
    const el = ((75 + (12 - 75) * e) * Math.PI) / 180;
    return { pos: onSphere(az, el, c.distance * (1.4 + (0.9 - 1.4) * e)), look: [0, -Y * 0.15 * e, 0] };
  }
  if (move === 'flyThrough') {
    const eyeY = -Y / 2 + Math.min(1.62, Math.max(0.5, Y - 0.5));
    const margin = Math.max(3, Math.max(X, Z) * 0.4);
    const z0 = Z / 2 + margin;
    // 停在中心：走到北边尽头时前面只剩空白；停在中心往北 Z/4 处，7 格宽的空心小屋两边的柱子已经出了 70° 视角、屋顶的边也出了画面（显卡窗口里看到的）
    const z1 = 0;
    const z = z0 + (z1 - z0) * e;
    return { pos: [0, eyeY, z], look: [0, eyeY, z - 1] };
  }
  const pose = orbitAt(t, duration, c.orbit);
  return { pos: onSphere(pose.azimuth, pose.elevation, c.distance), look: [0, 0, 0] };
}

/** 镜头水平方位角（剖开时判断哪面墙朝着镜头）：从看向点指向相机的水平方向，0 在南、π/2 在东 */
export function cameraAzimuth(pos: readonly number[], look: readonly number[]): number {
  return Math.atan2(pos[0]! - look[0]!, pos[2]! - look[2]!);
}
