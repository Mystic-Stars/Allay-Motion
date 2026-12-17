import { z } from 'zod';
import { normalizeResourceId } from './ids';
import { nbtCompound, nbtList, nbtNumber, nbtString, type NbtCompound, type NbtValue } from './nbt';
import { StructureError } from './structure-error';

// Java 版 DyeColor 的数字 ID（旧 Patterns.Color）。
export const DyeColorSchema = z.enum(['white', 'orange', 'magenta', 'light_blue', 'yellow', 'lime', 'pink', 'gray', 'light_gray', 'cyan', 'purple', 'blue', 'brown', 'green', 'red', 'black']);
export type DyeColor = z.infer<typeof DyeColorSchema>;
export const MAX_BLOCK_ENTITIES = 65_536;
export const MAX_BLOCK_ENTITY_BYTES = 4096;
// assets 的运行环境不依赖 DOM 或 Node 的编码器。
function fitsByteLimit(value: unknown): boolean {
  let length = 0;
  for (const char of JSON.stringify(value)) {
    const cp = char.codePointAt(0)!;
    length += cp < 0x80 ? 1 : cp < 0x800 ? 2 : cp < 0x10000 ? 3 : 4;
    if (length > MAX_BLOCK_ENTITY_BYTES) return false;
  }
  return true;
}
const resource = z.string().max(256).refine((v) => normalizeResourceId(v) === v);
const line = z.string().max(180).refine((v) => [...v].length <= 90);
const side = z.strictObject({ messages: z.tuple([line, line, line, line]), color: DyeColorSchema, glowing: z.boolean() });
const customName = z.string().max(256).optional();
const MAX_ITEM_COUNT = 99;
const itemStack = z.strictObject({ id: resource, count: z.int().min(1).max(MAX_ITEM_COUNT) });
const slot = itemStack.nullable();
const campfireItems = z.tuple([slot, slot, slot, slot]);
export const BlockEntityDataSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('banner'), patterns: z.array(z.strictObject({ pattern: resource, color: DyeColorSchema })).max(16), customName }),
  z.strictObject({ kind: z.literal('sign'), front: side, back: side, waxed: z.boolean() }),
  z.strictObject({ kind: z.literal('decorated_pot'), sherds: z.tuple([resource, resource, resource, resource]) }),
  z.strictObject({ kind: z.literal('skull'), profileName: z.string().max(256).optional(), noteBlockSound: resource.optional() }),
  z.strictObject({ kind: z.literal('bed'), customName }),
  z.strictObject({ kind: z.literal('chest'), customName }),
  z.strictObject({ kind: z.literal('shulker_box'), customName }),
  z.strictObject({ kind: z.literal('spawner'), entity: resource.optional() }),
  z.strictObject({ kind: z.literal('trial_spawner'), entity: resource.optional(), config: resource.optional(), ominous: z.boolean().optional() }),
  z.strictObject({ kind: z.literal('vault'), displayItem: itemStack.optional(), ominous: z.boolean().optional() }),
  z.strictObject({ kind: z.literal('campfire'), items: campfireItems }),
]).refine(fitsByteLimit, { message: 'block entity exceeds byte limit' });
export type BlockEntityData = z.infer<typeof BlockEntityDataSchema>;
export const BlockEntitiesSchema = z.array(z.strictObject({ index: z.int().nonnegative(), data: BlockEntityDataSchema })).max(MAX_BLOCK_ENTITIES);
type Entries = z.infer<typeof BlockEntitiesSchema>;
export function validBlockEntityIndices(s: { blocks: Uint16Array | Uint32Array; blockEntities?: Entries | undefined }): boolean {
  return !s.blockEntities || (s.blockEntities.length <= s.blocks.length && s.blockEntities.every(({ index }, i, entries) =>
    index < s.blocks.length && s.blocks[index] !== 0 && (i === 0 || entries[i - 1]!.index < index)));
}
export function sortedBlockEntities(entities: Map<number, BlockEntityData>): { blockEntities?: Entries } {
  return entities.size ? { blockEntities: Array.from(entities, ([index, data]) => ({ index, data })).sort((a, b) => a.index - b.index) } : {};
}

