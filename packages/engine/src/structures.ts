// ctx.resources.structure()（docs/structures.md 6.2）：宿主给的 StructureData + 烘焙好的方块 → StructureHandle。
// 网格的规划和建对象在 structure-mesh.ts；这里负责取贴图、按贴图推断渲染类型、逐方块的变换（setBlock）。
//
// 逐方块变换：一张 RGBA32F 的数据贴图，每个方块两个像素：(dx, dy, dz, scale)、(cx, cy, cz, opacity)，
// 顶点着色器按顶点的 blockId 取（texelFetch）。不透明度 < 1 用有序抖动丢片元（4×4 Bayer，阈值按屏幕像素和方块序号定，确定），
// 不改成半透明混合，整个结构不用排序。没调过 setBlock / setOpacity 的网格不建这张贴图（零开销）。
import { litKindOf, originalCompile, registerLit, registerPartOpacities, STRUCTURE_FADE_LINE } from './lighting';
import { layerOf, markLayer } from './shaders/scene';
import { blockLuminance, missingBlockModel, PLACEHOLDER_TEXTURE, structureFromGrid, type BakedBlock } from '@allay/assets';
import { BuildStructureOptionsSchema, MovableCellsSchema, StructureInputSchema, type SetupContext, type StructureHandle, type StructureMesh, type StructureOptions } from '@allay/template-sdk';
import { prepareStructure, type LoadedStructure, type PlannedStructure } from './structure-payload';
import * as THREE from 'three';
import { EngineResources, type ResolveResource, type Warn } from './resources';
import { buildStructureObject, MAX_STRUCTURE_TRIANGLES, measureStructureMesh, planStructureMesh, StructureBudgetError, textureRenderClass } from './structure-mesh';
import { createObjectCopies, MAX_COPIED_DRAWS, MAX_COPIED_SORTED_FACES, MAX_COPIED_TRIANGLES } from './object-copies';
import { markBlocks } from './paint';
import { blockEntityItemCells } from './block-entity-items';
import { withSignText } from './sign-text';
import { buildCells, planMovable, resolveMovable, texturesOf } from './structure-cells';

/** 文字贴图 ID 用的短键（结构 ID 和选项的 FNV-1a） */
function keyHash(key: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 0x01000193) >>> 0;
  return h.toString(16).padStart(8, '0');
}

const BAYER4 = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

/** 给结构材质加逐方块变换的着色器修补（在方块材质原来的修补之后） */
function patchStructureMaterial(base: THREE.Material, xform: THREE.DataTexture, width: number, opacity: { value: number }): THREE.Material {
  const m = base.clone() as THREE.MeshBasicMaterial;
  const { compile: prev, key } = originalCompile(base);
  m.onBeforeCompile = (shader, renderer) => {
    prev.call(m, shader, renderer);
    shader.uniforms.uBlockXform = { value: xform };
    shader.uniforms.uStructOpacity = opacity;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
attribute float blockId;
uniform highp sampler2D uBlockXform;
flat varying float vBlockOpacity;
flat varying float vBlockId;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
{
  int bi = int(blockId + 0.5) * 2;
  vec4 a = texelFetch(uBlockXform, ivec2(bi % ${width}, bi / ${width}), 0);
  vec4 b = texelFetch(uBlockXform, ivec2((bi + 1) % ${width}, (bi + 1) / ${width}), 0);
  transformed = (transformed - b.xyz) * a.w + b.xyz + a.xyz;
  vBlockOpacity = b.w;
  vBlockId = blockId;
}`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform float uStructOpacity;
flat varying float vBlockOpacity;
flat varying float vBlockId;
const float BAYER4[16] = float[16](${BAYER4.map((v) => `${v}.0`).join(', ')});`,
      )
      .replace(
        '#include <alphatest_fragment>',
        `#include <alphatest_fragment>
{
  float k = vBlockOpacity * uStructOpacity;
  if (k <= 0.0) discard;
  ${STRUCTURE_FADE_LINE}
    ivec2 p = ivec2(gl_FragCoord.xy) + ivec2(int(vBlockId) * 3, int(vBlockId) * 5);
    float threshold = (BAYER4[(p.y % 4) * 4 + (p.x % 4)] + 0.5) / 16.0;
    if (k < threshold) discard;
  }
}`,
      );
  };
  m.customProgramCacheKey = () => `${key}|allay-structure-${width}`;
  return registerLit(m, litKindOf(base));
}

