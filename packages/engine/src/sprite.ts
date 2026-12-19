// 精灵（docs/02-engine.md 2.8）：贴图四边形，支持九宫格拉伸，用于 GUI 面板。
// 九宫格的边框不随尺寸拉伸，中间和四边默认拉伸；nineSliceFill: 'tile' 时照游戏的界面九宫格精灵平铺四边（中间按 stretch_inner）。
// setSize 只改顶点，不新建对象（update 里可以调用；平铺时块数变多才换一份更大的缓冲）。
import type { SpriteObject, SpriteOptions } from '@allay/template-sdk';
import * as THREE from 'three';
import { displayTexture, textureInfo, type Warn } from './resources';

/** 以逻辑像素计的九宫格：边框，以及整张图的逻辑尺寸（.mcmeta 的 gui.scaling 可能和贴图实际像素不同，高清包是倍数） */
export interface Slice {
  left: number;
  top: number;
  right: number;
  bottom: number;
  logicalWidth: number;
  logicalHeight: number;
}

export function createSprite(texture: THREE.Texture, opts: SpriteOptions | undefined, warn?: Warn): SpriteObject {
  if (!(texture instanceof THREE.Texture)) throw new TypeError('sprite.create() expects a texture from ctx.resources.texture()');
  const info = textureInfo(texture);
  const frameW = info?.frameWidth ?? 16;
  const frameH = info?.frameHeight ?? 16;
  const pixelSize = opts?.pixelSize !== undefined && Number.isFinite(opts.pixelSize) && opts.pixelSize > 0 ? opts.pixelSize : 1;

  let slice: Slice | null = null;
  if (opts?.nineSlice) {
    const [l, t, r, b] = opts.nineSlice.map((v) => Math.max(0, Number(v) || 0)) as [number, number, number, number];
    slice = { left: l, top: t, right: r, bottom: b, logicalWidth: frameW, logicalHeight: frameH };
  } else if (info?.nineSlice) {
    const n = info.nineSlice;
    slice = { ...n.border, logicalWidth: n.width, logicalHeight: n.height };
  }
  const fill = opts?.nineSliceFill;
  if (fill !== undefined && fill !== 'stretch' && fill !== 'tile') throw new RangeError("nineSliceFill must be 'stretch' or 'tile'");
  if (slice && fill === 'tile') {
    const stretchInner = typeof opts?.stretchInner === 'boolean' ? opts.stretchInner : !opts?.nineSlice && info?.nineSlice?.stretchInner === true;
    return createTiledSprite(texture, slice, pixelSize, stretchInner, warn);
  }

  const cols = slice ? 3 : 1;
  const vertexCount = (cols + 1) * (cols + 1);
  const positions = new Float32Array(vertexCount * 3);
  const uvs = new Float32Array(vertexCount * 2);
  const index: number[] = [];
  for (let j = 0; j < cols; j++)
    for (let i = 0; i < cols; i++) {
      const a = j * (cols + 1) + i;
      const b = a + 1;
      const c = a + cols + 2;
      const d = a + cols + 1;
      index.push(a, b, c, a, c, d);
    }
  // UV 的分割线（u 从左到右，v 从下到上）
  const us = slice ? [0, slice.left / slice.logicalWidth, 1 - slice.right / slice.logicalWidth, 1] : [0, 1];
  const vs = slice ? [0, slice.bottom / slice.logicalHeight, 1 - slice.top / slice.logicalHeight, 1] : [0, 1];
  for (let j = 0; j <= cols; j++)
    for (let i = 0; i <= cols; i++) {
      const k = j * (cols + 1) + i;
      uvs[k * 2] = us[i]!;
      uvs[k * 2 + 1] = vs[j]!;
    }
  const geometry = new THREE.BufferGeometry();
  const posAttr = new THREE.BufferAttribute(positions, 3);
  geometry.setAttribute('position', posAttr);
  geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geometry.setIndex(index);
  const material = new THREE.MeshBasicMaterial({ map: displayTexture(texture), transparent: true, depthWrite: false });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;

  const xs = new Float64Array(cols + 1);
  const ys = new Float64Array(cols + 1);
  const setSize = (width: number, height: number) => {
    const w = Math.max(0, Number.isFinite(width) ? width : 0);
    const h = Math.max(0, Number.isFinite(height) ? height : 0);
    xs[0] = -w / 2;
    ys[0] = -h / 2;
    if (slice) {
      // 边框按逻辑像素 × pixelSize；尺寸比两边边框还小时按比例压缩
      const bl = slice.left * pixelSize;
      const br = slice.right * pixelSize;
      const bb = slice.bottom * pixelSize;
      const bt = slice.top * pixelSize;
      const kx = bl + br > w && bl + br > 0 ? w / (bl + br) : 1;
      const ky = bb + bt > h && bb + bt > 0 ? h / (bb + bt) : 1;
      xs[1] = -w / 2 + bl * kx;
      xs[2] = w / 2 - br * kx;
      ys[1] = -h / 2 + bb * ky;
      ys[2] = h / 2 - bt * ky;
    }
    xs[cols] = w / 2;
    ys[cols] = h / 2;
    for (let j = 0; j <= cols; j++)
      for (let i = 0; i <= cols; i++) {
        const k = (j * (cols + 1) + i) * 3;
        positions[k] = xs[i]!;
        positions[k + 1] = ys[j]!;
        positions[k + 2] = 0;
      }
    posAttr.needsUpdate = true;
  };
  setSize((slice?.logicalWidth ?? frameW) * pixelSize, (slice?.logicalHeight ?? frameH) * pixelSize);
  geometry.computeBoundingSphere();

  return {
    object: mesh,
    setSize,
    setOpacity(a) {
      mesh.material.opacity = Math.min(1, Math.max(0, Number.isFinite(a) ? a : 0));
    },
  };
}

