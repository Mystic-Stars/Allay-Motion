import { BlockEntityReader, type BlockEntityData } from './block-entity';
import { z } from 'zod';
import { normalizeResourceId } from './ids';
import { NbtLimitError, nbtCompound, nbtList, nbtNumber, readNbt } from './nbt';
import { AIR, canonicalBlockState, int3List, paletteEntryState, parseBlockState, StructureError } from './structure';

export const JIGSAW_AXIS = 256;
export const JIGSAW_VOLUME = 4_000_000;
export const JIGSAW_DEPTH = 32;
export type JigsawResource = { kind: 'pools' | 'pieces' | 'processors' | 'tags'; id: string } | { kind: 'checkpoint' };
export type Point = [number, number, number];
export const dataId = z.string().max(256).transform((v, ctx) => {
  const id = normalizeResourceId(v);
  if (id) return id;
  ctx.addIssue({ code: 'custom', message: '非法资源 ID' });
  return z.NEVER;
});
export const vanillaId = dataId.refine((id) => id.startsWith('minecraft:') && !id.slice(10).split('/').some((s) => s.startsWith('.')));
export const emptyId = 'minecraft:empty';
export function limit(): never { throw new StructureError('too-large', '超过拼装预算'); }
export function invalid(message: string): never { throw new StructureError('corrupt', message); }

const weightedAlias = z.object({ data: vanillaId, weight: z.int().min(1).max(10000) });
const randomAlias = z.object({ type: z.literal('minecraft:random'), alias: vanillaId, targets: z.array(weightedAlias).min(1).max(256) });
const directAlias = z.object({ type: z.literal('minecraft:direct'), alias: vanillaId, target: vanillaId });
const alias = z.union([randomAlias, directAlias]);
const groupAlias = z.object({ type: z.literal('minecraft:random_group'), groups: z.array(z.object({ weight: z.int().min(1).max(10000), data: z.array(alias).max(256) })).min(1).max(256) });
export const definitionSchema = z.object({
  type: dataId.pipe(z.literal('minecraft:jigsaw')), start_pool: vanillaId, size: z.int().min(0).max(JIGSAW_DEPTH),
  max_distance_from_center: z.union([z.int().min(1).max(256), z.object({ horizontal: z.int().min(1).max(256), vertical: z.int().min(1).max(256) })]),
  pool_aliases: z.array(z.union([alias, groupAlias])).max(256).default([]),
});
export type JigsawDefinition = z.infer<typeof definitionSchema>;
export const processorListSchema = z.union([z.array(z.unknown()).max(128), z.object({ processors: z.array(z.unknown()).max(128) }).transform((v) => v.processors)]);
const single = z.object({ location: vanillaId, processors: z.union([vanillaId, processorListSchema]).default([]) });
export type Part = z.infer<typeof single> & { legacy: boolean };
export interface PoolElement { parts: Part[]; empty: boolean; skipped: number }
const pool = z.object({ fallback: vanillaId, elements: z.array(z.object({ weight: z.int().min(1).max(150), element: z.unknown() })).max(512) });
export function parsePool(raw: unknown) {
  let nodes = 0;
  function element(value: unknown, depth: number): PoolElement {
    if (depth > 8 || ++nodes > 2048) limit();
    const type = z.object({ element_type: dataId }).parse(value).element_type;
    if (type === 'minecraft:empty_pool_element') return { empty: true, parts: [], skipped: 0 };
    if (type === 'minecraft:list_pool_element') {
      const list = z.object({ elements: z.array(z.unknown()).min(1).max(64) }).parse(value);
      const children = list.elements.map((e) => element(e, depth + 1));
      return { parts: children.flatMap((c) => c.parts), skipped: children.reduce((n, c) => n + c.skipped, 0), empty: children.every((c) => c.empty) };
    }
    const legacy = type === 'minecraft:legacy_single_pool_element';
    if (legacy || type === 'minecraft:single_pool_element') return { parts: [{ ...single.parse(value), legacy }], skipped: 0, empty: false };
    return { parts: [], skipped: 1, empty: false };
  }
  const parsed = pool.parse(raw);
  return { fallback: parsed.fallback, elements: parsed.elements.map((e) => ({ weight: e.weight, data: element(e.element, 0) })) };
}
export type JigsawPool = ReturnType<typeof parsePool>;

