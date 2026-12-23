import type { BlockEntityData } from './block-entity';
import { z } from 'zod';
import { canonicalBlockState, parseBlockState } from './structure';
import { dataId, limit } from './jigsaw-data';

const probability = z.number().min(0).max(1);
const stateProps = z.record(z.string(), z.string()).default({});
/** 三种写法：字符串；{ id, properties }（26.4 起，没有属性时直接写成字符串）；{ Name, Properties }（之前） */
const stateSchema = z.union([
  z.string().max(4096),
  z.object({ id: dataId, properties: stateProps }).transform((v) => canonicalBlockState({ name: v.id, props: v.properties })),
  z.object({ Name: dataId, Properties: stateProps }).transform((v) => canonicalBlockState({ name: v.Name, props: v.Properties })),
]).transform((v, ctx) => {
  const state = parseBlockState(v);
  if (state) return canonicalBlockState(state);
  ctx.addIssue({ code: 'custom', message: '非法方块状态' });
  return z.NEVER;
});
const predicate = z.discriminatedUnion('predicate_type', [
  z.object({ predicate_type: z.literal('minecraft:always_true') }),
  z.object({ predicate_type: z.literal('minecraft:block_match'), block: dataId }),
  z.object({ predicate_type: z.literal('minecraft:random_block_match'), block: dataId, probability }),
]);
const rule = z.object({ input_predicate: predicate, location_predicate: predicate.optional(), position_predicate: z.object({ predicate_type: z.literal('minecraft:always_true') }).optional(), output_state: stateSchema });
const count = z.int().min(0).max(1000000);
const cap = z.union([count, z.object({ type: z.literal('minecraft:constant'), value: count }).transform((v) => v.value), z.object({ type: z.literal('minecraft:uniform'), min_inclusive: count, max_inclusive: count }).refine((v) => v.max_inclusive >= v.min_inclusive)]);
const blockSet = z.union([dataId, z.string().startsWith('#').max(257).transform((s) => `#${dataId.parse(s.slice(1))}`), z.array(dataId).max(4096)]);
export type BlockTags = ReadonlyMap<string, ReadonlySet<string>>;
export type Processor =
  | { type: 'ignore'; blocks: Set<string> }
  | { type: 'rot'; integrity: number; blocks?: string | ReadonlySet<string> | undefined }
  | { type: 'protected'; tag: string }
  | { type: 'gravity'; offset: number }
  | { type: 'capped'; limit: z.infer<typeof cap>; delegate: Processor }
  | { type: 'rule'; rules: z.infer<typeof rule>[] };
export function parseProcessors(values: unknown[]) {
  let skipped = 0;
  function parse(raw: unknown, depth: number): Processor | null {
    if (depth > 8) limit();
    const { processor_type: type } = z.object({ processor_type: dataId }).parse(raw);
    switch (type) {
      case 'minecraft:block_ignore': {
        const { blocks } = z.object({ blocks: z.array(stateSchema).max(4096) }).parse(raw);
        return { type: 'ignore', blocks: new Set(blocks.map(nameOf)) };
      }
      case 'minecraft:block_rot': {
        const v = z.object({ integrity: probability.default(1), rottable_blocks: blockSet.optional() }).parse(raw);
        return { type: 'rot', integrity: v.integrity, blocks: Array.isArray(v.rottable_blocks) ? new Set(v.rottable_blocks) : v.rottable_blocks };
      }
      case 'minecraft:protected_blocks': {
        const tag = dataId.parse(z.object({ value: z.string() }).parse(raw).value.replace(/^#/, ''));
        return { type: 'protected', tag };
      }
      case 'minecraft:gravity': return { type: 'gravity', offset: z.object({ offset: z.int().min(-256).max(256).default(0) }).parse(raw).offset };
      case 'minecraft:capped': {
        const v = z.object({ limit: cap, delegate: z.unknown() }).parse(raw);
        const delegate = parse(v.delegate, depth + 1);
        return delegate && { type: 'capped', limit: v.limit, delegate };
      }
      case 'minecraft:rule': {
        const { rules } = z.object({ rules: z.array(z.unknown()).max(512) }).parse(raw);
        const supported = rules.flatMap((r) => {
          const parsed = rule.safeParse(r);
          if (parsed.success) return [parsed.data];
          skipped++;
          return [];
        });
        return { type: 'rule', rules: supported };
      }
      default: skipped++; return null;
    }
  }
  return { processors: values.flatMap((v) => parse(v, 0) ?? []), skipped };
}
export type Processors = ReturnType<typeof parseProcessors>;
export function processorTag(p: Processor): string | null {
  if (p.type === 'capped') return processorTag(p.delegate);
  if (p.type === 'protected') return p.tag;
  return p.type === 'rot' && typeof p.blocks === 'string' && p.blocks.startsWith('#') ? p.blocks.slice(1) : null;
}
function nameOf(state: string) { return state.split('[', 1)[0]!; }
function matches(test: z.infer<typeof predicate> | undefined, state: string, random: () => number) {
  return !test || test.predicate_type === 'minecraft:always_true' || (nameOf(state) === test.block && (test.predicate_type === 'minecraft:block_match' || random() < test.probability));
}
export interface PlacementCell { x: number; y: number; z: number; localY: number; state: string; entity?: BlockEntityData }
/** 处理器按文件顺序执行；capped 每次放置重新抽样并只计实际改动的格。 */
export function processCells(cells: PlacementCell[], processors: Processor[], tags: BlockTags, existing: (cell: PlacementCell) => string, random: () => number, spend: (n: number) => void) {
  function run(p: Processor, input: PlacementCell[], maximum: number): PlacementCell[] {
    spend(input.length);
    if (p.type === 'capped') {
      const n = typeof p.limit === 'number' ? p.limit : p.limit.min_inclusive + Math.floor(random() * (1 + p.limit.max_inclusive - p.limit.min_inclusive));
      const shuffled = input.slice();
      for (let i = shuffled.length - 1; i > 0; i--) {
        const j = Math.floor(random() * (i + 1));
        [shuffled[i], shuffled[j]] = [shuffled[j]!, shuffled[i]!];
      }
      return run(p.delegate, shuffled, Math.min(maximum, n));
    }
    let changes = 0;
    return input.filter((c) => {
      if (changes >= maximum) return true;
      const name = nameOf(c.state);
      switch (p.type) {
        case 'ignore': if (!p.blocks.has(name)) return true; break;
        case 'protected': if (!tags.get(p.tag)?.has(nameOf(existing(c)))) return true; break;
        case 'rot': {
          const set = p.blocks;
          if (set !== undefined) {
            const applies = typeof set === 'string' ? (set.startsWith('#') ? tags.get(set.slice(1))?.has(name) : set === name) : set.has(name);
            if (!applies) return true;
          }
          if (random() < p.integrity) return true;
          break;
        }
        case 'gravity': {
          const y = Math.min(c.y, c.localY + Math.max(0, p.offset));
          if (y !== c.y) {
            c.y = y;
            changes++;
          }
          return true;
        }
        case 'rule': {
          spend(p.rules.length);
          const match = p.rules.find((r) => matches(r.input_predicate, c.state, random) && matches(r.location_predicate, existing(c), random));
          if (match && match.output_state !== c.state) {
            if (nameOf(match.output_state) !== name) delete c.entity;
            c.state = match.output_state;
            changes++;
          }
          return true;
        }
      }
      changes++;
      return false;
    });
  }
  for (const p of processors) cells = run(p, cells, Infinity);
  return cells;
}