/** 平铺的九宫格一个精灵最多这么多块（四边形）；超过时这一尺寸退回拉伸（游戏没有上限，这里防的是 1 像素的边配上很大的尺寸） */
export const MAX_TILE_QUADS = 16384;

/** 一块：设计单位的矩形（y 向上）和它的 UV（v 向上） */
export interface SpriteQuad {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  u0: number;
  v0: number;
  u1: number;
  v1: number;
}

/** 九宫格在某个尺寸下的分割线：X、Y 是设计单位（y 向上），U、V 是对应的贴图坐标；角和边框在尺寸不够时按比例压缩 */
function sliceLines(slice: Slice, pixelSize: number, w: number, h: number): { X: number[]; Y: number[]; U: number[]; V: number[] } {
  const bl = slice.left * pixelSize;
  const br = slice.right * pixelSize;
  const bb = slice.bottom * pixelSize;
  const bt = slice.top * pixelSize;
  const kx = bl + br > w && bl + br > 0 ? w / (bl + br) : 1;
  const ky = bb + bt > h && bb + bt > 0 ? h / (bb + bt) : 1;
  return {
    X: [-w / 2, -w / 2 + bl * kx, w / 2 - br * kx, w / 2],
    Y: [-h / 2, -h / 2 + bb * ky, h / 2 - bt * ky, h / 2],
    U: [0, slice.left / slice.logicalWidth, 1 - slice.right / slice.logicalWidth, 1],
    V: [0, slice.bottom / slice.logicalHeight, 1 - slice.top / slice.logicalHeight, 1],
  };
}

/** 在 [a, b) 上按长度 T 从 a 端开始铺，最后一块截短；回调拿到每块的两端和它占整块的比例 */
function tiles(a: number, b: number, T: number, each: (s0: number, s1: number, frac: number) => void): void {
  if (!(b > a) || !(T > 0)) return;
  const n = tileCount(b - a, T);
  for (let i = 0; i < n; i++) {
    const s0 = a + i * T;
    const s1 = i === n - 1 ? b : a + (i + 1) * T;
    each(s0, s1, (s1 - s0) / T);
  }
}

/** 长度 len 按 T 铺要几块（浮点误差内正好铺满的不多出一块） */
const tileCount = (len: number, T: number): number => (len > 0 && T > 0 ? Math.max(1, Math.ceil(len / T - 1e-9)) : 1);

