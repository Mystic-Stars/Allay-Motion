// 物品模型（F4，docs/03-assets.md 3.7.1）：运行时从资源栈读物品定义（assets/<ns>/items/<id>.json）和它引用的模型，
// 解析成引擎能直接画的样子。纯逻辑，读 JSON 由调用方给（宿主经主进程的 resources.readMany，和结构的方块模型同一条路）。
//
// 物品定义里的选择器按“不带任何物品数据的默认样子”取一个固定分支（画面是时间的纯函数，不看物品数据）：
// condition 取 on_false；select 取 fallback，display_context 按视角挑、context_dimension 取主世界；
// range_dispatch 取 fallback，没有时取阈值最小的一项；composite 把各部分叠起来。special 要实体渲染：认得的几种（SPECIAL_RENDERERS：
// 头颅、箱子、潜影盒、床、旗帜、盾牌）解析成 special 部分，由引擎用 F5 的实体模型画；别的（三叉戟、饰纹陶罐、潮涌核心、铜傀儡像）
// 这里不画，整棵树都画不出来时为 null，调用方按原来的退路处理。任何一层写的 transformation 都一路乘到 special 上（盾牌写在 condition 上）。
// 着色只取定义里写的默认值（染色的 default、药水的 default、constant 的 value）；grass 取方块目录的草色。
import { z } from 'zod';
import { tintRgb } from './catalog';
import { bakeModel, ModelLibrary, modelPath, parseResourceLocation, resolveTexture, type BakedQuad, type ReadJson } from './block-model';

/** 物品的两种视角（ItemHandle.single 的 view） */
export type ItemModelView = 'model' | 'gui';

/** 一层平面物品：贴图按不透明像素挤出厚度（同 engine 的 buildItemGeometry），tint 是 sRGB 0–1 的乘色 */
export interface ItemLayer {
  texture: string;
  tint: [number, number, number] | null;
  /** 着色的来源（物品定义里 tints 的 type 去掉命名空间：potion、dye、firework 这些）；constant 和不着色的没有。按物品的组件换色用（药水按颜色叠层） */
  tintKind?: string;
}

/** display 里的一种变换（度、模型坐标 /16、倍数），没写的项为默认值 */
export interface ItemDisplay {
  rotation: [number, number, number];
  translation: [number, number, number];
  scale: [number, number, number];
}

/**
 * 一种视角下的物品：
 * - generated：平面物品，按层叠起来（后面的层画在前面的层上）；
 * - elements：带元素的模型（方块物品、少数立体物品），面按方块模型烘焙，坐标 0–1；gui 是 display.gui（没有时为 null）；
 * - special：实体渲染的物品。renderer 是定义里 special 模型的 type（去掉命名空间），kind（头颅）、texture、part（床）、color（旗帜）、
 *   animation 照抄；transform 是一路上的 transformation 乘起来（4 × 4，按列存，模型坐标 /16 之后乘）；
 *   gui 取 base 模型的 display.gui，guiLight 取 base 模型的 gui_light（front 是平的物品那组光，不写是 side）
 *
 * 每种都可以带 display.fixed（物品展示框、营火上）、display.ground（掉在地上、宝库里）、第三人称两只手的（拿在手里）和 head（戴在头上），沿 parent 链取；没写的不带（游戏按不变换画）
 */
export type ItemModelPart =
  | ({ type: 'generated'; layers: ItemLayer[] } & PlacedDisplays)
  | ({ type: 'elements'; quads: BakedQuad[]; gui: ItemDisplay | null } & PlacedDisplays)
  | ({ type: 'special' } & SpecialArgs & { gui: ItemDisplay | null; guiLight: 'front' | 'side' } & PlacedDisplays);

/** display.fixed、display.ground、第三人称两只手（没写的、旧的载荷不带这一项） */
export interface PlacedDisplays {
  fixed?: ItemDisplay | null;
  ground?: ItemDisplay | null;
  /** display.thirdperson_righthand */
  thirdpersonRight?: ItemDisplay | null;
  /** display.thirdperson_lefthand；同一个模型文件里没写左手、写了右手时用右手的（游戏的 ItemTransforms 反序列化） */
  thirdpersonLeft?: ItemDisplay | null;
  /** display.head（戴在头上） */
  head?: ItemDisplay | null;
}

/** special 模型的参数 */
export interface SpecialArgs {
  renderer: string;
  kind: string | null;
  texture: string | null;
  part: string | null;
  color: string | null;
  animation: number;
  transform: number[];
}

