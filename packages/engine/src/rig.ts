// 在画面上摆骨骼（docs/model-editor.md“骨骼动作”）：每块骨骼的轴心、骨骼图层各个属性的方向投影到画面上的什么地方。只读，不改场景。
import type { Rig } from '@allay/template-sdk';
import * as THREE from 'three';
import type { PaintSurface } from './paint';

/** model-object.ts 在骨骼的 Group 上做的记号 */
export const markBone = (g: THREE.Object3D): void => void (g.userData.bone = true);
const isBone = (o: THREE.Object3D | null): boolean => o?.userData.bone === true;

const rootOf = (o: THREE.Object3D): THREE.Object3D => {
  let at = o;
  while (at.parent) at = at.parent;
  return at;
};

type Point = [number, number];
type Project = (world: THREE.Vector3) => Point | null;

/** scene 里的一点 → 画面（左上角 0、右下角 1）：离屏合成的先投到它的显示平面上，再从外层的镜头看 */
function projector(scene: THREE.Object3D, root: THREE.Scene, camera: THREE.Camera, surfaces: readonly PaintSurface[], depth = 8): Project | null {
  const through = (cam: THREE.Camera, next: (x: number, y: number) => Point | null): Project => {
    const near = cam instanceof THREE.PerspectiveCamera ? cam.near : -Infinity;
    return (world) => {
      const p = world.clone().applyMatrix4(cam.matrixWorldInverse);
      if (-p.z < near) return null;
      p.applyMatrix4(cam.projectionMatrix);
      return next((p.x + 1) / 2, (p.y + 1) / 2);
    };
  };
  if (scene === root) return through(camera, (u, v) => [u, 1 - v]);
  const surface = surfaces.find((s) => s.scene === scene);
  const outer = surface && depth > 0 ? projector(rootOf(surface.mesh), root, camera, surfaces, depth - 1) : null;
  const geometry = surface && (surface.mesh as THREE.Mesh).geometry;
  const uv = geometry?.getAttribute('uv');
  if (!surface || !outer || !geometry || !uv) return null;
  const corner = (u: number, v: number) => {
    for (let i = 0; i < uv.count; i++) if (Math.abs(uv.getX(i) - u) < 1e-6 && Math.abs(uv.getY(i) - v) < 1e-6) return new THREE.Vector3().fromBufferAttribute(geometry.getAttribute('position'), i).applyMatrix4(surface.mesh.matrixWorld);
    return null;
  };
  const [o, x, y] = [corner(0, 0), corner(1, 0), corner(0, 1)];
  if (!o || !x || !y) return null;
  x.sub(o);
  y.sub(o);
  return through(surface.camera, (u, v) => outer(o.clone().addScaledVector(x, u).addScaledVector(y, v)));
}

/** 射线点中的面属于哪块骨骼 */
export function boneOf(object: THREE.Object3D | undefined): string | null {
  for (let at: THREE.Object3D | null = object ?? null; at; at = at.parent) if (isBone(at)) return at.name;
  return null;
}

/** 一个网格最近的、不是骨骼的上级 */
export function outsideBones(mesh: THREE.Object3D): THREE.Object3D {
  let at = mesh.parent!;
  while (isBone(at)) at = at.parent!;
  return at;
}

/** 动画运行时记在图层物体上的 anchor：部位 → 它在图层坐标里的矩阵 */
export function anchorsOf(holder: THREE.Object3D | undefined, parts: readonly string[]): (number[] | null)[] {
  const anchor = holder?.userData.anchor as ((part: string) => THREE.Matrix4 | null) | undefined;
  return parts.map((part) => {
    const at = anchor?.(part)?.toArray();
    return at?.every(Number.isFinite) ? at : null;
  });
}

/** 量方向用的一小步（模型像素） */
const STEP = 0.01;

/** 动画运行时记在图层物体上的：骨骼 → 正在够的目标，点在 base 的坐标里（base 是 null 时就是场景的） */
type Goals = Record<string, { layer: string; base: THREE.Matrix4 | null; point: [number, number, number] } | undefined>;

/** 结构里一格现在的八个角在画面上的位置（世界矩阵要先更新过）：单独动着的格子跟着它走，成对的两格是一个框 */
export function describeCell(holder: THREE.Object3D, cell: readonly [number, number, number], root: THREE.Scene, camera: THREE.Camera, surfaces: readonly PaintSurface[]): Rig['box'] {
  let grid: THREE.Object3D | null = null;
  let moved: { object: THREE.Object3D; cells: Cells } | null = null;
  holder.traverse((o) => {
    if (o.userData.grid === true) grid ??= o;
    const cells = o.userData.cells as Cells | undefined;
    if (cells?.some((c) => c.every((v, k) => v === cell[k]))) moved ??= { object: o, cells };
  });
  const found = moved as { object: THREE.Object3D; cells: Cells } | null;
  const base = found?.object ?? (grid as THREE.Object3D | null);
  const project = base && projector(rootOf(holder), root, camera, surfaces);
  if (!base || !project) return undefined;
  const cells: Cells = found?.cells ?? [cell];
  const box = new THREE.Box3();
  for (const [x, y, z] of cells) box.expandByPoint(new THREE.Vector3(x, y, z)).expandByPoint(new THREE.Vector3(x + 1, y + 1, z + 1));
  return Array.from({ length: 8 }, (_, i) => project(new THREE.Vector3(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z).applyMatrix4(base.matrixWorld)));
}
type Cells = readonly (readonly [number, number, number])[];

