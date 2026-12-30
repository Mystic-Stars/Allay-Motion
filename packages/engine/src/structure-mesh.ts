// 结构的网格（docs/structures.md 5.4、5.5、5.8）：StructureData + 烘焙好的方块（@allay/assets 的 bakeBlockStates）→ 一个 Group。
//
// 分两步：
// 1. planStructureMesh（纯计算，不碰 Three，单元测试直接测）：逐格挑变体、按邻居剔除面、按（贴图、渲染类型）分组填顶点。
// 2. buildStructureObject：建 BufferGeometry 和材质；不同的静态贴图超过 64 种时拼图集（5.8）；半透明组每次渲染前按相机距离排序。
//
// 确定性（硬性规则 2）：遍历顺序固定（y、z、x），变体按坐标哈希挑，半透明面按距离排序、距离相同按面序号；只取决于输入和相机。
import { BIOME_CLIMATES, biomePreset, biomeSize, terrainTint, PLACEHOLDER_TEXTURE, FACES, positionHash, pickWeighted, type BiomeGrid, type BakedBlock, type BakedQuad, type Face } from '@allay/assets';
import * as THREE from 'three';
import { lineIdOf } from './look-lines';
import { FACE_SHADE, makeMaterial } from './blocks';
import { registerLit } from './lighting';
import { markPaintable } from './paint';
import { textureInfo, type TextureInfo } from './resources';

export type RenderClass = 'opaque' | 'cutout' | 'translucent';

/** 一个结构网格最多多少个三角形、多少次绘制调用（5.8） */
export const MAX_STRUCTURE_TRIANGLES = 2_000_000;
export const MAX_STRUCTURE_DRAW_CALLS = 256;
/** 不同的静态贴图超过这么多种时拼图集 */
export const ATLAS_THRESHOLD = 64;
/** 半透明材质丢掉的 alpha（只丢全透明的像素） */
export const TRANSLUCENT_DISCARD = 1 / 255;
export const ATLAS_SIZE = 2048;

export class StructureBudgetError extends RangeError {
  override name = 'StructureBudgetError';
  constructor(message: string, readonly kind: 'triangles' | 'drawCalls', readonly limit: number) {
    super(message);
  }
}

export interface StructureGrid {
  size: readonly [number, number, number];
  palette: readonly string[];
  blocks: ArrayLike<number>;
  biomes?: BiomeGrid;
}

export interface PlanOptions {
  /** 面明暗（默认 true） */
  shading?: boolean;
  /** 再隐藏这些方块名 */
  hide?: readonly string[];
  /** 剖开看：不按邻居剔除面（逐方块藏起一部分时露出里面的面） */
  keepInterior?: boolean;
  /**
   * 只规划这一块格子（结构编辑器按 16³ 分块增量重建，docs/structures.md 13.3）：min 含、max 不含。
   * 邻居照样从整个结构里查，所以分块边上的面剔除和整体规划一样
   */
  region?: { min: readonly [number, number, number]; max: readonly [number, number, number] };
  /** 某张贴图按什么渲染类型画（引擎按贴图透明度判断，5.5） */
  renderOf(texture: string): RenderClass;
  maxTriangles?: number;
  /** 某些格子自己的烘焙结果，代替调色板那一项（带方块实体数据的旗帜、陶罐：blockEntityCells） */
  cells?: ReadonlyMap<number, BakedBlock>;
  /** 方块状态的发光等级（0–15）；给了时规划里带逐顶点的发光（带灯光的合成用），面自己写的 light 更亮时用它 */
  luminanceOf?(state: string): number;
}

/** 一组面（同一张贴图、同一种渲染类型）的顶点 */
export interface PlanGroup {
  texture: string;
  render: RenderClass;
  /** 每个顶点 3 个 */
  positions: Float32Array;
  uvs: Float32Array;
  /** 每个顶点 3 个（线性空间的面明暗 × 着色） */
  colors: Float32Array;
  /** 已经乘进 colors 的各面明暗，每个顶点一个。光影包自己算光照时要除掉 */
  shades: Float32Array;
  /** 每个顶点 1 个：方块序号（StructureMesh.setBlock 用，6.2） */
  blockIds: Float32Array;
  /** 每个顶点 1 个：发光等级 ÷ 15。只在 PlanOptions.luminanceOf 给了时有 */
  luminance?: Float32Array;
  quadCount: number;
}