const faces = ['north', 'east', 'south', 'west', 'up', 'down'] as const;
const face = z.enum(faces);
export type Face = z.infer<typeof face>;
const connectorSchema = z.object({
  name: dataId.default(emptyId), target: dataId.default(emptyId), pool: vanillaId.default(emptyId),
  joint: z.enum(['aligned', 'rollable']).optional(), final_state: z.string().max(4096).default(AIR),
  selection_priority: z.int32().default(0), placement_priority: z.int32().default(0),
});
export type Connector = z.infer<typeof connectorSchema> & { pos: Point; front: Face; top: Face };
export interface JigsawPiece { size: Point; cells: { pos: Point; state: string; entity?: BlockEntityData }[]; skippedEntities: number; skippedFields: number; connectors: Connector[]; dataVersion: number | null }

/** 保留明确写出的空气，list 的覆盖层和 legacy 元素需要区分空气、空位。 */
export function parseJigsawPiece(bytes: Uint8Array): JigsawPiece {
  let root;
  try {
    root = readNbt(bytes, { maxNodes: 1_500_000 }).value;
  } catch (error) {
    if (error instanceof NbtLimitError) limit();
    throw error;
  }
  const size = int3List(root.get('size'));
  if (!size || size.some((v) => v < 1)) invalid('零件尺寸损坏');
  if (size.some((v) => v > JIGSAW_AXIS) || size[0] * size[1] * size[2] > JIGSAW_VOLUME) limit();
  const pal = nbtList(root.get('palette')) ?? nbtList(nbtList(root.get('palettes'))?.items[0]);
  const blocks = nbtList(root.get('blocks'));
  if (!pal || !blocks) invalid('缺少调色板或方块');
  if (pal.items.length > 65535 || blocks.items.length > 250000) limit();
  const states = pal.items.map((v) => paletteEntryState(v) ?? invalid('非法方块状态'));
  const palette = states.map(canonicalBlockState);
  if (palette.some((state) => state.length > 4096)) limit();
  const reader = new BlockEntityReader(size[0] * size[1] * size[2]);
  const cells: JigsawPiece['cells'] = [];
  const connectors: Connector[] = [];
  for (const item of blocks.items) {
    const block = nbtCompound(item);
    const pos = int3List(block?.get('pos'));
    const index = nbtNumber(block?.get('state'));
    if (!pos || pos.some((v, i) => v < 0 || v >= size[i]!) || index === undefined || !states[index]) invalid('非法零件方块');
    const state = states[index]!;
    let value = palette[index]!;
    if (state.name === 'minecraft:jigsaw') {
      if (connectors.length >= 1024) limit();
      const props = connectorSchema.parse(Object.fromEntries(nbtCompound(block?.get('nbt')) ?? []));
      const [frontValue, topValue] = (state.props.orientation ?? state.props.facing ?? 'north').split('_');
      const front = face.parse(frontValue);
      const top = face.parse(topValue ?? (front === 'up' || front === 'down' ? 'north' : 'up'));
      connectors.push({ ...props, pos, front, top, joint: props.joint ?? (front === 'up' || front === 'down' ? 'rollable' : 'aligned') });
      const final = parseBlockState(props.final_state);
      value = final ? canonicalBlockState(final) : AIR;
    }
    const nbt = nbtCompound(block?.get('nbt'));
    const entity = nbt && state.name !== 'minecraft:jigsaw' ? reader.read(nbt, value) : undefined;
    if (value !== 'minecraft:structure_void' && value !== 'minecraft:structure_block') cells.push({ pos, state: value, ...(entity ? { entity } : {}) });
  }
  return { size, cells, connectors, skippedEntities: reader.skippedEntities, skippedFields: reader.skippedFields, dataVersion: z.int32().nonnegative().nullable().parse(nbtNumber(root.get('DataVersion')) ?? null) };
}