interface BlockTransforms extends Pick<StructureMesh, 'setBlock' | 'setOpacity' | 'commit' | 'dispose'> {
  used(): boolean;
}

/** 给一份建好的网格接上逐方块的变换和不透明度；没改过时不建数据贴图 */
function transformBlocks(object: THREE.Group, count: number, cellAt: (index: number) => [number, number, number], stateAt: (index: number) => string): BlockTransforms {
  let xform: THREE.DataTexture | null = null;
  let data: Float32Array | null = null;
  let dirty = false;
  markBlocks(object, stateAt, cellAt);
  const structOpacity = { value: 1 };
  const centerAt = (index: number): [number, number, number] => {
    const [x, y, z] = cellAt(index);
    return [x + 0.5, y + 0.5, z + 0.5];
  };
  markLayer(object, 'terrain', undefined, { blockAt: stateAt, transform: () => data, opacity: () => structOpacity.value, centerAt });
  const width = Math.max(2, Math.ceil(Math.sqrt(Math.max(1, count) * 2)));
  const ensure = (): Float32Array => {
    if (data) return data;
    const height = Math.max(1, Math.ceil((count * 2) / width));
    data = new Float32Array(width * height * 4);
    for (let i = 0; i < count; i++) {
      data[i * 8 + 3] = 1; // scale
      data.set(centerAt(i), i * 8 + 4);
      data[i * 8 + 7] = 1; // opacity
    }
    xform = new THREE.DataTexture(data, width, height, THREE.RGBAFormat, THREE.FloatType);
    xform.magFilter = THREE.NearestFilter;
    xform.minFilter = THREE.NearestFilter;
    xform.needsUpdate = true;
    object.traverse((o) => {
      const m = o as THREE.Mesh;
      // 能单独动的格子挂在下面，各有各的
      if (!m.isMesh || layerOf(m)?.transform?.() !== data) return;
      const old = m.material as THREE.Material;
      m.material = patchStructureMaterial(old, xform!, width, structOpacity);
      registerPartOpacities(m.material, (visit) => {
        const k = structOpacity.value;
        for (let i = 0; i < count; i++) if (!visit(data![i * 8 + 7]! * k)) return;
      });
      old.dispose();
      // 方块可能被移出几何体的包围球
      m.frustumCulled = false;
    });
    return data;
  };
  return {
    used: () => xform !== null,
    setBlock(i, offset, scale, opacity = 1) {
      if (!Number.isInteger(i) || i < 0 || i >= count) throw new RangeError(`block index out of range: ${i}`);
      if (!Array.isArray(offset) || offset.length !== 3) throw new TypeError('offset must be [dx, dy, dz]');
      const d = ensure();
      const fin = (v: unknown, dflt: number) => (typeof v === 'number' && Number.isFinite(v) ? v : dflt);
      d[i * 8] = fin(offset[0], 0);
      d[i * 8 + 1] = fin(offset[1], 0);
      d[i * 8 + 2] = fin(offset[2], 0);
      d[i * 8 + 3] = Math.max(0, fin(scale, 1));
      d[i * 8 + 7] = Math.min(1, Math.max(0, fin(opacity, 1)));
      dirty = true;
    },
    setOpacity(a) {
      ensure();
      structOpacity.value = Math.min(1, Math.max(0, Number.isFinite(a) ? a : 1));
    },
    commit() {
      if (dirty && xform) xform.needsUpdate = true;
      dirty = false;
    },
    dispose() {
      xform?.dispose();
      xform = null;
    },
  };
}