/** 能画的 special 模型（其余的物品退回别的画法） */
export const SPECIAL_RENDERERS: readonly string[] = ['head', 'player_head', 'chest', 'shulker_box', 'bed', 'banner', 'shield', 'conduit', 'decorated_pot', 'copper_golem_statue'];

export interface ResolvedItemModel {
  model: ItemModelPart[];
  gui: ItemModelPart[];
  warnings: string[];
}

/** 防止恶意资源包：选择器嵌套深度、composite 的部分数、层数、面数 */
const MAX_TREE_DEPTH = 16;
const MAX_PARTS = 16;
const MAX_LAYERS = 8;
export const MAX_ITEM_QUADS = 24_576;

const rgb = z.tuple([z.number().min(0).max(1), z.number().min(0).max(1), z.number().min(0).max(1)]);
const vec3 = z.tuple([z.number().finite(), z.number().finite(), z.number().finite()]);
const BakedQuadSchema = z.strictObject({
  pos: z.array(z.number().finite()).length(12),
  uv: z.array(z.number().finite()).length(8),
  texture: z.string().max(256),
  cull: z.enum(['up', 'down', 'north', 'south', 'east', 'west']).nullable(),
  dir: z.enum(['up', 'down', 'north', 'south', 'east', 'west']),
  tint: rgb.nullable(),
  shade: z.boolean(),
  translucent: z.literal(true).optional(),
});
const DisplaySchema = z.strictObject({ rotation: vec3, translation: vec3, scale: vec3 });
const placed = {
  fixed: DisplaySchema.nullable().optional(),
  ground: DisplaySchema.nullable().optional(),
  thirdpersonRight: DisplaySchema.nullable().optional(),
  thirdpersonLeft: DisplaySchema.nullable().optional(),
  head: DisplaySchema.nullable().optional(),
};
const PartSchema = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('generated'), layers: z.array(z.strictObject({ texture: z.string().max(256), tint: rgb.nullable(), tintKind: z.string().max(64).optional() })).min(1).max(MAX_LAYERS), ...placed }),
  z.strictObject({ type: z.literal('elements'), quads: z.array(BakedQuadSchema).max(MAX_ITEM_QUADS), gui: DisplaySchema.nullable(), ...placed }),
  z.strictObject({
    type: z.literal('special'),
    renderer: z.enum(SPECIAL_RENDERERS as [string, ...string[]]),
    kind: z.string().regex(/^[a-z0-9_]{1,64}$/).nullable(),
    texture: z.string().max(256).nullable(),
    part: z.string().regex(/^[a-z0-9_]{1,64}$/).nullable(),
    color: z.string().regex(/^[a-z0-9_]{1,64}$/).nullable(),
    animation: z.number().finite(),
    transform: z.array(z.number().finite()).length(16),
    gui: DisplaySchema.nullable(),
    guiLight: z.enum(['front', 'side']),
    ...placed,
  }),
]);
/** 宿主交给引擎 Worker 的物品模型（引擎在边界上再校验一次） */
export const ResolvedItemModelSchema = z.strictObject({
  model: z.array(PartSchema).max(MAX_PARTS),
  gui: z.array(PartSchema).max(MAX_PARTS),
  warnings: z.array(z.string().max(500)).max(50),
});

/** 物品定义的路径：minecraft:diamond_sword → assets/minecraft/items/diamond_sword.json（只认直接子文件，同 K2 的读取范围） */
export function itemDefinitionPath(itemId: string): string | null {
  const rl = parseResourceLocation(itemId);
  if (!rl || rl.path.includes('/')) return null;
  return `assets/${rl.ns}/items/${rl.path}.json`;
}

type Node = Record<string, unknown>;
const isNode = (v: unknown): v is Node => typeof v === 'object' && v !== null && !Array.isArray(v);
const typeOf = (n: Node) => (typeof n.type === 'string' ? n.type.replace(/^minecraft:/, '') : '');
const prop = (n: Node) => (typeof n.property === 'string' ? n.property.replace(/^minecraft:/, '') : '');

