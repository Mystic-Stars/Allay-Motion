// 立体字（ctx.text.create 的 depth，docs/02-engine.md 2.8）：把画好的文字像素沿 Z 挤出厚度，做法同平面物品（items.ts）。
// 正反面各一层，四周补侧壁，相邻同色的侧壁合并。像素先取成全有或全无，正反面和侧壁的边正好对上，没有缝。
// 材质登记成受光的：放进带灯光的合成时受光、投影子；单独画时和平面文字一样不分明暗。
import type { TextObject } from '@allay/template-sdk';
import * as THREE from 'three';
import { registerLit } from './lighting';
import { makeDataTexture } from './resources';

/** 厚度的上限（字体像素） */
export const MAX_TEXT_DEPTH = 64;

/** 贴图里的一块：像素 [x0, x1) × [y0, y1)，y 向下。at 把像素的角换成设计单位；斜体的每一行错切不同，各是一块 */
export interface SolidRegion {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  at(x: number, y: number): readonly [x: number, y: number];
}

/** 读 depth：不写时是 null（平面文字），写了就是立体字，0 是没有厚度的一片 */
export function readTextDepth(depth: unknown): number | null {
  if (depth === undefined) return null;
  if (typeof depth !== 'number' || !Number.isFinite(depth) || depth < 0) throw new RangeError('text depth must be a number of at least 0');
  return Math.min(MAX_TEXT_DEPTH, depth);
}

/** 圆滑的字：拟合的轮廓离像素轮廓最远多少像素 */
const SMOOTH = 1.05;

interface Edge {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  /** 有墨的那个像素 */
  px: number;
  py: number;
}

/** 墨迹的轮廓，一圈一圈的；每一步是一个像素的边，方向和侧壁的左下到右下相同 */
function outlines(solid: (x: number, y: number) => boolean, r: SolidRegion): Edge[][] {
  const starts = new Map<string, Edge[]>();
  const edges: Edge[] = [];
  const add = (x0: number, y0: number, x1: number, y1: number, px: number, py: number) => {
    const e = { x0, y0, x1, y1, px, py };
    edges.push(e);
    const key = `${x0},${y0}`;
    const list = starts.get(key);
    if (list) list.push(e);
    else starts.set(key, [e]);
  };
  for (let y = r.y0; y < r.y1; y++)
    for (let x = r.x0; x < r.x1; x++) {
      if (!solid(x, y)) continue;
      if (!solid(x, y - 1)) add(x + 1, y, x, y, x, y);
      if (!solid(x, y + 1)) add(x, y + 1, x + 1, y + 1, x, y);
      if (!solid(x - 1, y)) add(x, y, x, y + 1, x, y);
      if (!solid(x + 1, y)) add(x + 1, y + 1, x + 1, y, x, y);
    }
  const used = new Set<Edge>();
  const loops: Edge[][] = [];
  for (const first of edges) {
    if (used.has(first)) continue;
    const loop: Edge[] = [];
    for (let e: Edge | undefined = first; e; ) {
      used.add(e);
      loop.push(e);
      const at: Edge = e;
      const next: Edge[] = (starts.get(`${at.x1},${at.y1}`) ?? []).filter((n) => !used.has(n));
      // 两个像素只碰到一个角时，沿着同一个像素走
      e = next.find((n) => n.px === at.px && n.py === at.py) ?? next[0];
    }
    loops.push(loop);
  }
  return loops;
}

/** 一圈轮廓里留下哪些顶点（下标），离原来的轮廓不超过 SMOOTH；breaks 是一定要留的 */
function simplify(loop: readonly Edge[], breaks: readonly number[]): number[] {
  const n = loop.length;
  const far = (from: { x0: number; y0: number }) => loop.reduce((best, e, i) => (Math.hypot(e.x0 - from.x0, e.y0 - from.y0) > Math.hypot(loop[best]!.x0 - from.x0, loop[best]!.y0 - from.y0) ? i : best), 0);
  // 从离得最远的两点断开：它们多半是真的尖角
  const a = far(loop[0]!);
  const keep = new Set<number>([a, far(loop[a]!), ...breaks]);
  const fixed = [...keep].sort((x, y) => x - y);
  const stack = fixed.map((i, k): [number, number] => [i, k + 1 < fixed.length ? fixed[k + 1]! : fixed[0]! + n]);
  while (stack.length > 0) {
    const [i, j] = stack.pop()!;
    const p = loop[i % n]!;
    const q = loop[j % n]!;
    const [dx, dy] = [q.x0 - p.x0, q.y0 - p.y0];
    const len = Math.hypot(dx, dy);
    let worst = SMOOTH;
    let at = -1;
    for (let k = i + 1; k < j; k++) {
      const e = loop[k % n]!;
      const d = len > 0 ? Math.abs((e.x0 - p.x0) * dy - (e.y0 - p.y0) * dx) / len : Math.hypot(e.x0 - p.x0, e.y0 - p.y0);
      if (d > worst) {
        worst = d;
        at = k;
      }
    }
    if (at < 0) continue;
    keep.add(at % n);
    stack.push([i, at], [at, j]);
  }
  // 只有一两个像素的小点会塌成一条线：照原样留着
  return keep.size < 3 ? loop.map((_, i) => i) : [...keep].sort((x, y) => x - y);
}