/** 世界矩阵要先更新过 */
export function describeBones(holder: THREE.Object3D, root: THREE.Scene, camera: THREE.Camera, surfaces: readonly PaintSurface[]): Rig['bones'] {
  const project = projector(rootOf(holder), root, camera, surfaces);
  const bones: THREE.Object3D[] = [];
  holder.traverse((o) => void (isBone(o) && bones.push(o)));
  /** 从世界里的一点沿一个方向，在画面上每单位走多少 */
  const slope = (from: THREE.Vector3, d: THREE.Vector3): Point => {
    const step = d.clone().multiplyScalar(STEP);
    const [a, b] = [project?.(from.clone().add(step)), project?.(from.clone().sub(step))];
    return a && b ? [(a[0] - b[0]) / (2 * STEP), (a[1] - b[1]) / (2 * STEP)] : [0, 0];
  };
  /** 绕 axis 正转的一圈，用和它垂直的两根轴表示 */
  const around = (axis: THREE.Vector3) => {
    const u = new THREE.Vector3(...(Math.abs(axis.x) < 0.9 ? [1, 0, 0] : [0, 1, 0]) as [number, number, number]).cross(axis).normalize();
    return { u, v: axis.clone().cross(u) };
  };
  const goalOf = (bone: THREE.Object3D): Rig['bones'][number]['goal'] => {
    const goal = bone.userData.reach === true ? (holder.userData.goals as Goals | undefined)?.[bone.name] : undefined;
    if (!goal) return undefined;
    const base = goal.base ?? new THREE.Matrix4();
    const to = new THREE.Vector3(...goal.point).applyMatrix4(base);
    const basis = new THREE.Matrix3().setFromMatrix4(base);
    const line = to.clone().sub(new THREE.Vector3().setFromMatrixPosition(bone.parent!.matrixWorld));
    // 目标正好在上段的轴心上时没有连线：随便取一根轴，手柄还在
    const { u, v } = around(line.lengthSq() < 1e-9 ? line.set(0, 0, 1) : line.normalize());
    return {
      layer: goal.layer,
      at: project?.(to) ?? null,
      move: [0, 1, 2].map((i) => slope(to, new THREE.Vector3().setComponent(i, 1).applyMatrix3(basis))) as [Point, Point, Point],
      turn: { u: slope(to, u), v: slope(to, v) },
    };
  };
  const local = (holder.userData.local as (() => THREE.Matrix4) | undefined)?.();
  const inner = holder.matrixWorld.clone().invert();
  const tipOf = (bone: THREE.Object3D): [number, number, number] | undefined => {
    const tip = local && (bone.userData.tip as (() => THREE.Vector3 | null) | undefined)?.();
    return tip ? tip.clone().applyMatrix4(bone.matrixWorld).applyMatrix4(inner).applyMatrix4(local).toArray() : undefined;
  };
  return bones.map((bone) => {
    const parent = bone.parent!;
    const pivot = new THREE.Vector3().setFromMatrixPosition(bone.matrixWorld);
    const at = project?.(pivot) ?? null;
    /** 父级坐标里的一个方向，在画面上每单位走多少 */
    const along = (d: THREE.Vector3): Point => slope(pivot, d.applyMatrix3(new THREE.Matrix3().setFromMatrix4(parent.matrixWorld)));
    // 属性的方向按画面给，文件的坐标绕竖轴差半圈：x、z 反号（同 setPose）
    const move = [new THREE.Vector3(-1, 0, 0), new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, -1)].map((d) => along(d));
    // ZYX 的三个角各自绕哪根轴转：z 绕父级的，y 跟着 z 转，x 跟着 z、y 转。只改一个角时轴不动，所以一个环正好是一个属性
    const { y, z } = bone.rotation;
    const axes = [new THREE.Vector3(-1, 0, 0).applyEuler(new THREE.Euler(0, y, z, 'ZYX')), new THREE.Vector3(0, 1, 0).applyEuler(new THREE.Euler(0, 0, z, 'ZYX')), new THREE.Vector3(0, 0, -1)];
    const turn = axes.map((axis): { u: Point; v: Point } => {
      const { u, v } = around(axis);
      return { u: along(u), v: along(v) };
    });
    const goal = goalOf(bone);
    const tip = tipOf(bone);
    return { name: bone.name, parent: bones.indexOf(parent), ...(goal && { goal }), ...(tip && { tip }), at, move: move as [Point, Point, Point], turn: turn as Rig['bones'][number]['turn'] };
  });
}