const legacyPatterns = new Map(Object.entries({
  b: 'base', bl: 'square_bottom_left', br: 'square_bottom_right', tl: 'square_top_left', tr: 'square_top_right',
  bs: 'stripe_bottom', ts: 'stripe_top', ls: 'stripe_left', rs: 'stripe_right', cs: 'stripe_center', ms: 'stripe_middle',
  drs: 'stripe_downright', dls: 'stripe_downleft', ss: 'small_stripes', cr: 'cross', sc: 'straight_cross',
  bt: 'triangle_bottom', tt: 'triangle_top', bts: 'triangles_bottom', tts: 'triangles_top', ld: 'diagonal_left',
  rd: 'diagonal_up_right', lud: 'diagonal_up_left', rud: 'diagonal_right', mc: 'circle', mr: 'rhombus',
  vh: 'half_vertical', vhr: 'half_vertical_right', hh: 'half_horizontal', hhb: 'half_horizontal_bottom',
  bo: 'border', cbo: 'curly_border', gra: 'gradient', gru: 'gradient_up', bri: 'bricks', glb: 'globe',
  cre: 'creeper', sku: 'skull', flo: 'flower', moj: 'mojang', pig: 'piglin',
}));

function tooLarge(): never { throw new StructureError('too-large', '方块实体内容超过上限'); }

/** 缺少实体 ID 的原版零件按格子的方块状态识别；有 ID 时以实体 ID 为准。 */
function kindFromState(state: string): BlockEntityData['kind'] | undefined {
  const name = state.split('[', 1)[0]!;
  if (!name.startsWith('minecraft:')) return undefined;
  if (name.endsWith('_banner')) return 'banner';
  if (name.endsWith('_sign')) return 'sign';
  if (name.endsWith('_head') || name.endsWith('_skull')) return 'skull';
  if (name.endsWith('_bed')) return 'bed';
  if (name === 'minecraft:chest' || name === 'minecraft:trapped_chest') return 'chest';
  if (name.endsWith('shulker_box')) return 'shulker_box';
  if (name === 'minecraft:decorated_pot') return 'decorated_pot';
  if (name === 'minecraft:spawner') return 'spawner';
  if (name === 'minecraft:trial_spawner') return 'trial_spawner';
  if (name === 'minecraft:vault') return 'vault';
  if (name === 'minecraft:campfire' || name === 'minecraft:soul_campfire') return 'campfire';
  return undefined;
}

export function blockEntityId(data: BlockEntityData, state: string): string {
  const name = state.split('[', 1)[0]!;
  if (data.kind === 'sign' && name.endsWith('_hanging_sign')) return 'minecraft:hanging_sign';
  if (data.kind === 'chest' && name === 'minecraft:trapped_chest') return name;
  if (data.kind === 'spawner') return 'minecraft:mob_spawner';
  return `minecraft:${data.kind}`;
}

/** 所有容器共用的白名单读取器。输入条数在过滤前计数，未知字段仅计数，不进入结构数据。 */
export class BlockEntityReader {
  skippedEntities = 0;
  skippedFields = 0;
  private count = 0;
  constructor(private readonly volume: number) {}

  private fields(c: NbtCompound | undefined, known: string[]): void {
    if (c) for (const key of c.keys()) if (!known.includes(key)) this.skippedFields++;
  }

  private resource(value: NbtValue | undefined): string | undefined {
    const raw = nbtString(value);
    if (raw && raw.length > 256) tooLarge();
    const id = raw && normalizeResourceId(raw);
    if (id && id.length > 256) tooLarge();
    if (value !== undefined && !id) this.skippedFields++;
    return id || undefined;
  }

  private compound(value: NbtValue | undefined): NbtCompound | undefined {
    const c = nbtCompound(value);
    if (value !== undefined && !c) this.skippedFields++;
    return c;
  }

  private list(value: NbtValue | undefined): readonly NbtValue[] {
    const list = nbtList(value);
    if (value !== undefined && !list) this.skippedFields++;
    return list?.items ?? [];
  }

  private spawnEntity(value: NbtValue | undefined): string | undefined {
    const spawn = this.compound(value);
    if (!spawn) return undefined;
    const nested = spawn.has('entity');
    const entity = nested ? this.compound(spawn.get('entity')) : spawn;
    if (nested) this.fields(spawn, ['entity']);
    this.fields(entity, ['id']);
    if (entity && !entity.has('id')) this.skippedFields++;
    return this.resource(entity?.get('id'));
  }

  private trialSpawn(c: NbtCompound): { entity?: string; config?: string } {
    let entity = this.spawnEntity(c.get('spawn_data'));
    const normal = c.get('normal_config');
    if (typeof normal === 'string') {
      const config = this.resource(normal);
      return { ...(entity && { entity }), ...(config && { config }) };
    }
    if (entity) {
      if (normal !== undefined) this.skippedFields++;
      return { entity };
    }
    const config = this.compound(normal);
    this.fields(config, ['spawn_potentials']);
    // 只保留一个展示生物。没有当前生物时按文件顺序取第一个有效候选。
    for (const value of this.list(config?.get('spawn_potentials'))) {
      if (entity) { this.skippedFields++; continue; }
      const entry = this.compound(value);
      this.fields(entry, ['data']);
      if (entry && !entry.has('data')) this.skippedFields++;
      entity = this.spawnEntity(entry?.get('data'));
    }
    return entity ? { entity } : {};
  }