/**
 * 平铺九宫格在给定尺寸下的块（中心在原点，设计单位）。照游戏的界面九宫格精灵（GuiGraphics 画 nine_slice 的做法，凭公开资料和记忆，
 * 没有反编译核对）：四个角原样；上下边按贴图像素的原大小横向平铺、左右边纵向平铺（横向从左往右、纵向从上往下，最后一块截短）；
 * 中间 stretchInner 时拉伸，否则两个方向都平铺。中间拉伸、且宽正好等于逻辑宽（或高正好等于逻辑高）时，
 * 游戏把中间那一整列（行）当作中间一段拉伸，这里照做。尺寸比两边边框之和还小时角和边框按比例压缩（和拉伸模式一样；游戏是截掉）。
 * 返回 null 表示块数会超过 MAX_TILE_QUADS。
 */
export function tiledSliceQuads(slice: Slice, pixelSize: number, w: number, h: number, stretchInner: boolean): SpriteQuad[] | null {
  const { X, Y, U, V } = sliceLines(slice, pixelSize, w, h);
  // 中间一段的源长度（设计单位），也就是平铺的块长
  const TW = (slice.logicalWidth - slice.left - slice.right) * pixelSize;
  const TH = (slice.logicalHeight - slice.top - slice.bottom) * pixelSize;
  const same = (a: number, b: number) => Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(b));
  const wholeX = stretchInner && same(w, slice.logicalWidth * pixelSize);
  const wholeY = stretchInner && same(h, slice.logicalHeight * pixelSize);
  const quads: SpriteQuad[] = [];
  const push = (x0: number, y0: number, x1: number, y1: number, u0: number, v0: number, u1: number, v1: number) => {
    if (x1 > x0 && y1 > y0) quads.push({ x0, y0, x1, y1, u0, v0, u1, v1 });
  };
  // 第 i 列、第 j 行（j 从下往上）这一格：tileX / tileY 为 true 的方向平铺，否则整格对整段（角原样、拉伸）
  const cell = (i: number, j: number, tileX: boolean, tileY: boolean) => {
    const xs: [number, number, number, number][] = [];
    const ys: [number, number, number, number][] = [];
    if (tileX) tiles(X[i]!, X[i + 1]!, TW, (s0, s1, f) => xs.push([s0, s1, U[i]!, U[i]! + (U[i + 1]! - U[i]!) * f]));
    else xs.push([X[i]!, X[i + 1]!, U[i]!, U[i + 1]!]);
    // 纵向从上往下铺：每块的上端对齐源的上端，截短的是最下面一块（在翻过来的坐标里从上往下量）
    if (tileY) tiles(-Y[j + 1]!, -Y[j]!, TH, (s0, s1, f) => ys.push([-s1, -s0, V[j + 1]! - (V[j + 1]! - V[j]!) * f, V[j + 1]!]));
    else ys.push([Y[j]!, Y[j + 1]!, V[j]!, V[j + 1]!]);
    for (const [y0, y1, v0, v1] of ys) for (const [x0, x1, u0, u1] of xs) push(x0, y0, x1, y1, u0, v0, u1, v1);
  };
  // 先数块数，太多就不铺
  const nx = tileCount(X[2]! - X[1]!, TW);
  const ny = tileCount(Y[2]! - Y[1]!, TH);
  const count = wholeX || wholeY ? 8 + nx + ny : 4 + 2 * nx + 2 * ny + (stretchInner ? 1 : nx * ny);
  if (count > MAX_TILE_QUADS) return null;
  if (wholeX && wholeY) {
    push(X[0]!, Y[0]!, X[3]!, Y[3]!, 0, 0, 1, 1);
  } else if (wholeY) {
    // 高正好：左右两列原样（中间那格纵向是整段），中间整列横向拉伸
    for (let j = 0; j < 3; j++) {
      cell(0, j, false, false);
      cell(2, j, false, false);
    }
    push(X[1]!, Y[0]!, X[2]!, Y[3]!, U[1]!, 0, U[2]!, 1);
  } else if (wholeX) {
    for (let i = 0; i < 3; i++) {
      cell(i, 0, false, false);
      cell(i, 2, false, false);
    }
    push(X[0]!, Y[1]!, X[3]!, Y[2]!, 0, V[1]!, 1, V[2]!);
  } else {
    for (let j = 0; j < 3; j++)
      for (let i = 0; i < 3; i++) {
        const inner = i === 1 && j === 1;
        cell(i, j, i === 1 && !(inner && stretchInner), j === 1 && !(inner && stretchInner));
      }
  }
  return quads;
}