/** ctx.resources.structure(id, opts)（04-templates.md 4.5、docs/structures.md 6.2） */
export async function createStructureHandle(resources: EngineResources, id: string, opts: (StructureOptions & { optional?: boolean; onBudgetExceeded?: (kind: 'triangles' | 'drawCalls', limit: number) => void }) | undefined, warn: Warn, own: (t: THREE.Texture) => void): Promise<StructureHandle | null> {
  if (typeof id !== 'string' || id.length === 0 || id.length > 256) throw new TypeError('invalid structure id');
  if (opts !== undefined && (typeof opts !== 'object' || opts === null)) throw new TypeError('structure options must be an object');
  const hide = opts?.hide ?? [];
  if (!Array.isArray(hide) || hide.length > 1024 || !hide.every((h) => typeof h === 'string')) throw new TypeError('structure hide must be an array of block names');
  const movable = opts?.movable === undefined ? undefined : MovableCellsSchema.parse(opts.movable);
  const optional = opts?.optional === true;
  const loaded = await resources.structure(id);
  resources = resources.withTextures(opts?.textures).withClean(opts?.clean);
  if (!loaded) {
    if (optional) return null;
    throw new Error(`structure ${id} is not available`);
  }
  try {
    return await makeHandle(resources, id, loaded, { ...opts, movable }, warn, own, true, optional);
  } catch (error) {
    if (error instanceof StructureBudgetError) {
      if (optional) {
        opts?.onBudgetExceeded?.(error.kind, error.limit);
        return null;
      }
      throw new Error(`structure ${id} is too large to draw: ${error.message}`, { cause: error });
    }
    throw error;
  }
}

/** 仅在 setup 期间开放。同步检查阶段，避免 update 丢掉未等待的 Promise。 */
export function createStructureBuilder(resources: EngineResources, warn: Warn, own: (t: THREE.Texture) => void, done: () => boolean): SetupContext['resources']['buildStructure'] {
  let next = 0;
  return (input, opts) => {
    if (done()) throw new Error('buildStructure() may only be called during setup()');
    const pending = build(`template:${next++}`, input, opts);
    // 模板漏掉 await 时，setup 结束后取消的请求也有拒绝处理器。等待者仍收到原始错误。
    void pending.catch(() => undefined);
    return pending;
  };

  async function build(id: string, input: unknown, options: unknown) {
    const opts = BuildStructureOptionsSchema.parse(options ?? {});
    const data = structureFromGrid(StructureInputSchema.parse(input), id);
    const models: (BakedBlock | null)[] = [null];
    // 按调色板顺序收集诊断，限制同时在途的单状态请求。空气不需要请求。
    for (let i = 1; i < data.palette.length; i += 64) {
      const batch = data.palette.slice(i, i + 64);
      const baked = await Promise.all(batch.map(state => state === PLACEHOLDER_TEXTURE ? null : resources.blockModel(state)));
      if (done()) throw new Error('buildStructure() must be awaited during setup()');
      for (const [j, state] of batch.entries()) {
        const model = baked[j] ?? missingBlockModel(state);
        if (model.fallback === 'placeholder' && data.warnings.length < 100) data.warnings.push(`缺少方块模型，显示占位方块：${state.slice(0, 440)}`);
        models.push(model);
      }
    }
    const loaded = prepareStructure(data, models, data.warnings);
    const handle = await makeHandle(resources.withTextures(opts.textures).withClean(opts.clean), id, loaded, opts, warn, (texture) => {
      if (done()) texture.dispose();
      else own(texture);
    }, false, false);
    if (done()) throw new Error('buildStructure() must be awaited during setup()');
    return handle;
  }
}

/** 每一柱从上往下第一个有朝上的面的方块，取它最高的那个面 */
function columnTops({ data, baked }: LoadedStructure): Float32Array {
  const [X, Y, Z] = data.size;
  const height = baked.map((b) => Math.max(-1, ...(b?.parts ?? []).flatMap((p) => p.choices[0]?.quads ?? []).filter((q) => q.dir === 'up').map((q) => Math.max(q.pos[1]!, q.pos[4]!, q.pos[7]!, q.pos[10]!))));
  return Float32Array.from({ length: X * Z }, (_, column) => {
    for (let y = Y - 1; y >= 0; y--) {
      const h = height[data.blocks[y * X * Z + column]!] ?? -1;
      if (h >= 0) return y + h;
    }
    return -1;
  });
}

