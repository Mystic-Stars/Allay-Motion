import type { SetupContext } from '@allay/template-sdk';
import type { Point, Shard } from './fracture';

type Three = SetupContext['THREE'];
type Model = InstanceType<Three['Object3D']>;
type Material = InstanceType<Three['Material']>;
type Geometry = InstanceType<Three['BufferGeometry']>;

// 在公开模型的可见面上裁三角形。交点同时插值深度、UV 和顶点色，保留各面的原材质。
export interface Vertex {
  x: number;
  y: number;
  z: number;
  u: number;
  v: number;
  r: number;
  g: number;
  b: number;
}

function cross(a: Point, b: Point, x: number, y: number) {
  return (b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0]);
}

function intersection(a: Vertex, b: Vertex, t: number): Vertex {
  return {
    x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t,
    u: a.u + (b.u - a.u) * t, v: a.v + (b.v - a.v) * t,
    r: a.r + (b.r - a.r) * t, g: a.g + (b.g - a.g) * t, b: a.b + (b.b - a.b) * t,
  };
}

export function cutFace(face: readonly Vertex[], triangle: readonly [Point, Point, Point]) {
  let poly = face;
  const sign = Math.sign(cross(triangle[0], triangle[1], ...triangle[2]));
  if (!sign) return [];
  for (let edge = 0; edge < 3 && poly.length; edge++) {
    const a = triangle[edge]!;
    const b = triangle[(edge + 1) % 3]!;
    const next: Vertex[] = [];
    let prev = poly[poly.length - 1]!;
    let last = sign * cross(a, b, prev.x, prev.y);
    for (const point of poly) {
      const d = sign * cross(a, b, point.x, point.y);
      if ((last < 0) !== (d < 0)) next.push(intersection(prev, point, last / (last - d)));
      if (d >= 0) next.push(point);
      prev = point;
      last = d;
    }
    poly = next;
  }
  return poly;
}

function surfaces(THREE: Three, model: Model) {
  const layers = new Map<Material, Vertex[][]>();
  model.updateMatrixWorld(true);
  model.traverse((node) => {
    if (!(node instanceof THREE.Mesh) || !node.visible) return;
    const geo: Geometry = node.geometry;
    // 只能在 CPU 端切分可读的属性。纯显存属性没有坐标读取接口。
    const readAttribute = (name: string) => {
      const attr = geo.getAttribute(name);
      return attr && 'getX' in attr ? attr : undefined;
    };
    const pos = readAttribute('position');
    const uv = readAttribute('uv');
    const color = readAttribute('color');
    const index = geo.getIndex();
    if (!pos) return;
    const points: Vertex[] = [];
    const p = new THREE.Vector3();
    for (let i = 0; i < pos.count; i++) {
      node.localToWorld(p.set(pos.getX(i), pos.getY(i), pos.getZ(i)));
      points.push({
        x: 24 * p.x, y: -24 * p.y, z: p.z,
        u: uv?.getX(i) ?? 0, v: uv?.getY(i) ?? 0,
        r: color?.getX(i) ?? 1, g: color?.getY(i) ?? 1, b: color?.getZ(i) ?? 1,
      });
    }
    const groups = geo.groups.length ? geo.groups : [{ start: 0, count: index?.count ?? pos.count, materialIndex: 0 }];
    const point = (i: number) => points[index?.getX(i) ?? i]!;
    for (const group of groups) {
      const material: Material | undefined = Array.isArray(node.material) ? node.material[group.materialIndex ?? 0] : node.material;
      if (!material?.visible) continue;
      const faces = layers.get(material) ?? [];
      for (let i = group.start; i < group.start + group.count; i += 3) {
        const a = point(i);
        const b = point(i + 1);
        const c = point(i + 2);
        // 正视玻璃图面，去掉背向镜头的重复面和投影面积为零的侧边。
        if ((b.x - a.x) * (c.y - a.y) < (b.y - a.y) * (c.x - a.x) - 1e-7) faces.push([a, b, c]);
      }
      layers.set(material, faces);
    }
  });
  return layers;
}

function cutGeometry(THREE: Three, faces: Vertex[][], shard: Shard) {
  const pos: number[] = [];
  const uv: number[] = [];
  const color: number[] = [];
  const indices: number[] = [];
  const corners = shard.polygon;
  for (let j = 2; j < corners.length; j++) {
    for (const face of faces) {
      const poly = cutFace(face, [corners[0]!, corners[j - 1]!, corners[j]!]);
      if (poly.length < 3) continue;
      const start = pos.length / 3;
      for (const p of poly) {
        pos.push(p.x - shard.center[0], shard.center[1] - p.y, p.z * 0.1);
        uv.push(p.u, p.v);
        color.push(p.r, p.g, p.b);
      }
      for (let k = 2; k < poly.length; k++) indices.push(start, start + k - 1, start + k);
    }
  }
  if (!indices.length) return null;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(uv), 2));
  geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(color), 3));
  geometry.setIndex(indices);
  return geometry;
}

export function cutModel(THREE: Three, model: Model, pattern: readonly Shard[]) {
  const layers = surfaces(THREE, model);
  return pattern.map((shard) => {
    const root = new THREE.Group();
    const lights: { color: InstanceType<Three['Color']>; base: InstanceType<Three['Color']> }[] = [];
    for (const [source, faces] of layers) {
      const geometry = cutGeometry(THREE, faces, shard);
      if (!geometry) continue;
      const material = source.clone();
      material.side = THREE.DoubleSide;
      material.onBeforeCompile = source.onBeforeCompile;
      material.customProgramCacheKey = source.customProgramCacheKey;
      if (material instanceof THREE.MeshBasicMaterial) lights.push({ color: material.color, base: material.color.clone() });
      root.add(new THREE.Mesh(geometry, material));
    }
    return { root, lights };
  });
}
