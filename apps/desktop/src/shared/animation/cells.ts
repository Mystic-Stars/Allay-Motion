// 方块格图层和方块的开合（docs/animation-editor.md 12.12）：一键写好的关键帧、找到或新建一格。纯函数，命令、MCP 和测试共用。
import { canonicalBlockState, parseBlockState, type StructureData } from '@allay/assets';
import { propValue, round, type EaseEval } from './edit';
import { uniqueLayerId } from './layers';
import { resolveDoc } from './resolve';
import { formatStateProps } from './scene3d';
import { cloneJson } from './share';
import { isKeyed, LayerSchema, MAX_KEYS, MAX_LAYERS, type AnimEasing, type AnimationDoc, type Keyframe, type Layer, type Track } from './schema';

/** 怎么开：门一类绕合页甩开，盖子（箱子、潜影盒），拉杆，按钮按下去再弹起来，换样子（木桶） */
export const OPENINGS = ['door', 'lid', 'lever', 'button', 'swap'] as const;
export type OpeningKind = (typeof OPENINGS)[number];
export const CELL_MOTIONS = ['open', 'close', 'hide', 'show'] as const;
export type CellMotion = (typeof CELL_MOTIONS)[number];

/** 这个方块状态怎么开合；不能开合的为 null。认法和引擎的 openStates 一样：看有哪些状态，箱子和潜影盒没有这种状态，看名字 */
export function openingKind(state: string): OpeningKind | null {
  const b = parseBlockState(state);
  if (!b) return null;
  if (/(^|[:_])(chest|shulker_box)$/.test(b.name)) return 'lid';
  if ('face' in b.props && 'powered' in b.props) return /button$/.test(b.name) ? 'button' : 'lever';
  if (!('open' in b.props)) return null;
  return 'hinge' in b.props || 'in_wall' in b.props || 'half' in b.props ? 'door' : 'swap';
}
/** 只知道方块 ID、不知道状态时（方块图层没写状态）：原版的名字 */
export function openingOfBlock(id: string): OpeningKind | null {
  if (/(_door|_trapdoor|_fence_gate)$/.test(id)) return 'door';
  if (/(^|[:_])(chest|shulker_box)$/.test(id)) return 'lid';
  if (/_button$/.test(id)) return 'button';
  if (/:lever$/.test(id)) return 'lever';
  return /:barrel$/.test(id) ? 'swap' : null;
}

type Step = readonly [after: number, v: number, ease?: AnimEasing];
/**
 * 从 from 开到（合到）头的关键帧：after 是离开始多少秒，ease 是到下一帧怎么走。
 * 门推开时先快后慢，甩过头一点再稳住；盖子重，起步慢；关的时候越落越快，碰到框弹一下
 */
const MOTIONS: Record<Exclude<OpeningKind, 'swap'>, Record<'open' | 'close', (from: number) => Step[]>> = {
  door: {
    open: (from) => [[0, from, [0.3, 0, 0.25, 1]], [0.36, 1.045, 'quadInOut'], [0.54, 0.99, 'quadInOut'], [0.68, 1]],
    close: (from) => [[0, from, [0.45, 0, 0.9, 0.75]], [0.3, 0, 'quadOut'], [0.37, 0.05, 'quadIn'], [0.45, 0]],
  },
  lid: {
    open: (from) => [[0, from, [0.42, 0, 0.2, 1]], [0.5, 1.05, 'quadInOut'], [0.72, 0.985, 'quadInOut'], [0.88, 1]],
    close: (from) => [[0, from, [0.5, 0, 0.95, 0.6]], [0.36, 0, 'quadOut'], [0.43, 0.06, 'quadIn'], [0.5, 0, 'quadOut'], [0.53, 0.015, 'quadIn'], [0.57, 0]],
  },
  lever: {
    open: (from) => [[0, from, [0.55, 0, 0.3, 1]], [0.16, 1.06, 'quadInOut'], [0.24, 1]],
    close: (from) => [[0, from, [0.55, 0, 0.3, 1]], [0.16, -0.06, 'quadInOut'], [0.24, 0]],
  },
  // 按下去是一整下：石头按钮按住 1 秒弹回来
  button: {
    open: (from) => [[0, from, 'quadIn'], [0.07, 1], [1, 1, 'quadOut'], [1.1, 0]],
    close: (from) => [[0, from, 'quadOut'], [0.1, 0]],
  },
};

/** 这一下要多久（秒） */
export const motionSpan = (kind: OpeningKind, motion: 'open' | 'close'): number => (kind === 'swap' ? 0 : MOTIONS[kind][motion](0).at(-1)![0]);

