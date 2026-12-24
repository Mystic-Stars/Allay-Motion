// 旋转、等比缩放后的三个局部方向。按 Worker 的 YXZ 顺序组合父级，随后投影到相机平面。
import type { CameraView } from './camera-math';

type Vec = { x: number; y: number; z: number };
export interface Basis { origin: Vec; right: Vec; up: Vec; back: Vec }

function rotate(v: Vec, pitch: number, yaw: number, roll: number): Vec {
  const x = v.x * Math.cos(roll) - v.y * Math.sin(roll);
  const y = v.x * Math.sin(roll) + v.y * Math.cos(roll);
  const z = y * Math.sin(pitch) + v.z * Math.cos(pitch);
  return {
    x: x * Math.cos(yaw) + z * Math.sin(yaw),
    y: y * Math.cos(pitch) - v.z * Math.sin(pitch),
    z: z * Math.cos(yaw) - x * Math.sin(yaw),
  };
}

export function basis(parent: Basis | undefined, position: Vec, pitch: number, yaw: number, roll: number, scale: number | readonly [number, number, number]): Basis {
  const [sx, sy, sz] = typeof scale === 'number' ? [scale, scale, scale] : scale;
  const transform = (v: Vec, point: boolean) => {
    if (!parent) return v;
    const component = (axis: keyof Vec) => (point ? parent.origin[axis] : 0) + v.x * parent.right[axis] + v.y * parent.up[axis] + v.z * parent.back[axis];
    return { x: component('x'), y: component('y'), z: component('z') };
  };
  const direction = (x: number, y: number, z: number) => transform(rotate({ x, y, z }, pitch, yaw, roll), false);
  return { origin: transform(position, true), right: direction(sx, 0, 0), up: direction(0, sy, 0), back: direction(0, 0, sz) };
}

export function cameraPlane(view: CameraView, plane: Basis) {
  const axes = basis(undefined, view, view.pitch, view.yaw, view.roll, 1);
  const dot = (a: Vec, b: Vec) => a.x * b.x + a.y * b.y + a.z * b.z;
  const column = (v: Vec) => ({ x: view.focal * dot(v, axes.right), y: view.focal * dot(v, axes.up), z: -dot(v, axes.back) });
  const o = column({ x: plane.origin.x - view.x, y: plane.origin.y - view.y, z: plane.origin.z - view.z });
  const r = column(plane.right);
  const u = column(plane.up);
  const inRange = (d: number) => d >= view.near && d <= view.far;
  return {
    depth: o.z,
    visible: inRange(o.z),
    // 同一父级平移对所有子层的齐次坐标贡献相同，用于按投影后的实际边界对齐。
    translation(x: number, y: number) {
      return { x: r.x * x + u.x * y, y: r.y * x + u.y * y, z: r.z * x + u.z * y };
    },
    project(x: number, y: number, shift?: Vec) {
      const d = Math.max(view.near, o.z + r.z * x + u.z * y + (shift?.z ?? 0));
      return { x: (o.x + r.x * x + u.x * y + (shift?.x ?? 0)) / d, y: (o.y + r.y * x + u.y * y + (shift?.y ?? 0)) / d };
    },
    // 解齐次坐标的两条线性方程。平行、在相机背后或退化为一条线时拒绝拖动。
    local(x: number, y: number) {
      const a = r.x - x * r.z, b = u.x - x * u.z, c = x * o.z - o.x;
      const d = r.y - y * r.z, e = u.y - y * u.z, f = y * o.z - o.y;
      const det = a * e - b * d;
      if (Math.abs(det) < 1e-8) return null;
      const px = (c * e - b * f) / det, py = (a * f - c * d) / det;
      return inRange(o.z + r.z * px + u.z * py) ? { x: px, y: py } : null;
    },
  };
}

export type Projection = ReturnType<typeof cameraPlane>;
