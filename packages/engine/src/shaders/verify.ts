// 独立渲染进程不信任引擎 Worker 发来的任何东西：模板脚本和引擎在同一个 Worker 里，能改掉消息。
// schema 只管形状，这里在碰 OpenGL 之前核对长度、下标、范围和总量。长度一律由这边按尺寸算，不看对方怎么说。
import type { FrameRequest, HostRequest } from '@allay/template-sdk';
import { TARGETS } from './textures';

type LoadRequest = Extract<HostRequest, { type: 'load' }>;
const MiB = 1024 ** 2;
export const HOST_LIMITS = {
  /** 一个会话最多装载几次包。应用里每个会话只装一次 */
  loads: 32,
  /** 包自带贴图解码后的总量 */
  imageBytes: 512 * MiB,
  /** 一条消息里几何、贴图和实例数据的总量 */
  frameBytes: 512 * MiB,
  /** 会话里留着的几何和贴图的总量 */
  sceneBytes: 1024 * MiB,
  /** 会话里留着的几何、贴图、材质、网格各自的个数 */
  objects: 262_144,
  /** 一次绘制的顶点数（含实例），再多会让显卡长时间没有响应 */
  vertices: 1_000_000_000,
} as const;

/** 像素格式 → [通道数, 是不是整数格式] */
const FORMATS = new Map<number, [number, boolean]>([
  [0x1903, [1, false]], [0x8227, [2, false]], [0x1908, [4, false]],
  [0x8d94, [1, true]], [0x8228, [2, true]], [0x8d99, [4, true]],
]);
const UNSIGNED_INT_2_10_10_10_REV = 0x8368, RGBA = 0x1908;
/** 像素类型 → [每通道字节数, 能不能配整数格式] */
const TYPES = new Map<number, [number, boolean]>([
  [0x1400, [1, true]], [0x1401, [1, true]], [0x1402, [2, true]], [0x1403, [2, true]],
  [0x1404, [4, true]], [0x1405, [4, true]], [0x1406, [4, false]], [0x140b, [2, false]],
]);
const TARGET_CODES = new Set(Object.values(TARGETS));

/** 驱动按这个尺寸会读（或写）多少字节。格式组合不在表里时抛错 */
export function pixelBytes(format: number, type: number, width: number, height: number, depth = 1, alignment = 1): number {
  if (![width, height, depth].every((n) => Number.isInteger(n) && n >= 0 && n <= 16384)) throw new Error('invalid pixel size');
  let size: number;
  if (type === UNSIGNED_INT_2_10_10_10_REV && format === RGBA) size = 4;
  else {
    const f = FORMATS.get(format), t = TYPES.get(type);
    if (!f || !t || (f[1] && !t[1])) throw new Error('unsupported pixel format');
    size = f[0] * t[0];
  }
  // 每行按 alignment 补齐
  return Math.ceil((width * size) / alignment) * alignment * height * depth;
}

/** 共享内存在核对之后还能被改 */
const owned = (view: ArrayBufferView) => { if (!(view.buffer instanceof ArrayBuffer)) throw new Error('shared memory is not accepted'); };

export function verifyLoad({ images }: LoadRequest): void {
  let total = 0;
  for (const [key, source] of images) {
    if (source === 'lightmap') continue;
    const { pixels } = source;
    let expected: number;
    if ('internal' in pixels) {
      const { target, internal, width: w, height: h, depth: d, format, type } = pixels;
      if (!TARGET_CODES.has(target)) throw new Error(`invalid texture target: ${key}`);
      if ((target !== TARGETS.TEXTURE_3D && d !== 1) || (target === TARGETS.TEXTURE_1D && h !== 1)) throw new Error(`invalid texture size: ${key}`);
      expected = pixelBytes(format, type, w, h, d);
      const integer = /^(?:R|RG|RGB|RGBA)\d+U?I$/i.test(internal) || /^RGB10_A2UI$/i.test(internal);
      if (/^DEPTH/i.test(internal) || integer !== FORMATS.get(format)![1]) throw new Error(`unsupported texture format: ${key}`);
    } else expected = pixelBytes(RGBA, 0x1401, pixels.width, pixels.height);
    owned(pixels.data);
    if (pixels.data.byteLength !== expected) throw new Error(`invalid texture data: ${key}`);
    if ((total += expected) > HOST_LIMITS.imageBytes) throw new Error('texture data limit exceeded');
  }
}

interface Shape {
  bytes: number;
  /** 一次绘制能取到的下标数；没有下标时就是顶点数 */
  elements: number;
  /** 最大的方块编号，没有时是 −1 */
  maxCell: number;
}

/** 每份几何的逐实例不透明度，取最长的 */
export function opacities(draws: FrameRequest['draws']): Map<number, Float32Array> {
  const out = new Map<number, Float32Array>();
  for (const { geometry, instances } of draws) if (instances?.opacity && instances.opacity.length > (out.get(geometry)?.length ?? -1)) out.set(geometry, instances.opacity);
  return out;
}

/** 记着会话里有哪些几何和贴图。check 整条通过才生效，抛错时状态不变 */
export class SceneVerifier {
  private readonly geometries = new Map<number, Shape>();
  private readonly textures = new Map<number, number>();
  private readonly materials = new Set<number>();
  private readonly meshes = new Set<number>();
  private bytes = 0;