/** t 之后的关键帧；t 正在一段动作中间（开到一半又关）时，那段动作剩下的不要 */
function after(keys: readonly Keyframe[], t: number): Keyframe[] {
  const rest = keys.filter((k) => k.t > t + 1e-6);
  let from = keys.findLast((k) => k.t <= t + 1e-6);
  if (from && from.t > t - 1e-6) return rest;
  while (from && rest[0] && from.ease !== 'hold' && from.v !== rest[0].v) from = rest.shift();
  return rest;
}
/** 把 [t, t + 跨度] 里的关键帧换成这一段；前面原来没有关键帧时，前面保持 rest */
function splice(track: Track | undefined, t: number, steps: readonly Step[]): Track {
  const at = round(t);
  const end = round(t + steps.at(-1)![0]);
  const old = isKeyed(track) ? track.keys : [];
  const fresh = steps.map(([after, v, ease]): Keyframe => ({ t: round(at + after), v: round(v), ...(ease !== undefined && { ease }) }));
  // 离开这一段以后到下一个关键帧之间停住：接着的动作（关门）从那时才开始
  const next = after(old, at).filter((k) => k.t > end + 1e-6);
  if (next.length > 0 && fresh.at(-1)!.ease === undefined) fresh.at(-1)!.ease = 'hold';
  const before = old.filter((k) => k.t < at - 1e-6).map((k) => ({ ...k }));
  const last = before.at(-1);
  if (last && last.ease !== 'hold' && last.v === fresh[0]!.v) last.ease = 'hold';
  return { ...(isKeyed(track) && track.loop ? { loop: track.loop } : {}), keys: [...before, ...fresh, ...next] };
}

/** 打开、关上：current 是 t 那一刻的开合。不能写（绑定到参数、关键帧太多）时为 null */
export function openingTrack(track: Track | undefined, kind: OpeningKind, motion: 'open' | 'close', t: number, current: number): Track | null {
  if (track !== undefined && typeof track !== 'number' && !isKeyed(track)) return null;
  const to = motion === 'open' ? 1 : 0;
  const next = kind === 'swap' ? step(track, t, current, to) : splice(track, t, MOTIONS[kind][motion](current));
  return isKeyed(next) && next.keys.length > MAX_KEYS ? null : next;
}
/** 从 t 起一下子变成 to */
function step(track: Track | undefined, t: number, current: number, to: number): Track {
  if (t <= 1e-6) return isKeyed(track) ? splice(track, 0, [[0, to, 'hold']]) : to;
  const keyed = isKeyed(track) && track.keys.some((k) => k.t < t - 1e-6);
  return splice(keyed ? track : { keys: [{ t: 0, v: round(current), ease: 'hold' }, ...(isKeyed(track) ? track.keys : [])] }, t, [[0, to, 'hold']]);
}
/** 隐藏、出现：t 那一刻起不画、画出来 */
export function visibleTrack(track: Track | undefined, motion: 'hide' | 'show', t: number): Track | null {
  if (track !== undefined && typeof track !== 'number' && !isKeyed(track)) return null;
  // 出现之前是藏着的
  const base = track === undefined && motion === 'show' ? 0 : typeof track === 'number' ? track : 1;
  const next = step(track, t, motion === 'show' ? 0 : base, motion === 'show' ? 1 : 0);
  return isKeyed(next) && next.keys.length > MAX_KEYS ? null : next;
}

type Cell = Extract<Layer, { type: 'cell' }>;
export const cellsOf = (doc: Pick<AnimationDoc, 'layers'>, structure: string): Cell[] => doc.layers.filter((l): l is Cell => l.type === 'cell' && l.parent === structure);

/** 这一格的图层，没有就加一个（放在结构和它已有的格子上面）。放不下时为 null */
export function withCell(doc: AnimationDoc, structure: string, at: readonly [number, number, number], name: string): { doc: AnimationDoc; id: string } | null {
  const old = cellsOf(doc, structure).find((l) => l.at.every((v, k) => v === at[k]));
  if (old) return { doc, id: old.id };
  if (doc.layers.length >= MAX_LAYERS || doc.layers.find((l) => l.id === structure)?.type !== 'structure') return null;
  const next = cloneJson(doc);
  const id = uniqueLayerId(next, 'cell');
  const above = next.layers.findLastIndex((l) => l.id === structure || (l.type === 'cell' && l.parent === structure));
  next.layers.splice(above + 1, 0, LayerSchema.parse({ id, type: 'cell', name: name.trim().slice(0, 60) || 'Block', parent: structure, at: [...at], props: {} }));
  return { doc: next, id };
}