/** 四边和中间都拉伸的 9 块（和默认模式同样的分割），平铺块数超限时用 */
function stretchedQuads(slice: Slice, pixelSize: number, w: number, h: number): SpriteQuad[] {
  const { X, Y, U, V } = sliceLines(slice, pixelSize, w, h);
  const out: SpriteQuad[] = [];
  for (let j = 0; j < 3; j++)
    for (let i = 0; i < 3; i++)
      if (X[i + 1]! > X[i]! && Y[j + 1]! > Y[j]!) out.push({ x0: X[i]!, y0: Y[j]!, x1: X[i + 1]!, y1: Y[j + 1]!, u0: U[i]!, v0: V[j]!, u1: U[i + 1]!, v1: V[j + 1]! });
  return out;
}

/** 九宫格平铺模式的精灵：块数随尺寸变，缓冲不够时换一份两倍大的，其余时候只改顶点 */
function createTiledSprite(texture: THREE.Texture, slice: Slice, pixelSize: number, stretchInner: boolean, warn: Warn | undefined): SpriteObject {
  const geometry = new THREE.BufferGeometry();
  const material = new THREE.MeshBasicMaterial({ map: displayTexture(texture), transparent: true, depthWrite: false });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  let capacity = 0;
  let positions = new Float32Array(0);
  let uvs = new Float32Array(0);
  let posAttr = new THREE.BufferAttribute(positions, 3);
  let uvAttr = new THREE.BufferAttribute(uvs, 2);
  let warned = false;

  const reserve = (n: number) => {
    if (n <= capacity) return;
    capacity = Math.max(16, capacity);
    while (capacity < n) capacity *= 2;
    positions = new Float32Array(capacity * 4 * 3);
    uvs = new Float32Array(capacity * 4 * 2);
    const index = new Uint32Array(capacity * 6);
    for (let q = 0; q < capacity; q++) index.set([q * 4, q * 4 + 1, q * 4 + 2, q * 4, q * 4 + 2, q * 4 + 3], q * 6);
    // 换缓冲要先放掉旧的显存
    geometry.dispose();
    posAttr = new THREE.BufferAttribute(positions, 3);
    uvAttr = new THREE.BufferAttribute(uvs, 2);
    geometry.setAttribute('position', posAttr);
    geometry.setAttribute('uv', uvAttr);
    geometry.setIndex(new THREE.BufferAttribute(index, 1));
  };

  const setSize = (width: number, height: number) => {
    const w = Math.max(0, Number.isFinite(width) ? width : 0);
    const h = Math.max(0, Number.isFinite(height) ? height : 0);
    let quads = tiledSliceQuads(slice, pixelSize, w, h, stretchInner);
    if (!quads) {
      if (!warned && warn) warn(`sprite: tiling this nine-slice at ${Math.round(w)}x${Math.round(h)} needs more than ${MAX_TILE_QUADS} tiles; stretched instead`);
      warned = true;
      quads = stretchedQuads(slice, pixelSize, w, h);
    }
    reserve(quads.length);
    quads.forEach((q, n) => {
      positions.set([q.x0, q.y0, 0, q.x1, q.y0, 0, q.x1, q.y1, 0, q.x0, q.y1, 0], n * 12);
      uvs.set([q.u0, q.v0, q.u1, q.v0, q.u1, q.v1, q.u0, q.v1], n * 8);
    });
    geometry.setDrawRange(0, quads.length * 6);
    posAttr.needsUpdate = true;
    uvAttr.needsUpdate = true;
  };
  setSize(slice.logicalWidth * pixelSize, slice.logicalHeight * pixelSize);

  return {
    object: mesh,
    setSize,
    setOpacity(a) {
      mesh.material.opacity = Math.min(1, Math.max(0, Number.isFinite(a) ? a : 0));
    },
  };
}
