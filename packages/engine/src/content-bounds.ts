// 内容的包围盒（docs/04-templates.md 4.5 的 content()）：编辑器在画面上画选框用，不参与渲染。
// 贴图四边形（文字）按贴图里真有颜色的部分算，不含字间距、行距和给描边、阴影留的空边；其余物体按几何算。
import type { ContentBounds, ContentPart } from '@allay/template-sdk';
import * as THREE from 'three';

const MAX_PARTS = 4096;
const point = new THREE.Vector3();
const local = new THREE.Box3();

interface Ink {
  /** 有颜色的范围，UV 坐标 */
  u0: number;
  u1: number;
  v0: number;
  v1: number;
}

/** 贴图里 alpha > 0 的范围；没有像素数据时为 undefined，全透明时为 null */
function inkOf(map: THREE.Texture, from: Ink): Ink | null | undefined {
  const image = map.image as { data?: ArrayLike<number> | null; width?: number; height?: number } | null;
  const { data, width: W = 0, height: H = 0 } = image ?? {};
  if (!data || W <= 0 || H <= 0 || data.length !== W * H * 4) return undefined;
  const [xa, xb] = [Math.max(0, Math.floor(from.u0 * W + 1e-6)), Math.min(W, Math.ceil(from.u1 * W - 1e-6))];
  const [ya, yb] = [Math.max(0, Math.floor(from.v0 * H + 1e-6)), Math.min(H, Math.ceil(from.v1 * H - 1e-6))];
  let [x0, x1, y0, y1] = [xb, xa, yb, ya];
  for (let y = ya; y < yb; y++)
    for (let x = xa; x < xb; x++) {
      if (data[(y * W + x) * 4 + 3]! === 0) continue;
      if (x < x0) x0 = x;
      if (x + 1 > x1) x1 = x + 1;
      if (y < y0) y0 = y;
      if (y + 1 > y1) y1 = y + 1;
    }
  return x1 > x0 && y1 > y0 ? { u0: x0 / W, u1: x1 / W, v0: y0 / H, v1: y1 / H } : null;
}

/** 带贴图的四边形逐个收紧到有颜色的部分；不是这种几何时返回 false */
function expandInk(mesh: THREE.Mesh, matrix: THREE.Matrix4, box: THREE.Box3): boolean {
  const material = mesh.material;
  if (!(material instanceof THREE.MeshBasicMaterial) || !material.map) return false;
  const { position, uv } = mesh.geometry.attributes as { position?: THREE.BufferAttribute; uv?: THREE.BufferAttribute };
  if (!position || !uv || position.count % 4 !== 0) return false;
  for (let q = 0; q < position.count; q += 4) {
    const at = [q, q + 1, q + 2, q + 3];
    const us = at.map((i) => uv.getX(i));
    const vs = at.map((i) => uv.getY(i));
    const full: Ink = { u0: Math.min(...us), u1: Math.max(...us), v0: Math.min(...vs), v1: Math.max(...vs) };
    const [du, dv] = [full.u1 - full.u0, full.v1 - full.v0];
    if (!(du > 0) || !(dv > 0)) return false;
    const corner = (u: number, v: number) => at.find((i) => Math.abs(uv.getX(i) - u) < 1e-6 && Math.abs(uv.getY(i) - v) < 1e-6);
    const [o, r, t] = [corner(full.u0, full.v0), corner(full.u1, full.v0), corner(full.u0, full.v1)];
    if (o === undefined || r === undefined || t === undefined) return false;
    const ink = inkOf(material.map, full);
    if (ink === undefined) return false;
    if (ink === null) continue;
    // 四边形是平行四边形（斜体是错切的）：角 = 原点 + u 方向 + v 方向
    for (const u of [ink.u0, ink.u1])
      for (const v of [ink.v0, ink.v1]) {
        const [a, b] = [(u - full.u0) / du, (v - full.v0) / dv];
        const mix = (get: (i: number) => number) => get(o) + a * (get(r) - get(o)) + b * (get(t) - get(o));
        box.expandByPoint(point.set(mix((i) => position.getX(i)), mix((i) => position.getY(i)), mix((i) => position.getZ(i))).applyMatrix4(matrix));
      }
  }
  return true;
}

/** object 的子物体在 object 自己坐标里的包围盒（object 自己的变换不算），并进 box */
function expand(object: THREE.Object3D, matrix: THREE.Matrix4, box: THREE.Box3): void {
  for (const child of object.children) {
    if (!child.visible) continue;
    if (child.matrixAutoUpdate) child.updateMatrix();
    const m = matrix.clone().multiply(child.matrix);
    if (child instanceof THREE.Mesh && !expandInk(child, m, box)) {
      const owner: { boundingBox: THREE.Box3 | null; computeBoundingBox(): void } = child instanceof THREE.InstancedMesh ? child : child.geometry;
      if (!owner.boundingBox) owner.computeBoundingBox();
      if (owner.boundingBox && !owner.boundingBox.isEmpty()) box.union(local.copy(owner.boundingBox).applyMatrix4(m));
    }
    expand(child, m, box);
  }
}

/** 同一个 id 的几部分并成一个；没有内容的 id 不出现 */
export function contentBounds(parts: Iterable<ContentPart>): ContentBounds {
  const boxes = new Map<string, THREE.Box3>();
  let n = 0;
  for (const part of parts) {
    if (++n > MAX_PARTS) break;
    const id = String(part.id);
    const box = boxes.get(id) ?? new THREE.Box3();
    boxes.set(id, box);
    expand(part.object, part.offset ? part.offset.clone() : new THREE.Matrix4(), box);
  }
  const out: ContentBounds = {};
  for (const [id, { min, max }] of boxes) {
    const values = [min.x, min.y, min.z, max.x, max.y, max.z];
    if (values.every(Number.isFinite)) out[id] = { min: [min.x, min.y, min.z], max: [max.x, max.y, max.z] };
  }
  return out;
}