  private ominous(c: NbtCompound): { ominous?: boolean } {
    const v = c.get('ominous') ?? c.get('is_ominous');
    if (v === 0 || v === 1) return { ominous: v === 1 };
    if (v !== undefined) this.skippedFields++;
    return {};
  }

  private item(c: NbtCompound, slotted: boolean): z.infer<typeof itemStack> | undefined {
    this.fields(c, slotted ? ['Slot', 'id', 'count', 'Count'] : ['id', 'count', 'Count']);
    if (!c.has('id')) this.skippedFields++;
    const id = this.resource(c.get('id'));
    const count = c.get('count') ?? c.get('Count') ?? 1;
    if (typeof count !== 'number' || !Number.isInteger(count) || count < 1 || count > MAX_ITEM_COUNT) {
      this.skippedFields++;
      return undefined;
    }
    return id ? { id, count } : undefined;
  }

  private campfire(value: NbtValue | undefined): z.infer<typeof campfireItems> {
    const items: z.infer<typeof campfireItems> = [null, null, null, null];
    for (const entry of this.list(value)) {
      const c = this.compound(entry);
      if (!c) continue;
      const index = nbtNumber(c.get('Slot'));
      if (index === undefined || !Number.isInteger(index) || index < 0 || index >= items.length) {
        this.skippedFields++;
        continue;
      }
      const item = this.item(c, true);
      if (item) {
        if (items[index]) this.skippedFields++;
        items[index] = item;
      }
    }
    return items;
  }

  private color(value: NbtValue | undefined): DyeColor | undefined {
    const color = typeof value === 'number' ? DyeColorSchema.options[value] : DyeColorSchema.safeParse(value).data;
    if (value !== undefined && color === undefined) this.skippedFields++;
    return color;
  }

