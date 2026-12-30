// 根据真正的落脚点写时间轴事件。仅引用本机已有的事件名，不取回或内嵌游戏素材。
import { z } from 'zod';
import { compositionPath } from './composition-time';
import { contactHash, contactInput, rememberSpan, type ContactRange } from './contact-tracks';
import { round, type EaseEval } from './edit';
import type { Ground } from './ground';
import { solveFootfalls, type Footfall, type LimbError } from './limbs';
import { docDuration } from './resolve';
import { LAYER_ID_RE, MAX_ANIMATION_DURATION, MAX_ANIMATION_MARKERS, MAX_AUDIO_TRACKS, MAX_SOUNDS, type AnimationDoc, type AnimSound, type ContactBake } from './schema';

const time = z.number().min(0).max(MAX_ANIMATION_DURATION);
export const FootRequestSchema = z.strictObject({
  layer: z.string().regex(LAYER_ID_RE),
  from: time.optional(), to: time.optional(),
  feet: z.boolean().default(true), markers: z.boolean().default(false), sounds: z.boolean().default(false),
  keep: z.boolean().default(true),
  gain: z.number().min(0).max(2).default(0.7), track: z.int().min(1).max(MAX_AUDIO_TRACKS).default(1),
  sound: z.string().max(256).regex(/^[a-z0-9_.-]+:[a-z0-9_./-]+$/).optional(),
}).refine((r) => (r.feet || r.markers || r.sounds) && (r.from ?? 0) < (r.to ?? Infinity));
export type FootRequest = z.infer<typeof FootRequestSchema>;
export type FootError = LimbError | 'remap' | 'missing' | 'noEvents' | 'markerLimit' | 'soundLimit';
type Marker = NonNullable<AnimationDoc['markers']>[number];
type RecordEntry = NonNullable<ContactBake['sounds']>[number];

/** 资源包可以直接定义 block.<方块名>.step。没有时按材质尝试通用脚步声。 */
const GROUPS: readonly [RegExp, string][] = [
  [/(?:wool|carpet)$/, 'wool'],
  [/(?:snow|snow_block)$/, 'snow'],
  [/(?:gravel|dirt|dirt_path|farmland|podzol|mycelium|coarse_dirt)$/, 'gravel'],
  [/(?:grass|grass_block|leaves|vine|hay_block|fern)$/, 'grass'],
  [/(?:^|_)sand$/, 'sand'],
  [/(?:cherry|bamboo|mangrove|acacia|spruce|jungle|oak|birch|pale_oak|crimson|warped)(?:_|$)|(?:_planks|_wood|_log|bookshelf|barrel|chest|crafting_table)$/, 'wood'],
  [/(?:iron_block|gold_block|chain|anvil|iron_bars|heavy_core|iron_door|iron_trapdoor|rail)$/, 'metal'],
  [/copper/, 'copper'],
  [/(?:honey_block|honeycomb_block)$/, 'honey_block'],
  [/slime_block$/, 'slime_block'],
  [/(?:moss|moss_block)$/, 'moss'],
  [/mud/, 'mud'],
  [/deepslate/, 'deepslate'],
  [/amethyst/, 'amethyst_block'],
  [/glass/, 'glass'],
  [/nether_brick/, 'nether_bricks'],
  [/netherrack/, 'netherrack'],
  [/basalt/, 'basalt'],
];

export function stepSound(block: string | null, available: ReadonlySet<string>): string | null {
  const [namespace, name] = block?.split(':') ?? [];
  if (name) {
    const own = `${namespace}:block.${name}.step`;
    if (available.has(own)) return own;
    const group = GROUPS.find(([pattern]) => pattern.test(name))?.[1];
    const match = group && `minecraft:block.${group}.step`;
    if (match && available.has(match)) return match;
  }
  return available.has('minecraft:block.stone.step') ? 'minecraft:block.stone.step' : null;
}