  reset() {
    for (const known of [this.geometries, this.textures, this.materials, this.meshes]) known.clear();
    this.bytes = 0;
  }
  check(request: FrameRequest): void {
    let sent = 0;
    const spend = (view: ArrayBufferView) => {
      owned(view);
      if ((sent += view.byteLength) > HOST_LIMITS.frameBytes) throw new Error('frame data limit exceeded');
      return view.byteLength;
    };
    const geometries = new Map<number, Shape>(), textures = new Map<number, number>();
    for (const t of request.textures) {
      if (t.data.byteLength !== pixelBytes(RGBA, 0x1401, t.width, t.height)) throw new Error('invalid texture data');
      textures.set(t.id, spend(t.data));
    }
    for (const g of request.geometries) geometries.set(g.id, this.shape(g, spend));
    for (const draw of request.draws) {
      const shape = geometries.get(draw.geometry) ?? this.geometries.get(draw.geometry);
      if (!shape) throw new Error('unknown geometry');
      if (!draw.materials.length) throw new Error('draw without material');
      for (const { map } of draw.materials) if (map !== undefined && !textures.has(map) && !this.textures.has(map)) throw new Error('unknown texture');
      // 结尾可以是“画到底”的大数，画的时候截到几何的长度
      if (draw.range[0] > shape.elements) throw new Error('draw range out of bounds');
      if (draw.transform) {
        spend(draw.transform);
        if (draw.transform.length < (shape.maxCell + 1) * 8) throw new Error('invalid transform data');
      }
      const { instances } = draw;
      if (!instances) continue;
      const { count, matrix, color, opacity } = instances;
      if (count * shape.elements > HOST_LIMITS.vertices) throw new Error('too many instanced vertices');
      for (const view of [matrix, color, opacity]) if (view) spend(view);
      if (matrix.length !== count * 16) throw new Error('invalid instance data: matrix');
      if (color && color.length !== count * 3 && color.length !== count * 4) throw new Error('invalid instance data: color');
      if (opacity && opacity.length !== count) throw new Error('invalid instance data: opacity');
    }
    // 逐实例不透明度挂在几何上，几个网格共用一份几何时用最长的那份，哪次绘制都不能超过它
    const longest = opacities(request.draws);
    for (const { geometry, instances } of request.draws) if (instances && instances.count > (longest.get(geometry)?.length ?? Infinity)) throw new Error('invalid instance data: opacity');

    let { bytes } = this;
    for (const [id, shape] of geometries) bytes += shape.bytes - (this.geometries.get(id)?.bytes ?? 0);
    for (const [id, size] of textures) bytes += size - (this.textures.get(id) ?? 0);
    if (bytes > HOST_LIMITS.sceneBytes) throw new Error('scene data limit exceeded');
    const added = <T>(known: { has(id: T): boolean; size: number }, ids: Iterable<T>) => {
      let n = known.size;
      for (const id of new Set(ids)) if (!known.has(id)) n++;
      if (n > HOST_LIMITS.objects) throw new Error('too many scene objects');
    };
    const materials = request.draws.flatMap((d) => d.materials.map((m) => m.id)), meshes = request.draws.map((d) => d.mesh);
    added(this.geometries, geometries.keys());
    added(this.textures, textures.keys());
    added(this.materials, materials);
    added(this.meshes, meshes);
    for (const [id, shape] of geometries) this.geometries.set(id, shape);
    for (const [id, size] of textures) this.textures.set(id, size);
    for (const id of materials) this.materials.add(id);
    for (const id of meshes) this.meshes.add(id);
    this.bytes = bytes;
  }
  private shape(g: FrameRequest['geometries'][number], spend: (view: ArrayBufferView) => number): Shape {
    let bytes = 0;
    const position = g.attributes.find((a) => a.name === 'position');
    if (!position) throw new Error('geometry without position');
    const vertices = position.array.length / position.size;
    if (new Set(g.attributes.map((a) => a.name)).size !== g.attributes.length) throw new Error('duplicate attribute');
    let maxCell = -1;
    for (const { name, size, array } of g.attributes) {
      bytes += spend(array);
      if (!Number.isInteger(vertices) || array.length !== vertices * size) throw new Error(`invalid attribute ${name}`);
      if (name === 'blockId') for (let i = 0; i < array.length; i += size) {
        const cell = array[i]!;
        if (!Number.isInteger(cell) || cell < 0) throw new Error('invalid block index');
        maxCell = Math.max(maxCell, cell);
      }
    }
    if (g.index) {
      bytes += spend(g.index);
      for (const i of g.index) if (i >= vertices) throw new Error('index out of range');
    }
    const elements = g.index?.length ?? vertices;
    for (const { start, count } of g.groups) if (start + count > elements) throw new Error('group out of range');
    if (g.faceShade) {
      bytes += spend(g.faceShade);
      if (g.faceShade.length !== vertices) throw new Error('invalid face shade');
    }
    if (g.blocks) {
      const { names, cells, centers } = g.blocks;
      bytes += spend(cells) + spend(centers);
      if (cells.length !== names.length || centers.length !== names.length * 3) throw new Error('invalid block table');
    }
    return { bytes, elements, maxCell };
  }
}