export interface StructurePlan {
  groups: PlanGroup[];
  triangles: number;
  /** 画出来的方块数（不含空气、隐藏和一个面都没剩的） */
  blockCount: number;
  /** 方块序号 → 网格下标 (y·Z + z)·X + x */
  blockCells: Uint32Array;
}

const OPPOSITE: Record<Face, Face> = { up: 'down', down: 'up', north: 'south', south: 'north', east: 'west', west: 'east' };
const STEP: Record<Face, readonly [number, number, number]> = { up: [0, 1, 0], down: [0, -1, 0], north: [0, 0, -1], south: [0, 0, 1], east: [1, 0, 0], west: [-1, 0, 0] };
const FLUID_TEXTURE_RE = /^minecraft:block\/(water|lava)_(still|flow)$/;

function srgbToLinear(c: number): number {
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

/** 可增长的 Float32Array */
class Floats {
  data: Float32Array;
  length = 0;
  constructor(capacity = 256) {
    this.data = new Float32Array(capacity);
  }
  push(...v: number[]): void {
    if (this.length + v.length > this.data.length) {
      const next = new Float32Array(Math.max(this.data.length * 2, this.length + v.length));
      next.set(this.data.subarray(0, this.length));
      this.data = next;
    }
    for (const x of v) this.data[this.length++] = x;
  }
  done(): Float32Array {
    return this.data.slice(0, this.length);
  }
}

interface Builder {
  texture: string;
  render: RenderClass;
  pos: Floats;
  uv: Floats;
  col: Floats;
  ids: Floats;
  shade: Floats;
  lum: Floats | null;
  quads: number;
}

/** 方块的有效信息：按贴图的渲染类型修正完整面（5.4：只有全不透明的面才能挡住邻居） */
interface Effective {
  baked: BakedBlock;
  fullFaces: number;
  /** 有非 opaque 的面：和同名邻居之间的面剔掉 */
  selfCull: boolean;
  hidden: boolean;
}

function quadRender(q: BakedQuad, block: BakedBlock, renderOf: (t: string) => RenderClass): RenderClass {
  if (q.translucent) return 'translucent';
  if (block.render) return block.render === 'opaque' ? renderOf(q.texture) : block.render;
  return renderOf(q.texture);
}

/** 预检和建网格用同一套选变体、剔除邻面和计数规则。预检不分配顶点，也不把方块号存下来。 */
function visitStructureFaces(
  grid: StructureGrid,
  baked: readonly (BakedBlock | null)[],
  opts: PlanOptions,
  face: (q: BakedQuad, render: RenderClass, x: number, y: number, z: number, id: number, paletteIndex: number) => void,
  block?: (index: number) => void,
): number {
  const [X, Y, Z] = grid.size;
  const hide = new Set(opts.hide ?? []);
  const maxTri = opts.maxTriangles ?? MAX_STRUCTURE_TRIANGLES;
  const effective = (b: BakedBlock | null): Effective | null => {
    if (!b) return null;
    let full = b.fullFaces;
    let selfCull = false;
    for (const part of b.parts)
      for (const c of part.choices)
        for (const q of c.quads) {
          const r = quadRender(q, b, opts.renderOf);
          if (r !== 'opaque') {
            selfCull = true;
            if (q.cull) full &= ~(1 << FACES.indexOf(q.cull));
          }
        }
    return { baked: b, fullFaces: full, selfCull, hidden: hide.has(b.name) || b.parts.length === 0 };
  };
  const eff = baked.map(effective);
  const cellEff = new Map<number, Effective | null>();
  const shared = new Map<BakedBlock, Effective | null>();
  for (const [cell, b] of opts.cells ?? []) {
    if (!shared.has(b)) shared.set(b, effective(b));
    cellEff.set(cell, shared.get(b)!);
  }
  let drawn = 0;
  let triangles = 0;
  const at = (x: number, y: number, z: number): Effective | null => {
    if (x < 0 || y < 0 || z < 0 || x >= X || y >= Y || z >= Z) return null;
    const cell = (y * Z + z) * X + x;
    const p = grid.blocks[cell]!;
    return p === 0 ? null : ((cellEff.size > 0 ? cellEff.get(cell) : undefined) ?? eff[p] ?? null);
  };

  const lo = opts.region ? opts.region.min.map((v) => Math.max(0, Math.floor(v))) : [0, 0, 0];
  const hi = opts.region ? [Math.min(X, Math.ceil(opts.region.max[0])), Math.min(Y, Math.ceil(opts.region.max[1])), Math.min(Z, Math.ceil(opts.region.max[2]))] : [X, Y, Z];
  for (let y = lo[1]!; y < hi[1]!; y++)
    for (let z = lo[2]!; z < hi[2]!; z++)
      for (let x = lo[0]!; x < hi[0]!; x++) {
        const cell = (y * Z + z) * X + x;
        const p = grid.blocks[cell]!;
        if (p === 0) continue;
        const e = (cellEff.size > 0 ? cellEff.get(cell) : undefined) ?? eff[p];
        if (!e || e.hidden) continue;
        const id = drawn;
        let drew = false;
        e.baked.parts.forEach((part, pi) => {
          const choice = part.choices.length === 1 ? part.choices[0]! : part.choices[pickWeighted(part.choices.map((c) => c.weight), positionHash(x, y, z, p * 31 + pi))]!;
          for (const q of choice.quads) {
            if (q.cull && !opts.keepInterior) {
              const [dx, dy, dz] = STEP[q.cull];
              const n = at(x + dx, y + dy, z + dz);
              if (n && !n.hidden) {
                if (n.fullFaces & (1 << FACES.indexOf(OPPOSITE[q.cull]))) continue;
                if (e.selfCull && n.baked.name === e.baked.name) continue;
                const fluid = FLUID_TEXTURE_RE.exec(q.texture);
                if (fluid && n.baked.fluid === fluid[1]) continue;
              }
            }
            triangles += 2;
            if (triangles > maxTri) throw new StructureBudgetError(`structure mesh exceeds ${maxTri} triangles`, 'triangles', maxTri);
            face(q, quadRender(q, e.baked, opts.renderOf), x, y, z, id, p);
            drew = true;
          }
        });
        if (drew) {
          drawn++;
          block?.(cell);
        }
      }
  return triangles;
}

/** 第一步：纯计算的网格规划 */
export function planStructureMesh(grid: StructureGrid, baked: readonly (BakedBlock | null)[], opts: PlanOptions): StructurePlan {
  const shading = opts.shading !== false;
  const glow = opts.luminanceOf ? grid.palette.map((s) => opts.luminanceOf!(s) / 15) : null;
  const biomes = grid.biomes;
  const colors = biomes?.palette.map((name) => BIOME_CLIMATES[biomePreset(name) ?? 'plains'].colors);
  const [bx, , bz] = biomes ? biomeSize(grid.size, biomes.offset) : [0, 0, 0];
  const groups = new Map<string, Builder>();
  const blockCells: number[] = [];
  const triangles = visitStructureFaces(grid, baked, opts, (q, render, x, y, z, id, p) => {
    const key = `${render}|${q.texture}`;
    let g = groups.get(key);
    if (!g) {
      g = { texture: q.texture, render, pos: new Floats(), uv: new Floats(), col: new Floats(), shade: new Floats(64), ids: new Floats(64), lum: glow ? new Floats(64) : null, quads: 0 };
      groups.set(key, g);
    }
    const k = q.shade && shading ? FACE_SHADE[q.dir] : 1;
    let t: readonly number[] = q.tint ?? [1, 1, 1];
    if (q.tint && biomes && colors) {
      const kind = terrainTint(q.tint);
      if (kind) {
        const [ox, oy, oz] = biomes.offset;
        const i = (((y + oy) >> 2) * bz + ((z + oz) >> 2)) * bx + ((x + ox) >> 2);
        t = colors[biomes.cells[i]! - 1]?.[kind] ?? t;
      }
    }
    const c = [srgbToLinear(k * t[0]!), srgbToLinear(k * t[1]!), srgbToLinear(k * t[2]!)];
    for (let i = 0; i < 4; i++) {
      g.pos.push(x + q.pos[i * 3]!, y + q.pos[i * 3 + 1]!, z + q.pos[i * 3 + 2]!);
      g.uv.push(q.uv[i * 2]!, q.uv[i * 2 + 1]!);
      g.col.push(c[0]!, c[1]!, c[2]!);
      g.shade.push(k);
      g.ids.push(id);
      g.lum?.push(Math.max(glow![p]!, (q.light ?? 0) / 15));
    }
    g.quads++;
  }, (cell) => blockCells.push(cell));

  // 组的顺序固定：渲染类型（不透明、镂空、半透明），再按贴图 ID
  const order: Record<RenderClass, number> = { opaque: 0, cutout: 1, translucent: 2 };
  const list = [...groups.values()].sort((a, b) => order[a.render] - order[b.render] || (a.texture < b.texture ? -1 : a.texture > b.texture ? 1 : 0));
  return {
    groups: list.map((g) => ({ texture: g.texture, render: g.render, positions: g.pos.done(), uvs: g.uv.done(), colors: g.col.done(), shades: g.shade.done(), blockIds: g.ids.done(), ...(g.lum ? { luminance: g.lum.done() } : {}), quadCount: g.quads })),
    triangles,
    blockCount: blockCells.length,
    blockCells: Uint32Array.from(blockCells),
  };
}

// ---- 渲染类型推断（5.5） ----

const renderCache = new WeakMap<TextureInfo, RenderClass>();

/** 按贴图（第一帧）的 alpha：全 255 是 opaque，只有 0 和 255 是 cutout，有中间值是 translucent */
export function inferRenderClass(info: Pick<TextureInfo, 'pixels' | 'width' | 'frameWidth' | 'frameHeight'>): RenderClass {
  let hasZero = false;
  for (let y = 0; y < info.frameHeight; y++)
    for (let x = 0; x < info.frameWidth; x++) {
      const a = info.pixels[(y * info.width + x) * 4 + 3]!;
      if (a === 255) continue;
      if (a === 0) hasZero = true;
      else return 'translucent';
    }
  return hasZero ? 'cutout' : 'opaque';
}

export function textureRenderClass(tex: THREE.Texture): RenderClass {
  const info = textureInfo(tex);
  if (!info) return 'opaque';
  let r = renderCache.get(info);
  if (!r) {
    r = inferRenderClass(info);
    renderCache.set(info, r);
  }
  return r;
}

// ---- 图集（5.8） ----

export interface AtlasSlot {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * 货架式排布：按高度从大到小、ID 排序（确定），每张四周留 1 像素的边（边上复制贴图的边缘像素，防止 mipmap 串色）。
 * 放不下的不在结果里（单独成组）
 */
export function packAtlas(items: readonly { id: string; w: number; h: number }[], size = ATLAS_SIZE): Map<string, AtlasSlot> {
  const sorted = [...items].sort((a, b) => b.h - a.h || b.w - a.w || (a.id < b.id ? -1 : 1));
  const out = new Map<string, AtlasSlot>();
  let x = 0;
  let y = 0;
  let shelf = 0;
  for (const it of sorted) {
    const w = it.w + 2;
    const h = it.h + 2;
    if (w > size || h > size) continue;
    if (x + w > size) {
      x = 0;
      y += shelf;
      shelf = 0;
    }
    if (y + h > size) continue;
    out.set(it.id, { x: x + 1, y: y + 1, w: it.w, h: it.h });
    x += w;
    shelf = Math.max(shelf, h);
  }
  return out;
}

function buildAtlasTexture(slots: Map<string, AtlasSlot>, infos: Map<string, TextureInfo>, size: number): THREE.DataTexture {
  const px = new Uint8Array(size * size * 4);
  for (const [id, s] of slots) {
    const info = infos.get(id)!;
    writeAtlasSlot(px, size, s, info.pixels, info.width);
  }
  return atlasTexture(px, size);
}

/** 把一张贴图（第一行是顶部）写进图集的一格，四周多写一圈边上的像素。图集第一行是底部，和 makeDataTexture 的约定一致 */
export function writeAtlasSlot(atlas: Uint8Array, size: number, s: AtlasSlot, pixels: Uint8Array, width: number): void {
  for (let yy = -1; yy <= s.h; yy++)
    for (let xx = -1; xx <= s.w; xx++) {
      const src = (Math.min(s.h - 1, Math.max(0, yy)) * width + Math.min(s.w - 1, Math.max(0, xx))) * 4;
      const dst = ((size - 1 - (s.y + yy)) * size + (s.x + xx)) * 4;
      for (let c = 0; c < 4; c++) atlas[dst + c] = pixels[src + c]!;
    }
}

export function atlasTexture(px: Uint8Array, size: number): THREE.DataTexture {
  const tex = new THREE.DataTexture(px as Uint8Array<ArrayBuffer>, size, size, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.flipY = false;
  tex.needsUpdate = true;
  return tex;
}

// ---- 第二步：Three 对象 ----

export interface StructureObject {
  object: THREE.Group;
  drawCalls: number;
  atlas: boolean;
  dispose(): void;
}

function geometryOf(groups: readonly PlanGroup[], uvMap?: (g: PlanGroup, u: number, v: number) => [number, number]): THREE.BufferGeometry {
  let quads = 0;
  for (const g of groups) quads += g.quadCount;
  const pos = new Float32Array(quads * 12);
  const uv = new Float32Array(quads * 8);
  const col = new Float32Array(quads * 12);
  const shades = new Float32Array(quads * 4);
  const ids = new Float32Array(quads * 4);
  const lines = new Uint16Array(quads * 4);
  const lum = groups.some((g) => g.luminance) ? new Float32Array(quads * 4) : null;
  let o = 0;
  for (const g of groups) {
    pos.set(g.positions, o * 3);
    col.set(g.colors, o * 3);
    shades.set(g.shades, o);
    ids.set(g.blockIds, o);
    if (lum && g.luminance) lum.set(g.luminance, o);
    // 描边的材质编号；叠在侧面上的一层（草方块）不参与
    lines.fill(g.texture.endsWith('_overlay') ? 0 : lineIdOf(g.texture), o, o + g.quadCount * 4);
    for (let i = 0; i < g.quadCount * 4; i++) {
      const u = g.uvs[i * 2]!;
      const v = g.uvs[i * 2 + 1]!;
      const [uu, vv] = uvMap ? uvMap(g, u, v) : [u, v];
      uv[(o + i) * 2] = uu;
      uv[(o + i) * 2 + 1] = vv;
    }
    o += g.quadCount * 4;
  }
  const index = new Uint32Array(quads * 6);
  for (let q = 0; q < quads; q++) index.set([q * 4, q * 4 + 1, q * 4 + 2, q * 4, q * 4 + 2, q * 4 + 3], q * 6);
  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geom.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geom.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geom.setAttribute('blockId', new THREE.BufferAttribute(ids, 1));
  geom.setAttribute('lineId', new THREE.BufferAttribute(lines, 1));
  if (lum) geom.setAttribute('luminance', new THREE.BufferAttribute(lum, 1));
  geom.setIndex(new THREE.BufferAttribute(index, 1));
  geom.computeBoundingSphere();
  geom.userData.faceShade = shades;
  return geom;
}

const RAY_QUADS = 512;
/** 大结构的射线求交：先按每 512 个面的包围盒筛掉绝大部分。一笔要求几百个点，逐面算会卡住 */
function chunkedRaycast(mesh: THREE.Mesh): void {
  const geom = mesh.geometry;
  const pos = geom.getAttribute('position') as THREE.BufferAttribute;
  const quads = pos.count / 4;
  if (quads <= RAY_QUADS) return;
  let boxes: THREE.Box3[] | null = null;
  const local = new THREE.Ray();
  const inverse = new THREE.Matrix4();
  mesh.raycast = (raycaster, hits) => {
    boxes ??= Array.from({ length: Math.ceil(quads / RAY_QUADS) }, (_, i) => new THREE.Box3().setFromArray((pos.array as Float32Array).subarray(i * RAY_QUADS * 12, (i + 1) * RAY_QUADS * 12)));
    local.copy(raycaster.ray).applyMatrix4(inverse.copy(mesh.matrixWorld).invert());
    const { start, count } = geom.drawRange;
    for (const [i, box] of boxes.entries())
      if (local.intersectsBox(box)) {
        geom.setDrawRange(i * RAY_QUADS * 6, RAY_QUADS * 6);
        THREE.Mesh.prototype.raycast.call(mesh, raycaster, hits);
      }
    geom.setDrawRange(start, count);
  };
}

/** 半透明面每次渲染前按相机距离从远到近排（距离相同按面序号） */
export function sortTranslucent(mesh: THREE.Mesh): void {
  const geom = mesh.geometry;
  const pos = geom.getAttribute('position') as THREE.BufferAttribute;
  const quads = pos.count / 4;
  const centers = new Float32Array(quads * 3);
  for (let q = 0; q < quads; q++)
    for (let a = 0; a < 3; a++) {
      let s = 0;
      for (let i = 0; i < 4; i++) s += (pos.array as Float32Array)[(q * 4 + i) * 3 + a]!;
      centers[q * 3 + a] = s / 4;
    }
  const order = new Uint32Array(quads);
  const dist = new Float64Array(quads);
  const local = new THREE.Vector3();
  const inverse = new THREE.Matrix4();
  let lastKey = '';
  mesh.onBeforeRender = (_renderer, _scene, camera) => {
    // 画阴影贴图时不混合，顺序无所谓（lighting.ts）
    if (camera.userData.shadowPass === true) return;
    inverse.copy(mesh.matrixWorld).invert();
    local.setFromMatrixPosition(camera.matrixWorld).applyMatrix4(inverse);
    const key = `${local.x},${local.y},${local.z}`;
    if (key === lastKey) return;
    lastKey = key;
    for (let q = 0; q < quads; q++) {
      order[q] = q;
      const dx = centers[q * 3]! - local.x;
      const dy = centers[q * 3 + 1]! - local.y;
      const dz = centers[q * 3 + 2]! - local.z;
      dist[q] = dx * dx + dy * dy + dz * dz;
    }
    order.sort((a, b) => dist[b]! - dist[a]! || a - b);
    const index = geom.getIndex()!;
    const arr = index.array as Uint32Array;
    for (let i = 0; i < quads; i++) {
      const q = order[i]!;
      arr.set([q * 4, q * 4 + 1, q * 4 + 2, q * 4, q * 4 + 2, q * 4 + 3], i * 6);
    }
    index.needsUpdate = true;
  };
}

type FaceGroup = Pick<PlanGroup, 'texture' | 'render' | 'quadCount'>;

/** 先排图集，再决定绘制次数。超限时连图集像素也不必分配。 */
function drawLayout<T extends FaceGroup>(groups: readonly T[], textures: ReadonlyMap<string, THREE.Texture>) {
  // 哪些贴图能进图集：静态（没有动画）、有像素
  const staticInfos = new Map<string, TextureInfo>();
  for (const g of groups) {
    const tex = textures.get(g.texture);
    const info = tex ? textureInfo(tex) : null;
    if (info && !info.animation && !info.missing) staticInfos.set(g.texture, info);
  }
  let slots = new Map<string, AtlasSlot>();
  if (staticInfos.size > ATLAS_THRESHOLD) {
    slots = packAtlas([...staticInfos].map(([id, i]) => ({ id, w: i.frameWidth, h: i.frameHeight })));
  }
  const atlasGroups = new Map<RenderClass, T[]>();
  const single: T[] = [];
  for (const g of groups) {
    if (slots.has(g.texture)) {
      let l = atlasGroups.get(g.render);
      if (!l) atlasGroups.set(g.render, (l = []));
      l.push(g);
    } else single.push(g);
  }
  const drawCalls = atlasGroups.size + single.length;
  if (drawCalls > MAX_STRUCTURE_DRAW_CALLS) throw new StructureBudgetError(`structure mesh needs ${drawCalls} draw calls (max ${MAX_STRUCTURE_DRAW_CALLS})`, 'drawCalls', MAX_STRUCTURE_DRAW_CALLS);
  return { staticInfos, slots, atlasGroups, single, drawCalls };
}

/** 只数面和绘制次数。超过上限立即停，不给很大的结构做无意义的精确统计。 */
export function measureStructureMesh(grid: StructureGrid, baked: readonly (BakedBlock | null)[], opts: PlanOptions, textures: ReadonlyMap<string, THREE.Texture>) {
  const groups = new Map<string, FaceGroup>();
  let sortedFaces = 0;
  const triangles = visitStructureFaces(grid, baked, opts, (q, render) => {
    const key = `${render}|${q.texture}`;
    const group = groups.get(key);
    if (group) group.quadCount++;
    else groups.set(key, { texture: q.texture, render, quadCount: 1 });
    if (render === 'translucent') sortedFaces++;
  });
  const { drawCalls, atlasGroups, single } = drawLayout([...groups.values()], textures);
  const sortedDraws = Number(atlasGroups.has('translucent')) + single.filter((g) => g.render === 'translucent').length;
  return { triangles, drawCalls, sortedFaces, sortedDraws };
}

/**
 * 第二步：按规划建 Three 对象。textures 是规划里每张贴图对应的引擎贴图（已经过 EngineResources.texture）。
 * 原点在结构的最小角，1 格 = 1 单位
 */
export function buildStructureObject(plan: StructurePlan, textures: ReadonlyMap<string, THREE.Texture>): StructureObject {
  const group = new THREE.Group();
  const disposables: { dispose(): void }[] = [];
  const { staticInfos, slots, atlasGroups, single, drawCalls } = drawLayout(plan.groups, textures);
  const atlasTex = slots.size > 0 ? buildAtlasTexture(slots, staticInfos, ATLAS_SIZE) : null;
  if (atlasTex) disposables.push(atlasTex);
  // 占位图、现排的告示牌文字不是素材里的贴图，不能画
  const own = (id: string) => id !== PLACEHOLDER_TEXTURE && !id.startsWith('allay:generated/');
  const addMesh = (geom: THREE.BufferGeometry, map: THREE.Texture, render: RenderClass, paint: string | Readonly<Record<string, AtlasSlot>>) => {
    const material = makeMaterial(map, render, false, false);
    if (typeof paint !== 'string' || own(paint)) markPaintable(material, paint);
    // 半透明的面写深度：全透明的像素要丢掉，不然它挡住后画的、离得更远的面（旗帜的图案层按贴图 ID 分组画，
    // 后一层的透明处会盖掉前一层）。游戏的半透明着色器同样丢掉 alpha 很低的像素
    if (render === 'translucent') material.alphaTest = TRANSLUCENT_DISCARD;
    registerLit(material, { kind: 'surface', tiles: true, ...(geom.hasAttribute('luminance') ? { luminance: true } : {}) });
    const mesh = new THREE.Mesh(geom, material);
    // 同一个结构里组的绘制顺序固定（renderOrder 按加入的顺序），透明队列不靠包围球排
    mesh.renderOrder = group.children.length;
    if (render === 'translucent') sortTranslucent(mesh);
    else chunkedRaycast(mesh);
    group.add(mesh);
    disposables.push(geom, material);
  };
  for (const render of ['opaque', 'cutout', 'translucent'] as const) {
    const list = atlasGroups.get(render);
    if (!list || !atlasTex) continue;
    addMesh(
      geometryOf(list, (g, u, v) => {
        const s = slots.get(g.texture)!;
        // 贴图里 v 向上；图集的第一行是顶部、翻转后上传，所以槽位 y 从顶往下数
        return [(s.x + u * s.w) / ATLAS_SIZE, 1 - (s.y + (1 - v) * s.h) / ATLAS_SIZE];
      }),
      atlasTex,
      render,
      Object.fromEntries(list.filter((g) => own(g.texture)).map((g) => [g.texture, slots.get(g.texture)!])),
    );
  }
  for (const g of single) addMesh(geometryOf([g]), textures.get(g.texture)!, g.render, g.texture);
  return {
    object: group,
    drawCalls,
    atlas: atlasTex !== null,
    dispose() {
      for (const d of disposables) d.dispose();
    },
  };
}