type Corner = readonly [x: number, y: number];
const area = (poly: readonly Corner[]) => poly.reduce((n, [x, y], i) => n + x * poly[(i + 1) % poly.length]![1] - poly[(i + 1) % poly.length]![0] * y, 0) / 2;
const inside = ([x, y]: Corner, poly: readonly Corner[]) => poly.reduce((on, [ax, ay], i) => {
  const [bx, by] = poly[(i + 1) % poly.length]!;
  return ay > y !== by > y && x < ax + ((y - ay) / (by - ay)) * (bx - ax) ? !on : on;
}, false);

/** 几圈轮廓围出来的面，切成三角形；里面的圈是洞，归包着它的最小的那一圈。每个三角形在画面里（y 向上）逆时针 */
function fillOutlines(rings: readonly { exact: readonly Corner[]; fitted: readonly Corner[]; probe: Corner }[]): Corner[] {
  // 外圈在 y 向下的像素坐标里面积是负的（同侧壁的方向）
  const outer = rings.filter((r) => area(r.exact) < 0).map((r) => ({ ...r, size: -area(r.exact), holes: [] as Corner[][] }));
  for (const hole of rings) {
    if (area(hole.exact) < 0) continue;
    const owner = outer.filter((o) => inside(hole.probe, o.exact)).sort((a, b) => a.size - b.size)[0];
    owner?.holes.push([...hole.fitted]);
  }
  const vec = (poly: readonly Corner[]) => poly.map(([x, y]) => new THREE.Vector2(x, y));
  return outer.flatMap((o) => {
    const all = [...o.fitted, ...o.holes.flat()];
    return THREE.ShapeUtils.triangulateShape(vec(o.fitted), o.holes.map(vec)).flatMap(([i, j, k]) => {
      const tri = [all[i!]!, all[j!]!, all[k!]!];
      return area(tri) < 0 ? tri : tri.reverse();
    });
  });
}

/** 把墨的颜色往外铺两个像素：拟合的轮廓会比像素轮廓多出一点，那里也要有颜色 */
function spreadInk(pixels: Uint8Array, W: number, H: number): void {
  for (let round = 0; round < 2; round++) {
    const from = pixels.slice();
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const o = (y * W + x) * 4;
        if (from[o + 3]! > 0) continue;
        for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [1, -1], [-1, 1], [1, 1]] as const) {
          const [nx, ny] = [x + dx, y + dy];
          const n = (ny * W + nx) * 4;
          if (nx < 0 || ny < 0 || nx >= W || ny >= H || from[n + 3]! === 0) continue;
          pixels.set(from.subarray(n, n + 4), o);
          break;
        }
      }
  }
}