/** 定义里的一条着色 → sRGB 0–1；认不出为 null（不着色） */
export function itemTint(t: unknown): [number, number, number] | null {
  if (!isNode(t)) return null;
  const kind = typeOf(t);
  // 物品的草色按定义里的温度、湿度取草的色图（游戏的 GrassColor.get）；原版物品都是 0.5、1.0，色图那一格是 #7CBD6B。
  // 别的温度、湿度没有色图可查，退回平原的草色
  if (kind === 'grass') return t.temperature === 0.5 && t.downfall === 1 ? [0x7c / 255, 0xbd / 255, 0x6b / 255] : tintRgb('grass');
  const v = kind === 'constant' ? t.value : t.default;
  if (typeof v === 'number' && Number.isInteger(v)) {
    const n = v >>> 0;
    return [((n >> 16) & 0xff) / 255, ((n >> 8) & 0xff) / 255, (n & 0xff) / 255];
  }
  if (Array.isArray(v) && v.length === 3 && v.every((c) => typeof c === 'number' && c >= 0 && c <= 1)) return [v[0] as number, v[1] as number, v[2] as number];
  return null;
}

/** 一个模型引用（{ type: model, model, tints }） */
interface ModelLeaf {
  model: string;
  /** special 模型（model 是它的 base） */
  special?: SpecialArgs;
  tints: ([number, number, number] | null)[];
  tintKinds: (string | null)[];
}

/** 一条着色的来源；constant、认不出的为 null */
function tintKindOf(t: unknown): string | null {
  if (!isNode(t)) return null;
  const kind = typeOf(t);
  return kind && kind !== 'constant' && /^[a-z0-9_]+$/.test(kind) ? kind : null;
}

const IDENTITY4: readonly number[] = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

/** 4 × 4 相乘（都按列存）：a · b */
function mul4(a: readonly number[], b: readonly number[]): number[] {
  const out = new Array<number>(16).fill(0);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) out[c * 4 + r]! += a[k * 4 + r]! * b[c * 4 + k]!;
  return out;
}

/** 单位四元数 [x, y, z, w] 或 { angle（度）, axis } → 3 × 3（按行）；认不出时为单位阵 */
function rotationOf(r: unknown): number[] {
  let q: [number, number, number, number] = [0, 0, 0, 1];
  const num = (v: unknown) => typeof v === 'number' && Number.isFinite(v);
  if (Array.isArray(r) && r.length === 4 && r.every(num)) q = [r[0], r[1], r[2], r[3]] as [number, number, number, number];
  else if (isNode(r) && num(r.angle) && Array.isArray(r.axis) && r.axis.length === 3 && r.axis.every(num)) {
    const [ax, ay, az] = r.axis as number[];
    const l = Math.hypot(ax!, ay!, az!) || 1;
    const h = ((r.angle as number) * Math.PI) / 360;
    q = [(ax! / l) * Math.sin(h), (ay! / l) * Math.sin(h), (az! / l) * Math.sin(h), Math.cos(h)];
  }
  const n = Math.hypot(...q) || 1;
  const [x, y, z, w] = q.map((c) => c / n) as [number, number, number, number];
  return [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w), 2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w), 2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)];
}

/**
 * 物品定义的 transformation → 4 × 4（按列存）：16 个数的矩阵（按行写）或 { translation, left_rotation, scale, right_rotation }，
 * 合起来是 平移 · 左转 · 缩放 · 右转（游戏的 Transformation）；没写或认不出时为单位阵
 */
export function transformationMatrix(t: unknown): number[] {
  const num = (v: unknown) => typeof v === 'number' && Number.isFinite(v);
  if (Array.isArray(t) && t.length === 16 && t.every(num)) {
    const m = t as number[];
    return [0, 1, 2, 3].flatMap((c) => [m[c]!, m[4 + c]!, m[8 + c]!, m[12 + c]!]);
  }
  const v3 = (v: unknown, d: number): number[] => (Array.isArray(v) && v.length === 3 && v.every(num) ? (v as number[]) : [d, d, d]);
  const node = isNode(t) ? t : {};
  const tr = v3(node.translation, 0);
  const sc = v3(node.scale, 1);
  const L = rotationOf(node.left_rotation);
  const R = rotationOf(node.right_rotation);
  // M = L · diag(s) · R（3 × 3，按行）
  const m = (i: number, j: number) => L[i * 3]! * sc[0]! * R[j]! + L[i * 3 + 1]! * sc[1]! * R[3 + j]! + L[i * 3 + 2]! * sc[2]! * R[6 + j]!;
  return [m(0, 0), m(1, 0), m(2, 0), 0, m(0, 1), m(1, 1), m(2, 1), 0, m(0, 2), m(1, 2), m(2, 2), 0, tr[0]!, tr[1]!, tr[2]!, 1];
}