/** 站得住的面：同角色落地（docs/animation-editor.md 12.10）的算法，只看点正上方那一小块，不看整格 */
function surfaces({ data, baked }: LoadedStructure): Pick<StructureHandle, 'surface' | 'solid'> {
  const [X, Y, Z] = data.size;
  const up = baked.map((b) => (!b || b.fluid ? [] : b.parts.flatMap((p) => p.choices[0]?.quads ?? []).filter((q) => q.dir === 'up').map((q) => {
    const of = (k: number) => [q.pos[k]!, q.pos[k + 3]!, q.pos[k + 6]!, q.pos[k + 9]!];
    const [xs, ys, zs] = [of(0), of(1), of(2)];
    return { x0: Math.min(...xs), x1: Math.max(...xs), y: Math.max(...ys), z0: Math.min(...zs), z1: Math.max(...zs) };
  })));
  const at = (x: number, y: number, z: number) => (x < 0 || y < 0 || z < 0 || x >= X || y >= Y || z >= Z ? 0 : data.blocks[(y * Z + z) * X + x]!);
  return {
    surface(x, y, z) {
      const [cx, cz] = [Math.floor(x), Math.floor(z)];
      if (cx < 0 || cz < 0 || cx >= X || cz >= Z) return -1;
      const [fx, fz] = [x - cx, z - cz];
      for (let cy = Math.min(Y - 1, Math.floor(y)); cy >= 0; cy--) {
        let best = -1;
        for (const q of up[at(cx, cy, cz)] ?? []) if (fx >= q.x0 && fx <= q.x1 && fz >= q.z0 && fz <= q.z1 && cy + q.y <= y + 1e-6) best = Math.max(best, cy + q.y);
        if (best >= 0) return best;
      }
      return -1;
    },
    solid: (x, y, z) => baked[at(Math.floor(x), Math.floor(y), Math.floor(z))]?.fullFaces === 63,
  };
}