  // 只拼接 text、extra 和组件数组。嵌套字符串是字面量，不再当 JSON 解一次。
  private text(value: NbtValue | undefined, max: number): string {
    let root: unknown = nbtList(value)?.items ?? value;
    if (typeof value === 'string' && /^\s*[[{"]/.test(value)) {
      try { root = JSON.parse(value); } catch { /* 普通字符串 */ }
    }
    let result = '';
    const visit = (node: unknown, depth: number): void => {
      if (depth > 64) tooLarge();
      if (typeof node === 'string') {
        result += node;
        if (result.length > 2 * max) tooLarge();
      } else if (Array.isArray(node)) {
        for (const child of node) visit(child, depth + 1);
      } else if (node instanceof Map) {
        this.fields(node, ['text', 'extra']);
        visit(node.get('text'), depth + 1);
        visit(nbtList(node.get('extra'))?.items, depth + 1);
      } else if (typeof node === 'object' && node !== null) {
        const obj = node as Record<string, unknown>;
        this.skippedFields += Object.keys(obj).filter((k) => k !== 'text' && k !== 'extra').length;
        visit(obj.text, depth + 1);
        visit(obj.extra, depth + 1);
      }
    };
    visit(root, 0);
    if ([...result].length > max) tooLarge();
    return result;
  }

  private signSide(c: NbtCompound | undefined, legacy?: NbtCompound): z.infer<typeof side> {
    this.fields(c, ['messages', 'color', 'has_glowing_text']);
    const messages = nbtList(c?.get('messages'))?.items ?? [];
    if (messages.length > 4) tooLarge();
    const get = (i: number) => this.text(c ? messages[i] : legacy?.get(`Text${i + 1}`), 90);
    return { messages: [get(0), get(1), get(2), get(3)], color: this.color(c?.get('color') ?? legacy?.get('Color')) ?? 'black', glowing: !!nbtNumber(c?.get('has_glowing_text') ?? legacy?.get('GlowingText')) };
  }

  read(c: NbtCompound | undefined, state: string | undefined, id?: string): BlockEntityData | undefined {
    if (++this.count > Math.min(this.volume, MAX_BLOCK_ENTITIES)) tooLarge();
    const rawId = id ?? nbtString(c?.get('id') ?? c?.get('Id'));
    const entity = rawId?.toLowerCase().replace(/^minecraft:/, '');
    const kind = entity === 'hanging_sign' ? 'sign' : entity === 'trapped_chest' ? 'chest' : entity ?? (state && kindFromState(state));
    if (!c || !state || state === 'minecraft:air') { this.skippedEntities++; return undefined; }
    const known = ['id', 'Id', 'Pos', 'x', 'y', 'z'];
    const components = nbtCompound(c.get('components'));
    const componentKeys: string[] = [];
    const component = (key: string) => { componentKeys.push(key); return components?.get(key); };
    const name = () => {
      known.push('CustomName', 'custom_name');
      const v = component('minecraft:custom_name') ?? c.get('CustomName') ?? c.get('custom_name');
      return v === undefined ? {} : { customName: this.text(v, 256) };
    };
    let data: BlockEntityData;
    switch (kind) {
      case 'banner': {
        known.push('patterns', 'Patterns');
        const layers = nbtList(component('minecraft:banner_patterns') ?? c.get('patterns') ?? c.get('Patterns'))?.items ?? [];
        if (layers.length > 16) tooLarge();
        const patterns: { pattern: string; color: DyeColor }[] = [];
        for (const layer of layers) {
          const p = nbtCompound(layer);
          this.fields(p, ['pattern', 'color', 'Pattern', 'Color']);
          const old = nbtString(p?.get('Pattern'));
          const key = p?.get('pattern') ?? (old && legacyPatterns.get(old));
          if (key === undefined) this.skippedFields++;
          const pattern = this.resource(key);
          const colorValue = p?.get('color') ?? p?.get('Color');
          if (colorValue === undefined) this.skippedFields++;
          const color = this.color(colorValue);
          if (color && pattern) patterns.push({ pattern, color });
        }
        data = { kind, patterns, ...name() };
        break;
      }
      case 'sign':
        known.push('front_text', 'back_text', 'is_waxed', 'Color', 'GlowingText', 'Text1', 'Text2', 'Text3', 'Text4');
        data = { kind, front: this.signSide(nbtCompound(c.get('front_text')), c), back: this.signSide(nbtCompound(c.get('back_text'))), waxed: !!nbtNumber(c.get('is_waxed')) };
        break;
      case 'decorated_pot': {
        known.push('sherds', 'shards');
        const faces = nbtList(component('minecraft:pot_decorations') ?? c.get('sherds') ?? c.get('shards'))?.items ?? [];
        if (faces.length > 4) tooLarge();
        const get = (i: number) => this.resource(faces[i]) ?? 'minecraft:brick';
        data = { kind, sherds: [get(0), get(1), get(2), get(3)] };
        break;
      }
      case 'skull': {
        known.push('profile', 'SkullOwner', 'ExtraType', 'note_block_sound');
        const v = component('minecraft:profile') ?? c.get('profile') ?? c.get('SkullOwner') ?? c.get('ExtraType');
        const profile = nbtCompound(v);
        this.fields(profile, ['name', 'Name']);
        const profileName = nbtString(profile?.get('name') ?? profile?.get('Name') ?? v);
        const noteBlockSound = this.resource(component('minecraft:note_block_sound') ?? c.get('note_block_sound'));
        data = { kind, ...(profileName !== undefined ? { profileName } : {}), ...(noteBlockSound ? { noteBlockSound } : {}) };
        break;
      }
      case 'chest':
      case 'bed':
      case 'shulker_box':
        data = { kind, ...name() };
        break;
      case 'mobspawner':
      case 'mob_spawner':
      case 'spawner': {
        known.push('SpawnData', 'EntityId');
        const entity = this.spawnEntity(c.get('SpawnData')) ?? this.resource(c.get('EntityId'));
        data = { kind: 'spawner', ...(entity && { entity }) };
        break;
      }
      case 'trial_spawner': {
        known.push('normal_config', 'spawn_data', 'ominous', 'is_ominous');
        data = { kind, ...this.trialSpawn(c), ...this.ominous(c) };
        break;
      }
      case 'vault': {
        known.push('shared_data', 'ominous', 'is_ominous');
        const shared = this.compound(c.get('shared_data'));
        this.fields(shared, ['display_item']);
        const stack = this.compound(shared?.get('display_item'));
        const displayItem = stack?.size ? this.item(stack, false) : undefined;
        data = { kind, ...(displayItem && { displayItem }), ...this.ominous(c) };
        break;
      }
      case 'campfire':
        known.push('Items');
        data = { kind, items: this.campfire(c.get('Items')) };
        break;
      default: this.skippedEntities++; return undefined;
    }
    if (components) { known.push('components'); this.fields(components, componentKeys); }
    this.fields(c, known);
    if (!BlockEntityDataSchema.safeParse(data).success) tooLarge();
    return data;
  }
}
