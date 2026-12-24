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

/** pixels 是 W × H 的 RGBA，第一行是顶部，alpha 只有 0 和 255。纯函数 */
export function solidGeometry(pixels: Uint8Array, W: number, H: number, regions: readonly SolidRegion[], thickness: number): THREE.BufferGeometry {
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
    face(r.x0, r.x1, front);
    face(r.x1, r.x0, -front);
    if (thickness <= 0) continue;
    // 侧壁整面取它那个像素中心的颜色。a → b 是从外面看过去的左下到右下
    const wall = (ax: number, ay: number, bx: number, by: number, x: number, y: number) => {
      corner(ax, ay, -front, x + 0.5, y + 0.5);
      corner(bx, by, -front, x + 0.5, y + 0.5);
      corner(bx, by, front, x + 0.5, y + 0.5);
      corner(ax, ay, front, x + 0.5, y + 0.5);
      close();
    };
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

/** 立体字对象。pixels 会被改成全有或全无 */
export function solidTextObject(pixels: Uint8Array, W: number, H: number, regions: readonly SolidRegion[], thickness: number, width: number, height: number, owned: THREE.Texture[]): TextObject {
  for (let o = 3; o < pixels.length; o += 4) pixels[o] = pixels[o]! >= 128 ? 255 : 0;
  const tex = makeDataTexture(W, H, pixels);
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  owned.push(tex);
  const material = registerLit(new THREE.MeshBasicMaterial({ map: tex, alphaTest: 0.5 }));
  const object = new THREE.Group();
  object.add(new THREE.Mesh(solidGeometry(pixels, W, H, regions, thickness), material));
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