/** pixels 是 W × H 的 RGBA，第一行是顶部，alpha 只有 0 和 255。smooth 时正反面和侧壁都用拟合过的轮廓，不留像素的台阶。纯函数 */
export function solidGeometry(pixels: Uint8Array, W: number, H: number, regions: readonly SolidRegion[], thickness: number, smooth = false): THREE.BufferGeometry {
  const pos: number[] = [];
  const uv: number[] = [];
  const index: number[] = [];
  const front = thickness / 2;
  const colorAt = (x: number, y: number) => {
    const o = (y * W + x) * 4;
    return (pixels[o]! << 16) | (pixels[o + 1]! << 8) | pixels[o + 2]!;
  };
  for (const r of regions) {
    // 出了这一块就算空的：错切不同的两块之间各自封口
    const solid = (x: number, y: number) => x >= r.x0 && x < r.x1 && y >= r.y0 && y < r.y1 && pixels[(y * W + x) * 4 + 3]! > 0;
    const corner = (x: number, y: number, z: number, u: number, v: number) => {
      const [px, py] = r.at(x, y);
      pos.push(px, py, z);
      uv.push(u / W, 1 - v / H);
    };
    const close = () => {
      const base = pos.length / 3 - 4;
      index.push(base, base + 1, base + 2, base, base + 2, base + 3);
    };
    const face = (a: number, b: number, z: number) => {
      corner(a, r.y1, z, a, r.y1);
      corner(b, r.y1, z, b, r.y1);
      corner(b, r.y0, z, b, r.y0);
      corner(a, r.y0, z, a, r.y0);
      close();
    };
    if (!smooth) {
      face(r.x0, r.x1, front);
      face(r.x1, r.x0, -front);
      if (thickness <= 0) continue;
    }
    // 侧壁整面取它那个像素中心的颜色。a → b 是从外面看过去的左下到右下
    const wall = (ax: number, ay: number, bx: number, by: number, x: number, y: number) => {
      corner(ax, ay, -front, x + 0.5, y + 0.5);
      corner(bx, by, -front, x + 0.5, y + 0.5);
      corner(bx, by, front, x + 0.5, y + 0.5);
      corner(ax, ay, front, x + 0.5, y + 0.5);
      close();
    };
    if (smooth) {
      const differs = (a: Edge, b: Edge) => [0, 1, 2].reduce((n, c) => n + Math.abs(pixels[(a.py * W + a.px) * 4 + c]! - pixels[(b.py * W + b.px) * 4 + c]!), 0) > 48;
      const rings = outlines(solid, r).map((loop) => {
        const kept = simplify(loop, loop.flatMap((e, i) => (differs(e, loop[(i + loop.length - 1) % loop.length]!) ? [i] : [])));
        if (thickness > 0) kept.forEach((i, k) => {
          const j = k + 1 < kept.length ? kept[k + 1]! : kept[0]! + loop.length;
          const [from, to, mid] = [loop[i]!, loop[j % loop.length]!, loop[Math.floor((i + j) / 2) % loop.length]!];
          wall(from.x0, from.y0, to.x0, to.y0, mid.px, mid.py);
        });
        const points = (list: readonly Edge[]) => list.map((e): Corner => [e.x0, e.y0]);
        // 洞旁边那个有墨的像素，一定在包着洞的那一圈里
        return { exact: points(loop), fitted: points(kept.map((i) => loop[i]!)), probe: [loop[0]!.px + 0.5, loop[0]!.py + 0.5] as const };
      });
      const tris = fillOutlines(rings);
      for (const [z, order] of [[front, [0, 1, 2]], [-front, [0, 2, 1]]] as const)
        for (let i = 0; i < tris.length; i += 3) {
          for (const k of order) {
            const [x, y] = tris[i + k]!;
            index.push(pos.length / 3);
            corner(x, y, z, x, y);
          }
        }
      continue;
    }
    for (const [dy, edge] of [[-1, 0], [1, 1]] as const)
      for (let y = r.y0; y < r.y1; y++)
        for (let x = r.x0; x < r.x1; ) {
          const open = (k: number) => solid(k, y) && !solid(k, y + dy);
          if (!open(x)) {
            x++;
            continue;
          }
          let end = x + 1;
          while (end < r.x1 && open(end) && colorAt(end, y) === colorAt(x, y)) end++;
          if (dy < 0) wall(end, y + edge, x, y + edge, x, y);
          else wall(x, y + edge, end, y + edge, x, y);
          x = end;
        }
    for (const [dx, edge] of [[-1, 0], [1, 1]] as const)
      for (let x = r.x0; x < r.x1; x++)
        for (let y = r.y0; y < r.y1; ) {
          const open = (k: number) => solid(x, k) && !solid(x + dx, k);
          if (!open(y)) {
            y++;
            continue;
          }
          let end = y + 1;
          while (end < r.y1 && open(end) && colorAt(x, end) === colorAt(x, y)) end++;
          if (dx < 0) wall(x + edge, y, x + edge, end, x, y);
          else wall(x + edge, end, x + edge, y, x, y);
          y = end;
        }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  return g;
}

/** 立体字对象。pixels 会被改成全有或全无；smooth 见 solidGeometry，位图字体的正文不用，保持方正 */
export function solidTextObject(pixels: Uint8Array, W: number, H: number, regions: readonly SolidRegion[], thickness: number, width: number, height: number, owned: THREE.Texture[], smooth = false): TextObject {
  for (let o = 3; o < pixels.length; o += 4) pixels[o] = pixels[o]! >= 128 ? 255 : 0;
  const geometry = solidGeometry(pixels, W, H, regions, thickness, smooth);
  if (smooth) spreadInk(pixels, W, H);
  const tex = makeDataTexture(W, H, pixels);
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  owned.push(tex);
  const material = registerLit(new THREE.MeshBasicMaterial({ map: tex, alphaTest: 0.5 }));
  const object = new THREE.Group();
  object.add(new THREE.Mesh(geometry, material));
  return {
    object,
    width,
    height,
    setOpacity(a) {
      const opacity = Math.min(1, Math.max(0, Number.isFinite(a) ? a : 0));
      material.opacity = opacity;
      // alphaTest 比的是乘过不透明度的 alpha
      material.alphaTest = 0.5 * opacity;
      if (material.transparent !== opacity < 1) {
        material.transparent = opacity < 1;
        material.needsUpdate = true;
      }
    },
  };
}