/** 预检和正式装载共享准备工作。特殊方块、替换贴图的透明度、单独活动的格子都可能改变三角形数。 */
function meshSource(resources: EngineResources, id: string, loaded: LoadedStructure, opts: StructureOptions | undefined, warn: Warn, own: (t: THREE.Texture) => void, cache: boolean) {
  const hide = opts?.hide ?? [];
  const shading = opts?.shading !== false;
  const cutaway = opts?.cutaway === true;
  const luminance = opts?.luminance === true;
  const movable = opts?.movable ?? [];
  const key = `${id}|${shading ? 1 : 0}|${cutaway ? 1 : 0}|${[...hide].sort().join(',')}${luminance ? '|lum' : ''}${movable.length > 0 ? `|${JSON.stringify(movable)}` : ''}${opts?.textures ? `|${JSON.stringify(Object.entries(opts.textures).sort())}` : ''}${opts?.clean ? `|clean${opts.clean}` : ''}`;
  const prepare = async () => {
    // 告示牌的文字：排好拼成一张贴图，带文字的格子加上文字的面
    const signs = await withSignText(resources, keyHash(key), loaded.data, loaded.baked, loaded.data.blockEntities, loaded.cells, warn, cache ? undefined : own);
    // 营火、宝库上摆的物品：加在那一格后面
    for (const [i, b] of await blockEntityItemCells(resources, loaded.data, loaded.baked, loaded.data.blockEntities, signs.cells, warn)) signs.cells.set(i, b);
    // 贴图：烘焙结果里出现的每一张；缺的汇总成一条警告（不逐张刷屏）
    const ids = new Set<string>();
    for (const b of [...loaded.baked, ...new Set(signs.cells.values())]) if (b) for (const p of b.parts) for (const c of p.choices) for (const q of c.quads) ids.add(q.texture);
    const resolved = movable.length > 0 ? await resolveMovable(movable, { loaded, cells: signs.cells, bake: (state) => resources.blockModel(state) }) : null;
    if (resolved) for (const t of texturesOf(resolved)) ids.add(t);
    const textures = new Map<string, THREE.Texture>();
    const missing: string[] = [];
    await Promise.all(
      [...ids].map(async (t) => {
        if (signs.texture && t === `allay:generated/sign-text/${keyHash(key)}`) {
          textures.set(t, signs.texture);
          return;
        }
        if (t === PLACEHOLDER_TEXTURE) {
          textures.set(t, resources.placeholderTexture());
          return;
        }
        const tex = await resources.texture(t, warn, true);
        if (!tex) missing.push(t);
        textures.set(t, tex ?? resources.placeholderTexture());
      }),
    );
    if (missing.length > 0) {
      const message = `${missing.length} textures are missing (${missing.sort().slice(0, 5).join(', ')}${missing.length > 5 ? ', …' : ''}); placeholders are used`;
      if (cache) warn(`structure ${id}: ${message}`);
      else loaded.warnings.push(message.slice(0, 500));
    }
    const look = { shading, renderOf: (t: string) => textureRenderClass(textures.get(t)!), ...(luminance ? { luminanceOf: blockLuminance } : {}) };
    // 剖开看时面本来就都画着：能单独动的格子也留在网格里，由模板决定画哪一份
    const cells = resolved && !cutaway ? new Map([...signs.cells, ...resolved.holes]) : signs.cells;
    return { textures, resolved, look, options: { ...look, hide, keepInterior: cutaway, cells } };
  };
  return { key, prepare };
}

export type StructureBudgetResult =
  | { code: 'ok'; triangles: number; drawCalls: number }
  | { code: 'missing' }
  | { code: 'budget'; kind: 'triangles' | 'drawCalls' | 'copyTriangles' | 'copyFaces' | 'copyDraws'; limit: number };

/** 只供结构预检 Worker 调用。不建 WebGL 上下文，不执行模板脚本。一份结构查完就释放贴图和格子。 */
export async function inspectStructureBudget(resolve: ResolveResource, id: string, opts: StructureOptions, copies?: number): Promise<StructureBudgetResult> {
  const base = new EngineResources(resolve, () => undefined);
  try {
    const loaded = await base.structure(id);
    if (!loaded) return { code: 'missing' };
    const source = meshSource(base.withTextures(opts.textures).withClean(opts.clean), id, loaded, opts, () => undefined, () => undefined, true);
    const { options, textures } = await source.prepare();
    const { triangles, drawCalls, sortedFaces, sortedDraws } = measureStructureMesh(loaded.data, loaded.baked, options, textures);
    if (copies !== undefined) {
      if (triangles * copies > MAX_COPIED_TRIANGLES) return { code: 'budget', kind: 'copyTriangles', limit: MAX_COPIED_TRIANGLES };
      if (sortedFaces * copies > MAX_COPIED_SORTED_FACES) return { code: 'budget', kind: 'copyFaces', limit: MAX_COPIED_SORTED_FACES };
      if (drawCalls + sortedDraws * (copies - 1) > MAX_COPIED_DRAWS) return { code: 'budget', kind: 'copyDraws', limit: MAX_COPIED_DRAWS };
    }
    return { code: 'ok', triangles, drawCalls };
  } catch (error) {
    if (error instanceof StructureBudgetError) return { code: 'budget', kind: error.kind, limit: error.limit };
    throw error;
  } finally {
    base.dispose();
  }
}