const stateSuffix = (state: Readonly<Record<string, string>> | undefined) => (state && Object.keys(state).length > 0 ? `[${formatStateProps(state).replace(/, /g, ',')}]` : '');
/** 结构里这一格的方块状态；不在里面时为 null，空气为 minecraft:air */
export function stateAt(data: Pick<StructureData, 'size' | 'palette' | 'blocks'>, [x, y, z]: readonly [number, number, number]): string | null {
  const [X, Y, Z] = data.size;
  return x < 0 || y < 0 || z < 0 || x >= X || y >= Y || z >= Z ? null : data.palette[data.blocks[(y * Z + z) * X + x]!]!;
}
/** 方块图层、方块格图层画的是什么方块状态：格子没换过方块时照结构里的（data 没有时为 null） */
export function blockStateOf(layer: Layer, data: Parameters<typeof stateAt>[0] | null): string | null {
  const own = (block: string) => `${block}${layer.type !== 'block' && layer.type !== 'cell' ? '' : stateSuffix(layer.state)}`;
  if (layer.type === 'block') return typeof layer.block === 'string' ? own(layer.block) : null;
  if (layer.type !== 'cell') return null;
  if (layer.block) return own(layer.block);
  const state = data && stateAt(data, layer.at);
  if (!state || !layer.state) return state;
  const b = parseBlockState(state);
  return b && canonicalBlockState({ name: b.name, props: { ...b.props, ...layer.state } });
}
/** 这个图层怎么开合；不能开合、还不知道是什么方块时为 null */
export function openingOfLayer(layer: Layer, data: Parameters<typeof stateAt>[0] | null): OpeningKind | null {
  const state = blockStateOf(layer, data);
  return state === null ? null : (openingKind(state) ?? openingOfBlock(parseBlockState(state)?.name ?? ''));
}
/** 原来就开着的 */
const isOpen = (state: string): boolean => /[[,](open|powered)=true/.test(state);

export type BlockMotionError = 'layer' | 'locked' | 'at' | 'cell' | 'repeat' | 'opens' | 'linked' | 'limit';
export interface BlockMotion {
  motion: CellMotion;
  t: number;
  /** 图层是结构时：哪一格 */
  at?: readonly [number, number, number] | undefined;
}
/**
 * 一键打开、关上、隐藏、出现：在 t 处给方块格图层或方块图层写关键帧；给的是结构图层时动 at 那一格，还没有图层就加上。
 * data 是那个结构的内容；nameOf 给新图层取名
 */
export function applyBlockMotion(source: AnimationDoc, id: string, { motion, t, at }: BlockMotion, ease: EaseEval, data: Parameters<typeof stateAt>[0] | null, nameOf: (state: string) => string): { doc: AnimationDoc; id: string; added: boolean } | { error: BlockMotionError } {
  let doc = source;
  let target = doc.layers.find((l) => l.id === id);
  if (!target || (target.type !== 'structure' && target.type !== 'cell' && target.type !== 'block')) return { error: 'layer' };
  let added = false;
  if (target.type === 'structure') {
    if (target.locked) return { error: 'locked' };
    if (!at) return { error: 'at' };
    if (target.repeat) return { error: 'repeat' };
    const state = data && stateAt(data, at);
    if (!state || parseBlockState(state)?.name === 'minecraft:air') return { error: 'cell' };
    const made = withCell(doc, id, at, nameOf(state));
    if (!made) return { error: 'limit' };
    added = made.doc !== doc;
    doc = made.doc;
    target = doc.layers.find((l) => l.id === made.id)!;
  }
  if (target.locked) return { error: 'locked' };
  const prop = motion === 'open' || motion === 'close' ? 'open' : 'opacity';
  if (target.links?.[prop]) return { error: 'linked' };
  const layer = doc.layers.indexOf(target);
  let track: Track | null;
  if (motion === 'open' || motion === 'close') {
    const kind = openingOfLayer(target, data);
    if (!kind) return { error: 'opens' };
    const written = target.props.open !== undefined;
    const resting = isOpen(blockStateOf(target, data) ?? '') ? 1 : 0;
    // 第一次写、方块又本来就是那个样子：从另一头动过来，不然什么也看不见
    const from = written ? propValue(resolveDoc(doc).layers[layer]!, 'open', t, ease) : motion === 'open' ? 0 : resting || 1;
    track = openingTrack(target.props.open, kind, motion, t, from);
  } else track = visibleTrack(target.props.opacity, motion, t);
  if (!track) return { error: 'limit' };
  const next = cloneJson(doc);
  next.layers[layer]!.props[prop] = track;
  return { doc: next, id: target.id, added };
}