/** 选择器树按视角取出要画的模型引用（composite 可能有多个）；special、empty 等不画的分支不出现 */
export function pickItemModels(root: unknown, view: ItemModelView, depth = 0, parentTransform: number[] | null = null): ModelLeaf[] {
  if (!isNode(root) || depth > MAX_TREE_DEPTH) return [];
  // 这一层的 transformation 乘在外层的后面（外层先作用在整体上）
  const transform = root.transformation === undefined ? parentTransform : mul4(parentTransform ?? IDENTITY4, transformationMatrix(root.transformation));
  const next = (v: unknown) => pickItemModels(v, view, depth + 1, transform);
  const firstOf = (...vs: unknown[]) => {
    for (const v of vs) {
      const r = next(v);
      if (r.length > 0) return r;
    }
    return [];
  };
  switch (typeOf(root)) {
    case 'model':
      return typeof root.model === 'string'
        ? [{ model: root.model, tints: Array.isArray(root.tints) ? root.tints.slice(0, MAX_LAYERS).map(itemTint) : [], tintKinds: Array.isArray(root.tints) ? root.tints.slice(0, MAX_LAYERS).map(tintKindOf) : [] }]
        : [];
    case 'condition':
      return firstOf(root.on_false, root.on_true);
    case 'select': {
      const cases = Array.isArray(root.cases) ? root.cases.filter(isNode) : [];
      const when = (c: Node, value: string) => (Array.isArray(c.when) ? c.when : [c.when]).some((w) => typeof w === 'string' && w.replace(/^minecraft:/, '') === value);
      const p = prop(root);
      const wanted = p === 'display_context' ? (view === 'gui' ? 'gui' : null) : p === 'context_dimension' ? 'overworld' : null;
      const hit = wanted ? cases.find((c) => when(c, wanted)) : undefined;
      return firstOf(hit?.model, root.fallback, ...cases.map((c) => c.model));
    }
    case 'range_dispatch': {
      const entries = (Array.isArray(root.entries) ? root.entries.filter(isNode) : []).filter((e) => typeof e.threshold === 'number');
      entries.sort((a, b) => (a.threshold as number) - (b.threshold as number));
      return firstOf(root.fallback, ...entries.map((e) => e.model));
    }
    case 'special': {
      const sp = isNode(root.model) ? root.model : null;
      const renderer = sp ? typeOf(sp) : '';
      if (!sp || typeof root.base !== 'string' || !SPECIAL_RENDERERS.includes(renderer)) return [];
      const word = (v: unknown) => (typeof v === 'string' && /^[a-z0-9_]{1,64}$/.test(v) ? v : null);
      const texture = typeof sp.texture === 'string' && sp.texture.length <= 200 ? sp.texture : null;
      const animation = typeof sp.animation === 'number' && Number.isFinite(sp.animation) ? sp.animation : 0;
      return [{ model: root.base, tints: [], tintKinds: [], special: { renderer, kind: word(sp.kind) ?? word(sp.pose), texture, part: word(sp.part), color: word(sp.color), animation, transform: transform ?? [...IDENTITY4] } }];
    }
    case 'composite': {
      const models = Array.isArray(root.models) ? root.models.slice(0, MAX_PARTS) : [];
      return models.flatMap((m) => next(m)).slice(0, MAX_PARTS);
    }
    default:
      // special、empty、bundle/selected_item 以及不认识的类型
      return [];
  }
}

/**
 * 沿 parent 链取 display 的某一项（子模型的写法盖过父模型），读不到为 null。
 * key 给几个时，每一级按顺序找第一个写了的（左手：这一级没写左手、写了右手就用右手的）
 */
async function displayOf(read: ReadJson, modelId: string, key: string | readonly string[]): Promise<ItemDisplay | null> {
  const keys = typeof key === 'string' ? [key] : key;
  let id: string | null = modelId;
  for (let i = 0; i < 32 && id; i++) {
    const path = modelPath(id);
    const raw = path ? await read(path) : null;
    if (!isNode(raw)) return null;
    const all = isNode(raw.display) ? raw.display : null;
    const display = all ? keys.map((k) => all[k]).find(isNode) : undefined;
    if (isNode(display)) {
      const v3 = (v: unknown, d: number): [number, number, number] => (Array.isArray(v) && v.length === 3 && v.every((c) => typeof c === 'number' && Number.isFinite(c)) ? [v[0] as number, v[1] as number, v[2] as number] : [d, d, d]);
      return { rotation: v3(display.rotation, 0), translation: v3(display.translation, 0), scale: v3(display.scale, 1) };
    }
    id = typeof raw.parent === 'string' ? raw.parent : null;
  }
  return null;
}