async function makeHandle(resources: EngineResources, id: string, loaded: LoadedStructure, opts: StructureOptions | undefined, warn: Warn, own: (t: THREE.Texture) => void, cache: boolean, optional: boolean): Promise<StructureHandle> {
  const { key, prepare } = meshSource(resources, id, loaded, opts, warn, own, cache);
  const compute = async (): Promise<PlannedStructure> => {
    const { textures, resolved, look, options } = await prepare();
    // 碎裂要把内面也做出来。已保存的工程可以绕过界面预检，大体积先数面，避免白分配上百 MB 顶点。
    if (options.keepInterior && loaded.data.stats.solid * 12 > MAX_STRUCTURE_TRIANGLES) measureStructureMesh(loaded.data, loaded.baked, options, textures);
    const plan = planStructureMesh(loaded.data, loaded.baked, options);
    return { plan, textures, ...(resolved ? { movable: planMovable(loaded.data.size, resolved, look, loaded.data.biomes) } : {}) };
  };
  // 即时结构的序号只在本次 setup 内有效，不能当作资源分代的缓存键。
  const planned = await (cache ? resources.structurePlan(key, compute) : compute());
  if (!optional) for (const w of loaded.warnings.slice(0, 20)) warn(`structure ${id}: ${w}`);
  const { plan, textures } = planned;
  const shared = new Set(textures.values());
  const build = (): THREE.Group => {
    const built = buildStructureObject(plan, textures);
    // 图集是这次建的，跟着这次 setup 释放；几何体、材质随场景释放（disposeScene）
    built.object.traverse((o) => {
      const mat = (o as THREE.Mesh).material as THREE.MeshBasicMaterial | undefined;
      if (mat?.map && !shared.has(mat.map)) own(mat.map);
    });
    return built.object;
  };
  // 先建一份：绘制调用超预算时在这里就失败
  let first: THREE.Group | null = build();
  const { size, palette, blocks, order } = loaded.data;
  const [X, , Z] = size;
  let tops: Float32Array | null = null;

  return {
    id,
    size: [size[0], size[1], size[2]] as const,
    blockCount: plan.blockCount,
    warnings: Object.freeze([...loaded.warnings]),
    block(i) {
      if (!Number.isInteger(i) || i < 0 || i >= plan.blockCount) throw new RangeError(`block index out of range: ${i}`);
      const cell = plan.blockCells[i]!;
      const x = cell % X;
      const z = Math.floor(cell / X) % Z;
      const y = Math.floor(cell / (X * Z));
      const state = palette[blocks[cell]!]!;
      const bracket = state.indexOf('[');
      return { x, y, z, name: bracket < 0 ? state : state.slice(0, bracket), step: order ? (order[cell] ?? 0) : 0 };
    },
    tops: () => (tops ??= columnTops(loaded)),
    ...surfaces(loaded),
    mesh(): StructureMesh {
      // 第一次用先建好的那份，之后每次重建（几何体、材质各一份，引擎缓存里的贴图共享）
      const object = first ?? build();
      first = null;
      object.userData.grid = true;
      const count = plan.blockCount;
      const blocksAt = transformBlocks(object, count, (index) => {
        const cell = plan.blockCells[index]!;
        return [cell % X, Math.floor(cell / (X * Z)), Math.floor(cell / X) % Z];
      }, (index) => palette[blocks[plan.blockCells[index]!]!]!);
      const cells = planned.movable ? buildCells(planned.movable, textures, object, (part, p, state) => {
        const cell = p.blockCells[0]!;
        const t = transformBlocks(part, 1, () => [cell % X, Math.floor(cell / (X * Z)), Math.floor(cell / X) % Z], () => state);
        return { setOpacity: t.setOpacity, dispose: t.dispose };
      }) : null;
      return {
        object,
        cells: cells?.cells ?? [],
        setBlock: blocksAt.setBlock,
        setOpacity: blocksAt.setOpacity,
        commit: blocksAt.commit,
        copies: (n) => {
          if (blocksAt.used()) throw new Error('copies() must be called before setBlock() and setOpacity()');
          if (cells) throw new Error('copies() cannot be used together with movable cells');
          return createObjectCopies(object, n, `structure ${id}`);
        },
        dispose() {
          blocksAt.dispose();
          cells?.dispose();
        },
      };
    },
  };
}
