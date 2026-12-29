// 引擎 Worker 和独立渲染进程（apps/desktop/src/gl-host）之间的消息。两端各自校验收到的内容。
// 场景以快照传过去：几何和贴图只在新建或改变时传一次，其余每帧传。
import { z } from 'zod';
import { shaderDimensionSchema, shaderOptionsSchema, shaderPackDataSchema, shaderSceneSchema } from './shader-pack';

const id = z.int().min(0);
const size = z.int().min(1).max(16384);
const floats = z.custom<Float32Array>((v) => v instanceof Float32Array);
const numbers = (n: number) => z.array(z.number()).length(n);
const bytes = z.custom<Uint8Array>((v) => v instanceof Uint8Array);
const layer = z.enum(['basic', 'textured', 'skybasic', 'skytextured', 'terrain', 'entities', 'block', 'hand', 'water', 'overlay']);

export const geometrySchema = z.strictObject({
  id,
  attributes: z.array(z.strictObject({ name: z.enum(['position', 'normal', 'uv', 'color', 'blockId']), size: z.int().min(1).max(4), version: z.int(), array: z.custom<Float32Array | Uint32Array | Uint16Array | Int32Array>((v) => v instanceof Float32Array || v instanceof Uint32Array || v instanceof Uint16Array || v instanceof Int32Array) })).max(16),
  index: z.custom<Uint32Array | Uint16Array>((v) => v instanceof Uint32Array || v instanceof Uint16Array).optional(),
  indexVersion: z.int(),
  groups: z.array(z.strictObject({ start: id, count: id, materialIndex: id.optional() })).max(65536),
  /** 每个顶点的颜色里已经乘进去的面明暗 */
  faceShade: floats.optional(),
  /** 引擎靠 BoxGeometry 的边长判断一格多大 */
  box: numbers(3).optional(),
  /** 结构里每个方块的编号和中心 */
  blocks: z.strictObject({ names: z.array(z.string().max(1024)).max(65536), cells: z.custom<Uint32Array>((v) => v instanceof Uint32Array), centers: floats }).optional(),
});
export const textureSchema = z.strictObject({
  id, version: z.int(), width: size, height: size, data: bytes, mips: z.boolean(), nearest: z.boolean(), wrap: z.tuple([z.int(), z.int()]),
});
export const materialSchema = z.strictObject({
  id, shader: z.boolean(), visible: z.boolean(), color: numbers(3), opacity: z.number(), transparent: z.boolean(), alphaTest: z.number(), side: z.int(),
  render: z.string().max(32).optional(), map: id.optional(), uv: numbers(9), surface: numbers(2), tint: numbers(3).optional(), overlay: numbers(4).optional(),
});
export const drawSchema = z.strictObject({
  mesh: id, geometry: id, materials: z.array(materialSchema).max(4096), grouped: z.boolean(), matrix: numbers(16), range: z.tuple([id, id]), layer, block: z.string().max(1024).optional(), transform: floats.optional(),
  instances: z.strictObject({ count: z.int().min(0).max(1_000_000), matrix: floats, color: floats.optional(), opacity: floats.optional() }).optional(),
});
const imageSchema = z.strictObject({
  blur: z.boolean(), clamp: z.boolean(),
  pixels: z.union([
    z.strictObject({ width: size, height: size, data: bytes }),
    z.strictObject({ target: z.int(), internal: z.string().max(32), width: size, height: size, depth: size, format: z.int(), type: z.int(), data: bytes }),
  ]),
});
/** 主进程连同端口一起交给渲染进程的光影包。端口另一头的引擎 Worker 换不了它，也提供不了着色器源码 */
export const hostPackSchema = z.strictObject({ data: shaderPackDataSchema, options: shaderOptionsSchema, dimension: shaderDimensionSchema.optional() });
export type HostPack = z.infer<typeof hostPackSchema>;
export const hostRequestSchema = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('load'), seq: id, images: z.array(z.tuple([z.string().max(1024), z.union([z.literal('lightmap'), imageSchema])])).max(256), width: size, height: size }),
  z.strictObject({
    type: z.literal('frame'), seq: id, width: size, height: size,
    camera: z.strictObject({ projection: numbers(16), world: numbers(16) }), scene: shaderSceneSchema.pick({ light: true, worldTime: true, climate: true }),
    t: z.number(), fps: z.number().positive(), warmup: z.int().min(0).max(256).optional(), sampling: z.strictObject({ samples: z.int().min(1).max(256), sample: z.int().min(0).max(65536), more: z.boolean(), glow: z.boolean() }), fresh: z.boolean(), opaque: z.boolean(), points: z.array(numbers(4)).max(1024),
    geometries: z.array(geometrySchema).max(65536), textures: z.array(textureSchema).max(65536), draws: z.array(drawSchema).max(65536),
  }),
  z.strictObject({ type: z.literal('reset') }),
  z.strictObject({ type: z.literal('suspend') }),
]);
export type HostRequest = z.infer<typeof hostRequestSchema>;
export type FrameRequest = Extract<HostRequest, { type: 'frame' }>;
export const hostReplySchema = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('ready'), seq: id, renderer: z.string().max(512) }),
  z.strictObject({ type: z.literal('pixels'), seq: id, data: bytes }),
  z.strictObject({ type: z.literal('error'), seq: id, message: z.string().max(4096) }),
]);
export type HostReply = z.infer<typeof hostReplySchema>;
/** 两端端口的共同部分：浏览器的 MessagePort 和 Electron 主进程一侧的 MessagePortMain 都能包成这样 */
export interface HostPort { post(message: HostReply, transfer?: ArrayBuffer[]): void }
