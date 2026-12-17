// 结构编辑器上帝视角的轨道相机（docs/structures.md 13.3）：纯函数，界面里的拖拽、滚轮都换成这几种操作。
// 坐标：+x 东、+y 上、+z 南，1 格 = 1 单位；结构的最小角在原点。

export interface Orbit {
  /** 绕着看的点 */
  target: [number, number, number];
  /** 方位角（弧度），0 在 +z（南）一侧看向北，π/2 在 +x（东） */
  azimuth: number;
  /** 仰角（弧度），正值从上往下看 */
  elevation: number;
  /** 到目标的距离（格） */
  distance: number;
}

/** 透视的竖直视角（度）。收窄到 35°（主控看第 1 步截图后要求：50° 像广角，近处边缘被拉长） */
export const ORBIT_FOV = 35;
/** 正交时相机放在目标后面多远（只为了不被近裁剪面切掉；画面大小由 distance 决定） */
export const ORTHO_BACK = 2000;

/** 投影：正交（默认，像等轴视角）或透视 */
export type Projection = 'ortho' | 'persp';
export const MIN_DISTANCE = 2;
export const MAX_DISTANCE = 2000;
const MIN_ELEVATION = (-85 * Math.PI) / 180;
const MAX_ELEVATION = (89 * Math.PI) / 180;

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));

/** 看一个结构的初始视角：从东南上方 35° 看中心，距离让整个结构放得下 */
export function fitOrbit(size: readonly [number, number, number], aspect = 16 / 9): Orbit {
  const [X, Y, Z] = size;
  const radius = Math.max(1, 0.5 * Math.hypot(X, Y, Z));
  const half = ((ORBIT_FOV / 2) * Math.PI) / 180;
  const fitV = radius / Math.sin(half);
  const fitH = radius / Math.sin(Math.atan(Math.tan(half) * Math.max(0.2, aspect)));
  return { target: [X / 2, Y / 2, Z / 2], azimuth: Math.PI / 4, elevation: (35 * Math.PI) / 180, distance: clamp(Math.max(fitV, fitH) * 1.1, MIN_DISTANCE, MAX_DISTANCE) };
}

/** 相机位置 */
export function orbitPosition(o: Orbit): [number, number, number] {
  const c = Math.cos(o.elevation);
  return [o.target[0] + Math.sin(o.azimuth) * c * o.distance, o.target[1] + Math.sin(o.elevation) * o.distance, o.target[2] + Math.cos(o.azimuth) * c * o.distance];
}

/** 拖动转视角：dx、dy 是指针移动的像素，每像素转 0.4° */
export function rotateOrbit(o: Orbit, dx: number, dy: number): Orbit {
  const k = (0.4 * Math.PI) / 180;
  return { ...o, azimuth: o.azimuth - dx * k, elevation: clamp(o.elevation + dy * k, MIN_ELEVATION, MAX_ELEVATION) };
}

/** 滚轮缩放：deltaY > 0 拉远，每 100 单位约 12% */
export function zoomOrbit(o: Orbit, deltaY: number): Orbit {
  return { ...o, distance: clamp(o.distance * Math.exp(deltaY * 0.0012), MIN_DISTANCE, MAX_DISTANCE) };
}

/**
 * 平移：在屏幕平面里挪目标点。dx、dy 是像素，viewportHeight 是视口高度（像素），
 * 挪的距离按目标点所在的深度换算，指针下的点跟着指针走
 */
export function panOrbit(o: Orbit, dx: number, dy: number, viewportHeight: number): Orbit {
  const worldPerPixel = (2 * o.distance * Math.tan(((ORBIT_FOV / 2) * Math.PI) / 180)) / Math.max(1, viewportHeight);
  // 屏幕的右方向和上方向（相机看向目标）
  const right: [number, number, number] = [Math.cos(o.azimuth), 0, -Math.sin(o.azimuth)];
  const se = Math.sin(o.elevation);
  const ce = Math.cos(o.elevation);
  const up: [number, number, number] = [-Math.sin(o.azimuth) * se, ce, -Math.cos(o.azimuth) * se];
  const mx = -dx * worldPerPixel;
  const my = dy * worldPerPixel;
  return { ...o, target: [o.target[0] + right[0] * mx + up[0] * my, o.target[1] + right[1] * mx + up[1] * my, o.target[2] + right[2] * mx + up[2] * my] };
}