/** 只替换这个角色在指定区间内写下的事件。保留移动、调音量、改标签和主动删除的结果。 */
function replaceEvents<T extends { id?: string | undefined }>(
  all: T[], records: RecordEntry[], fresh: { item: T; t: number }[], owner: string, range: ContactRange, keep: boolean,
) {
  const old = new Map(all.map((item) => [item.id, item]));
  const remove = new Set<string>();
  const protectedIds = new Set<string>();
  const remembered: RecordEntry[] = [];
  for (const [id, t, hash] of records) {
    if (!id.startsWith(owner)) continue;
    if (t < range.from || t >= range.to) {
      remembered.push([id, t, hash]);
      continue;
    }
    const item = old.get(id);
    if (keep && (!item || contactHash(item) !== hash)) protectedIds.add(id);
    else remove.add(id);
  }
  const items = all.filter((item) => !item.id || !remove.has(item.id));
  const seen = new Set(remembered.map(([id]) => id));
  let written = 0;
  for (const { item, t } of fresh) {
    const id = item.id!;
    if (seen.has(id)) continue;
    if (!protectedIds.has(id)) {
      if (old.has(id) && !remove.has(id)) continue;
      items.push(item);
      written++;
    }
    seen.add(id);
    remembered.push([id, t, contactHash(item)]);
  }
  return { items, remembered, written, protectedCount: protectedIds.size };
}

export function footEvents(
  source: AnimationDoc, request: FootRequest, solve: EaseEval, ground: Ground | null, available: ReadonlySet<string>,
  label: (step: Footfall) => string,
): { doc: AnimationDoc; count: number; markers: number; sounds: number; protectedCount: number } | { error: FootError } {
  const { layer: id, keep } = request;
  const path = compositionPath(source, id);
  // 重映射可能冻结、倒放或多次经过同一步。不能唯一确定主时间轴上的事件时拒绝，IK 仍然可以单独做。
  if ((request.markers || request.sounds) && path.some((g) => g.remap)) return { error: 'remap' };
  const duration = docDuration(source);
  const end = path.at(-1)?.length ?? duration;
  const result = solveFootfalls(source, id, { from: request.from, to: Math.min(end, request.to ?? end) }, solve, ground, request.feet, keep);
  if ('error' in result) return result;
  const { doc, range, steps } = result;
  const role = doc.layers.find((l) => l.id === id);
  if (role?.type !== 'player' && role?.type !== 'entity') return { error: 'layer' };
  const bake = role.contacts ??= { spans: [], tracks: {} };
  const input = contactInput(doc, id);
  const owner = `ft-${contactHash(id)}-`;
  const falls = steps.flatMap((step) => {
    let at = step.t;
    for (let i = path.length - 1; i >= 0; i--) {
      const g = path[i]!;
      if (at < 0 || at >= (g.length ?? Infinity)) return [];
      at += g.offset ?? 0;
      if (at < (g.from ?? 0) || at >= (g.to ?? Infinity)) return [];
    }
    if (at < 0 || at >= duration) return [];
    const key = owner + (step.foot === 'rightFoot' ? 'r' : 'l') + Math.round(step.t * 1e4).toString(36);
    return [{ step, key, at: round(at) }];
  });
  if ((request.markers || request.sounds) && !falls.length) return { error: 'noEvents' };
  let markers = 0;
  let sounds = 0;
  let protectedCount = 0;
  if (request.markers) {
    const fresh = falls.map(({ step, key, at }) => ({
      t: step.t, item: { id: key, t: at, label: label(step).slice(0, 60), tagColor: step.foot === 'leftFoot' ? 'blue' : 'green' } satisfies Marker,
    }));
    const r = replaceEvents<Marker>(doc.markers ?? [], bake.markers ?? [], fresh, owner, range, keep);
    if (r.items.length > MAX_ANIMATION_MARKERS || r.remembered.length > MAX_ANIMATION_MARKERS) return { error: 'markerLimit' };
    if (!rememberSpan(bake, 'markers', range, input)) return { error: 'tooMany' };
    doc.markers = r.items;
    bake.markers = r.remembered;
    markers = r.written;
    protectedCount += r.protectedCount;
  }
  if (request.sounds) {
    const fresh = [];
    for (const { step, key, at } of falls) {
      const sound = request.sound ?? stepSound(step.block, available);
      if (!sound || !available.has(sound)) return { error: 'missing' };
      const rate = step.foot === 'leftFoot' ? 0.98 : 1.02;
      fresh.push({ t: step.t, item: { id: key, at, sound, gain: request.gain, rate, track: request.track } satisfies AnimSound });
    }
    const r = replaceEvents<AnimSound>(doc.sounds, bake.sounds ?? [], fresh, owner, range, keep);
    if (r.items.length > MAX_SOUNDS || r.remembered.length > MAX_SOUNDS) return { error: 'soundLimit' };
    if (!rememberSpan(bake, 'sounds', range, input)) return { error: 'tooMany' };
    doc.sounds = r.items;
    bake.sounds = r.remembered;
    bake.override = !!request.sound;
    sounds = r.written;
    protectedCount += r.protectedCount;
  }
  return { doc, count: steps.length, markers, sounds, protectedCount };
}