/** display.fixed、display.ground 和第三人称两只手：只放写了的 */
async function placedDisplays(read: ReadJson, modelId: string): Promise<PlacedDisplays> {
  const [fixed, ground, thirdpersonRight, thirdpersonLeft, head] = await Promise.all([
    displayOf(read, modelId, 'fixed'),
    displayOf(read, modelId, 'ground'),
    displayOf(read, modelId, 'thirdperson_righthand'),
    displayOf(read, modelId, ['thirdperson_lefthand', 'thirdperson_righthand']),
    displayOf(read, modelId, 'head'),
  ]);
  return { ...(fixed ? { fixed } : {}), ...(ground ? { ground } : {}), ...(thirdpersonRight ? { thirdpersonRight } : {}), ...(thirdpersonLeft ? { thirdpersonLeft } : {}), ...(head ? { head } : {}) };
}

/** 沿 parent 链取 gui_light（子模型盖过父模型），不写是 side */
async function guiLightOf(read: ReadJson, modelId: string): Promise<'front' | 'side'> {
  let id: string | null = modelId;
  for (let i = 0; i < 32 && id; i++) {
    const path = modelPath(id);
    const raw = path ? await read(path) : null;
    if (!isNode(raw)) break;
    if (raw.gui_light === 'front' || raw.gui_light === 'side') return raw.gui_light;
    id = typeof raw.parent === 'string' ? raw.parent : null;
  }
  return 'side';
}

/** 一个模型引用 → 一部分；读不到、没有贴图层也没有元素时为 null */
async function resolveLeaf(leaf: ModelLeaf, lib: ModelLibrary, read: ReadJson, warn: { add(m: string): void }): Promise<ItemModelPart | null> {
  // special：base 模型只提供 display（游戏也不画 base 的几何）
  if (leaf.special) return { type: 'special', ...leaf.special, gui: await displayOf(read, leaf.model, 'gui'), guiLight: await guiLightOf(read, leaf.model), ...(await placedDisplays(read, leaf.model)) };
  const m = await lib.resolve(leaf.model);
  if (!m) {
    warn.add(`物品模型读不到：${leaf.model}`);
    return null;
  }
  if (m.elements.length > 0) {
    const quads = bakeModel(m, {}, (i) => leaf.tints[i] ?? null, warn).slice(0, MAX_ITEM_QUADS);
    return { type: 'elements', quads, gui: await displayOf(read, leaf.model, 'gui'), ...(await placedDisplays(read, leaf.model)) };
  }
  const layers: ItemLayer[] = [];
  for (let i = 0; i < MAX_LAYERS; i++) {
    const ref = m.textures.get(`layer${i}`);
    if (ref === undefined) break;
    const texture = resolveTexture(ref, m.textures);
    if (!texture) {
      warn.add(`物品贴图层解析不到：${leaf.model} layer${i}`);
      continue;
    }
    const kind = leaf.tintKinds[i];
    layers.push(kind ? { texture, tint: leaf.tints[i] ?? null, tintKind: kind } : { texture, tint: leaf.tints[i] ?? null });
  }
  return layers.length > 0 ? { type: 'generated', layers, ...(await placedDisplays(read, leaf.model)) } : null;
}

/**
 * 解析一个物品（F4）。先读物品定义；资源栈里没有定义时（旧版资源包）退到 models/item/<id>.json。
 * 两种视角都画不出来（只有 special、读不到等）时为 null
 */
export async function resolveItemModel(itemId: string, read: ReadJson): Promise<ResolvedItemModel | null> {
  const defPath = itemDefinitionPath(itemId);
  if (!defPath) return null;
  const rl = parseResourceLocation(itemId)!;
  const def = await read(defPath);
  const root: unknown = isNode(def) && isNode(def.model) ? def.model : { type: 'minecraft:model', model: `${rl.ns}:item/${rl.path}` };
  const warnings = new Set<string>();
  const warn = { add: (m: string) => void (warnings.size < 50 && warnings.add(m.slice(0, 500))) };
  const lib = new ModelLibrary(read, warn);
  const parts = async (view: ItemModelView) => (await Promise.all(pickItemModels(root, view).map((leaf) => resolveLeaf(leaf, lib, read, warn)))).filter((p): p is ItemModelPart => p !== null);
  const [model, gui] = await Promise.all([parts('model'), parts('gui')]);
  if (model.length === 0 && gui.length === 0) return null;
  // 一种视角画不出来（例如三叉戟拿在手里是 special）时借另一种
  return { model: model.length > 0 ? model : gui, gui: gui.length > 0 ? gui : model, warnings: [...warnings] };
}