/** 中键、Alt + 左键转视角；再按住 Shift 是平移（左键、右键留给后面几步的放置和删除） */
export function dragKind(e: { button: number; altKey: boolean; shiftKey: boolean }): 'rotate' | 'pan' | null {
  const orbitButton = e.button === 1 || (e.button === 0 && e.altKey);
  if (!orbitButton) return null;
  return e.shiftKey ? 'pan' : 'rotate';
}

/** 交给视口 Worker 的相机，和拾取用的是同一套数 */
export interface CameraSpec {
  mode: Projection;
  position: [number, number, number];
  target: [number, number, number];
  /** 透视的竖直视角（度） */
  fov: number;
  /** 正交时视口的高度（格） */
  orthoHeight: number;
}

/** 正交时画面高度和同一距离的透视在目标处看到的高度一样，切换时构图不跳 */
export function cameraSpec(o: Orbit, mode: Projection): CameraSpec {
  const orthoHeight = 2 * o.distance * Math.tan(((ORBIT_FOV / 2) * Math.PI) / 180);
  if (mode === 'persp') return { mode, position: orbitPosition(o), target: o.target, fov: ORBIT_FOV, orthoHeight };
  const back = orbitPosition({ ...o, distance: ORTHO_BACK });
  return { mode, position: back, target: o.target, fov: ORBIT_FOV, orthoHeight };
}

export interface Ray {
  origin: [number, number, number];
  dir: [number, number, number];
}

const sub = (a: readonly number[], b: readonly number[]): [number, number, number] => [a[0]! - b[0]!, a[1]! - b[1]!, a[2]! - b[2]!];
const cross = (a: readonly number[], b: readonly number[]): [number, number, number] => [a[1]! * b[2]! - a[2]! * b[1]!, a[2]! * b[0]! - a[0]! * b[2]!, a[0]! * b[1]! - a[1]! * b[0]!];
const norm = (a: readonly number[]): [number, number, number] => {
  const l = Math.hypot(a[0]!, a[1]!, a[2]!) || 1;
  return [a[0]! / l, a[1]! / l, a[2]! / l];
};

/**
 * 屏幕上一点（归一化坐标 -1–1，y 向上）发出的射线，和 Three 的 lookAt（上方向 +y）、透视或正交相机一致
 */
export function rayAt(cam: CameraSpec, ndcX: number, ndcY: number, aspect: number): Ray {
  const f = norm(sub(cam.target, cam.position));
  const r = norm(cross(f, [0, 1, 0]));
  const u = cross(r, f);
  if (cam.mode === 'persp') {
    const t = Math.tan(((cam.fov / 2) * Math.PI) / 180);
    const d = norm([f[0] + (ndcX * t * aspect) * r[0] + (ndcY * t) * u[0], f[1] + (ndcX * t * aspect) * r[1] + (ndcY * t) * u[1], f[2] + (ndcX * t * aspect) * r[2] + (ndcY * t) * u[2]]);
    return { origin: [...cam.position], dir: d };
  }
  const hh = cam.orthoHeight / 2;
  const ox = ndcX * hh * aspect;
  const oy = ndcY * hh;
  return { origin: [cam.position[0] + ox * r[0] + oy * u[0], cam.position[1] + ox * r[1] + oy * u[1], cam.position[2] + ox * r[2] + oy * u[2]], dir: f };
}

/** rayAt 的反过来：世界坐标里一点投到屏幕上的归一化坐标（-1–1，y 向上）；在相机后面为 null */
export function projectPoint(cam: CameraSpec, p: readonly [number, number, number], aspect: number): [number, number] | null {
  const f = norm(sub(cam.target, cam.position));
  const r = norm(cross(f, [0, 1, 0]));
  const u = cross(r, f);
  const v = sub(p, cam.position);
  const dot = (a: readonly number[], b: readonly number[]) => a[0]! * b[0]! + a[1]! * b[1]! + a[2]! * b[2]!;
  const z = dot(v, f);
  if (cam.mode === 'persp') {
    if (z <= 1e-6) return null;
    const t = Math.tan(((cam.fov / 2) * Math.PI) / 180);
    return [dot(v, r) / (z * t * aspect), dot(v, u) / (z * t)];
  }
  const hh = cam.orthoHeight / 2;
  return [dot(v, r) / (hh * aspect), dot(v, u) / hh];
}
