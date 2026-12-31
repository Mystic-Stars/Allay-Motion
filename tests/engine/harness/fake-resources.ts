// test:engine 的假资源栈：纯色色块和几张拼出来的测试图，只是测试数据，不是产品素材（docs/09-compliance.md 9.6）。
// minecraft:default 由 setFakeVanillaFont 控制，关闭时走系统字体。符文字体独立使用程序生成的测试点阵。
import { bakeBlockStates, decodePng, parseBbmodel, parseUnifontOtf, parseUnihex, resolveItemModel, type ReadJson } from '../../../packages/assets/src/index';
import { EMBEDDED_SANS_FONT_ID, EMBEDDED_UNIFONT_RESOURCE_ID, type BitmapFontPayload, type ResourceKind, type ResourcePayload, type VectorFontSetPayload } from '../../../packages/template-sdk/src/index';
// embedded:sans 同样用桌面版那份读法（应用界面带的 IBM Plex Sans、Noto Sans SC，OFL 1.1；docs/template-catalog-dungeons.md P-D2）
import { loadEmbeddedSans } from '../../../packages/ui/src/lib/embedded-sans';
// 内嵌的 GNU Unifont 就用仓库里那一份（它是 GNU 的字体，不是 Mojang 的文件）：和桌面版一样解析成字形表交给引擎
import unifontUrl from '../../../resources/fonts/unifont/unifont-18.0.01.otf?url';

export const FAKE_STAMP = 'test-fake-1';

/** 由 ID 散列出的颜色（RGB），测试据此核对“这张贴图来自假资源栈” */
export function fakeColor(id: string): [number, number, number] {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  h >>>= 0;
  return [64 + (h & 127), 64 + ((h >> 8) & 127), 64 + ((h >> 16) & 127)];
}

function image(width: number, height: number, at: (x: number, y: number) => [number, number, number, number]): Uint8Array {
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) data.set(at(x, y), (y * width + x) * 4);
  return data;
}

/** 动画测试图的四帧颜色 */
export const ANIM_COLORS: [number, number, number][] = [
  [255, 0, 0],
  [0, 255, 0],
  [0, 0, 255],
  [255, 255, 255],
];

let vanillaFont: boolean | 'unihex' = false;
/**
 * 打开后 minecraft:default 返回一套拼出来的测试字体（每个字形是宽度不同的实心矩形）。
 * 'unihex' 时再加一个 unihex 提供器（脚本拼出来的 .hex：“中”“国”两个 16 × 16 的字形，墨迹宽度不同），测中日韩文字的排版
 */
export function setFakeVanillaFont(on: boolean | 'unihex'): void {
  vanillaFont = on;
}

let models: Readonly<Record<string, string>> = {};
/** 假的模型库：ID → .bbmodel 的文字（由测试生成） */
export function setFakeModels(next: Readonly<Record<string, string>>): void {
  models = next;
}
/** 要过哪些模型（按要的先后）；每个要等多久，一个取完才取下一个；这几个取的时候出错 */
const modelTrouble = { asked: [] as string[], delay: 0, broken: new Set<string>(), queue: Promise.resolve() };
export function setModelTrouble(next: { delay?: number; broken?: readonly string[] }): void {
  modelTrouble.delay = next.delay ?? 0;
  modelTrouble.broken = new Set(next.broken);
  modelTrouble.asked = [];
}
export const askedModels = (): string[] => [...modelTrouble.asked];

async function fakeModel(id: string): Promise<ResourcePayload | null> {
  modelTrouble.asked.push(id);
  const { delay } = modelTrouble;
  if (delay > 0) await (modelTrouble.queue = modelTrouble.queue.then(() => new Promise((done) => setTimeout(done, delay))));
  if (modelTrouble.broken.has(id)) throw new Error('the file could not be read');
  if (!models[id]) return null;
  const { data, images } = parseBbmodel(models[id]);
  const inflate = async (z: Uint8Array) => new Uint8Array(await new Response(new Blob([z as Uint8Array<ArrayBuffer>]).stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer());
  const decoded = await Promise.all(images.map((png) => decodePng(png, inflate)));
  return { kind: 'model', data, images: decoded.map((m) => ({ width: m.width, height: m.height, data: m.data })) };
}

let missingTextures: ReadonlySet<string> = new Set();
/** 让这几张贴图在假资源栈里“没有”：测目录里的方块、物品缺一部分贴图时的可选句柄（T-TPL-OPT-2）。传空数组复原 */
export function setFakeMissingTextures(ids: readonly string[]): void {
  missingTextures = new Set(ids);
}

/** 一个 16 × 16 的 .hex 字形：从 left 到 right 列、top 到 bottom 行是实心的 */
function hexGlyph(cp: number, left: number, right: number, top: number, bottom: number): string {
  let hex = '';
  for (let y = 0; y < 16; y++) {
    let row = 0;
    for (let x = 0; x < 16; x++) if (x >= left && x <= right && y >= top && y <= bottom) row |= 1 << (15 - x);
    hex += row.toString(16).toUpperCase().padStart(4, '0');
  }
  return `${cp.toString(16).toUpperCase().padStart(4, '0')}:${hex}`;
}

/** 测试字体：2×2 个 8×8 的格子，A B C D 的墨水宽度分别是 2、3、4、5 列，高 7 行 */
function testFont(): ResourcePayload {
  const widths = [2, 3, 4, 5];
  const data = image(16, 16, (x, y) => {
    const cell = (y >> 3) * 2 + (x >> 3);
    return (x & 7) < widths[cell]! && (y & 7) < 7 ? [255, 255, 255, 255] : [0, 0, 0, 0];
  });
  return {
    kind: 'font',
    providers: [
      { type: 'space', advances: [[0x20, 4]] },
      { type: 'bitmap', ascent: 7, height: 8, rows: [[0x41, 0x42], [0x43, 0x44]], image: { width: 16, height: 16, data } },
      ...(vanillaFont === 'unihex' ? [{ type: 'glyphs' as const, ...parseUnihex([`${hexGlyph(0x4e2d, 1, 13, 1, 14)}\n${hexGlyph(0x56fd, 0, 14, 0, 15)}\n`]), oversample: 2 as const }] : []),
    ],
    skipped: [],
  };
}

/** 符文测试字体用竖线和五个二进制标记区分字母。其余字符仍按宿主字体链回退。 */
function testRunes(): ResourcePayload {
  const rows = [65, 97].map(first => Array.from({ length: 26 }, (_, i) => first + i));
  const width = 8 * rows[0]!.length, height = 8 * rows.length;
  const data = image(width, height, (x, y) => {
    const col = x & 7, row = y & 7;
    const mark = (x >> 3) + 1;
    const ink = row < 7 && (col === 0 || (col === 4 && row === 6) ||
      (col > 0 && col < 4 && row < 5 && (mark & (1 << row)) !== 0));
    return ink ? [255, 255, 255, 255] : [0, 0, 0, 0];
  });
  return {
    kind: 'font',
    providers: [
      { type: 'space', advances: [[0x20, 4]] },
      { type: 'bitmap', ascent: 7, height: 8, rows, image: { width, height, data } },
    ],
    skipped: [],
  };
}

let unifont: Promise<BitmapFontPayload> | null = null;
function embeddedUnifont(): Promise<BitmapFontPayload> {
  unifont ??= fetch(unifontUrl)
    .then((r) => r.arrayBuffer())
    .then((buf) => {
      const t = parseUnifontOtf(new Uint8Array(buf));
      return { kind: 'bdf', ascent: t.ascent, descent: t.descent, oversample: 2, codepoints: t.codepoints, metrics: t.metrics, offsets: t.offsets, bits: t.bits };
    });
  return unifont;
}

// ---- 结构（docs/structures.md 11：T-STR-ENG）：测试里现拼的结构和虚构的模型（命名空间 test:），不是原版文件 ----

const cubeModel = (tex: string) => ({ textures: { t: tex }, elements: [{ from: [0, 0, 0], to: [16, 16, 16], faces: Object.fromEntries(['up', 'down', 'north', 'south', 'east', 'west'].map((f) => [f, { texture: '#t', cullface: f }])) }] });
const STRUCTURE_FILES: Record<string, unknown> = {
  'assets/test/blockstates/cube_a.json': { variants: { '': { model: 'test:block/cube_a' } } },
  'assets/test/models/block/cube_a.json': cubeModel('test:block/cube_a'),
  'assets/test/blockstates/cube_b.json': { variants: { '': { model: 'test:block/cube_b' } } },
  'assets/test/models/block/cube_b.json': cubeModel('test:block/cube_b'),
  // 下半砖：只占下半格
  'assets/test/blockstates/half.json': { variants: { '': { model: 'test:block/half' } } },
  'assets/test/models/block/half.json': { textures: { t: 'test:block/cube_b' }, elements: [{ from: [0, 0, 0], to: [16, 8, 16], faces: Object.fromEntries(['up', 'down', 'north', 'south', 'east', 'west'].map((f) => [f, { texture: '#t', ...(f === 'up' ? {} : { cullface: f }) }])) }] },
};
const readStructureJson: ReadJson = async (path) => STRUCTURE_FILES[path] ?? null;

// 三维场景（tests/fixtures/templates/scene3d.js）：几种有花纹的整方块。荧石只借它的 ID（发光等级按 ID 认），贴图是下面现画的
const SCENE_FILES: Record<string, unknown> = Object.fromEntries(
  ['test:grass', 'test:brick', 'test:plank', 'test:leaf', 'test:glass', 'minecraft:glowstone'].flatMap((id) => {
    const [ns, name] = id.split(':');
    return [
      [`assets/${ns}/blockstates/${name}.json`, { variants: { '': { model: `${ns}:block/${name}` } } }],
      [`assets/${ns}/models/block/${name}.json`, cubeModel(`test:scene/${name}`)],
    ];
  }),
);
// 有两种状态的方块：lit=true 是荧石的贴图，lit=false 是木板的（T-ANIM-3D-8 的方块状态）
SCENE_FILES['assets/test/blockstates/lamp.json'] = { variants: { 'lit=false': { model: 'test:block/plank' }, 'lit=true': { model: 'minecraft:block/glowstone' } } };
const DOOR_BOX = { textures: { t: 'test:scene/plank' }, elements: [{ from: [0, 0, 0], to: [3, 16, 16], faces: Object.fromEntries(['up', 'down', 'north', 'south', 'east', 'west'].map((f) => [f, { texture: '#t' }])) }] };
SCENE_FILES['assets/test/models/block/door.json'] = DOOR_BOX;
SCENE_FILES['assets/test/blockstates/door.json'] = { variants: Object.fromEntries(['lower', 'upper'].flatMap((half) => [[`facing=north,half=${half},hinge=left,open=false`, { model: 'test:block/door', y: 270 }], [`facing=north,half=${half},hinge=left,open=true`, { model: 'test:block/door' }]])) };
// 箱子的方块模型只有粒子贴图，画面由实体模型来（和游戏里一样）
SCENE_FILES['assets/minecraft/blockstates/chest.json'] = { variants: { '': { model: 'test:block/none' } } };
// 展示框、TNT 的方块形状（虚构的盒子）：物体图层借它们画（T-ANIM-OBJ）
SCENE_FILES['assets/minecraft/blockstates/item_frame.json'] = { variants: { '': { model: 'test:block/frame' } } };
SCENE_FILES['assets/test/models/block/frame.json'] = { ...DOOR_BOX, elements: DOOR_BOX.elements.map((e) => ({ ...e, from: [2, 2, 15], to: [14, 14, 16] })) };
SCENE_FILES['assets/minecraft/blockstates/tnt.json'] = { variants: { '': { model: 'test:block/brick' } } };
SCENE_FILES['assets/test/models/block/none.json'] = { textures: { particle: 'test:scene/plank' } };
const readBlockJson: ReadJson = async (path) => SCENE_FILES[path] ?? readStructureJson(path);

/** 三维场景的贴图：按坐标算出来的花纹 */
function scenePixel(name: string, x: number, y: number): [number, number, number, number] {
  const n = (Math.imul(x * 7 + y * 131 + 17, 2654435761) >>> 24) / 255;
  const mul = (c: [number, number, number], k: number): [number, number, number, number] => [Math.min(255, c[0] * k), Math.min(255, c[1] * k), Math.min(255, c[2] * k), 255];
  if (name === 'grass') return mul([112, 160, 72], 0.86 + n * 0.28);
  if (name === 'brick') return y % 4 === 3 || (x + (y >> 2) * 4) % 8 === 7 ? [178, 166, 152, 255] : mul([164, 82, 62], 0.88 + n * 0.24);
  if (name === 'plank') return y % 4 === 3 ? [96, 68, 40, 255] : mul([170, 126, 76], 0.92 + n * 0.16);
  if (name === 'glass') return x % 15 === 0 || y % 15 === 0 ? [220, 240, 250, 255] : [90, 170, 220, 110];
  if (name === 'leaf') return n < 0.28 ? [0, 0, 0, 0] : mul([70, 128, 52], 0.7 + n * 0.5);
  return mul([255, 208, 120], 0.85 + n * 0.15);
}

/**
 * 收纳袋（原版 1.21.2 起，物品目录里没有，靠物品定义画）：收纳袋和 16 色收纳袋各一个平面物品定义，
 * 贴图走下面的纯色假贴图。用到收纳袋的内置模板（treasure-ring、vacant-sockets）在测试里照常画出来
 */
const BUNDLE_COLORS = ['white', 'orange', 'magenta', 'light_blue', 'yellow', 'lime', 'pink', 'gray', 'light_gray', 'cyan', 'purple', 'blue', 'brown', 'green', 'red', 'black'];
const BUNDLE_FILES: Record<string, unknown> = Object.fromEntries(
  ['bundle', ...BUNDLE_COLORS.map((c) => `${c}_bundle`)].flatMap((name) => [
    [`assets/minecraft/items/${name}.json`, { model: { type: 'minecraft:model', model: `minecraft:item/${name}` } }],
    [`assets/minecraft/models/item/${name}.json`, { parent: 'minecraft:item/generated', textures: { layer0: `minecraft:item/${name}` } }],
  ]),
);

/**
 * 物品模型（F4，T-ITM-MDL-ENG）：test:layered 是两层的平面物品（第二层是左半透明的“钻石”，乘 #808080）；
 * test:gizmo 物品栏里是带元素的立方体、拿在手里是引擎不画的 special（三叉戟，借物品栏的；箱子已由实体模型画）；test:only_special 只有引擎不画的 special（三叉戟；床等已由实体模型画）
 */
const ITEM_FILES: Record<string, unknown> = {
  'assets/minecraft/models/item/generated.json': { parent: 'builtin/generated' },
  'assets/test/items/layered.json': { model: { type: 'minecraft:model', model: 'test:item/layered', tints: [{ type: 'minecraft:constant', value: -1 }, { type: 'minecraft:constant', value: -8355712 }] } },
  'assets/test/models/item/layered.json': { parent: 'minecraft:item/generated', textures: { layer0: 'test:item/base', layer1: 'minecraft:item/diamond' } },
  'assets/test/items/gizmo.json': { model: { type: 'minecraft:select', property: 'minecraft:display_context', cases: [{ when: 'gui', model: { type: 'minecraft:model', model: 'test:block/cube_a' } }], fallback: { type: 'minecraft:special', base: 'test:block/cube_a', model: { type: 'minecraft:trident' } } } },
  'assets/test/items/only_special.json': { model: { type: 'minecraft:special', base: 'test:block/cube_a', model: { type: 'minecraft:trident' } } },
  // test:shield：只有 special 的盾牌（实体渲染），物品栏视角按 base 模型的 display.gui 摆（数值是测试自定的）
  'assets/test/items/shield.json': { model: { type: 'minecraft:special', base: 'test:item/shield', model: { type: 'minecraft:shield' } } },
  'assets/test/models/item/shield.json': { gui_light: 'front', display: { gui: { rotation: [15, -25, 0], translation: [0, 0, 0], scale: [0.6, 0.6, 0.6] } } },
  ...BUNDLE_FILES,
  ...STRUCTURE_FILES,
};
const readItemJson: ReadJson = async (path) => ITEM_FILES[path] ?? null;

async function fakeItemModel(id: string): Promise<ResourcePayload | null> {
  const data = await resolveItemModel(id, readItemJson);
  return data ? { kind: 'item-model', data } : null;
}

// 72 种方块各一张贴图：超过 64 张，引擎会拼成图集
const MANY = Array.from({ length: 72 }, (_, i) => `many_${i}`);
for (const name of MANY) {
  STRUCTURE_FILES[`assets/test/blockstates/${name}.json`] = { variants: { '': { model: `test:block/${name}` } } };
  STRUCTURE_FILES[`assets/test/models/block/${name}.json`] = cubeModel(`test:block/${name}`);
}
/** minecraft:test/many：9 × 8 的一面墙，每格一种方块，从左下角往右、往上数 */
async function manyStructure(id: string): Promise<ResourcePayload> {
  const palette = ['minecraft:air', ...MANY.map((n) => `test:${n}`)];
  const baked = await bakeBlockStates(palette, readStructureJson);
  const data = { formatVersion: 1, id, format: 'nbt', name: 'many', size: [9, 8, 1], palette, blocks: Uint16Array.from(MANY, (_, i) => i + 1), dataVersion: null, stats: { solid: 72, distinctStates: 72 }, warnings: [] };
  return { kind: 'structure', data, baked: baked.blocks, warnings: baked.warnings };
}

/** minecraft:test/row：沿 x 排的 4 格：cube_a、cube_b、half、cube_a（y = 0、z = 0） */
/** minecraft:test/hut：3 × 3 × 3 的小屋：砖、镂空的叶子、半透明的玻璃、发光的荧石都有 */
async function hutStructure(id: string): Promise<ResourcePayload> {
  const palette = ['minecraft:air', 'test:brick', 'test:leaf', 'test:glass', 'minecraft:glowstone'];
  const baked = await bakeBlockStates(palette, readBlockJson);
  const blocks = Uint16Array.from({ length: 27 }, (_, i) => {
    const [x, z, y] = [i % 3, Math.floor(i / 3) % 3, Math.floor(i / 9)];
    if (x === 1 && z === 1) return y === 0 ? 4 : 0;
    return y === 2 ? 2 : x === 1 || z === 1 ? 3 : 1;
  });
  const data = { formatVersion: 1, id, format: 'nbt', name: 'hut', size: [3, 3, 3], palette, blocks, dataVersion: null, stats: { solid: 25, distinctStates: 4 }, warnings: [] };
  return { kind: 'structure', data, baked: baked.blocks, warnings: baked.warnings };
}
/**
 * minecraft:test/porch：3 × 2 × 2：后排（z = 0）是整面砖墙，前排（z = 1）是箱子、门的下半、空，门的上半在它上面。
 * test:door 是虚构的门：关着贴在南面（3 像素厚），打开转到西面
 */
async function porchStructure(id: string): Promise<ResourcePayload> {
  const door = (half: string) => `test:door[facing=north,half=${half},hinge=left,open=false]`;
  const palette = ['minecraft:air', 'test:brick', 'minecraft:chest[facing=south,type=single,waterlogged=false]', door('lower'), door('upper')];
  const baked = await bakeBlockStates(palette, readBlockJson);
  const blocks = Uint16Array.from([1, 1, 1, 2, 3, 0, 1, 1, 1, 0, 4, 0]);
  const data = { formatVersion: 1, id, format: 'nbt', name: 'porch', size: [3, 2, 2], palette, blocks, dataVersion: null, stats: { solid: 9, distinctStates: 4 }, warnings: [] };
  return { kind: 'structure', data, baked: baked.blocks, warnings: baked.warnings };
}
async function fakeStructure(id: string): Promise<ResourcePayload | null> {
  if (id === 'minecraft:test/hut') return hutStructure(id);
  if (id === 'minecraft:test/many') return manyStructure(id);
  if (id === 'minecraft:test/porch') return porchStructure(id);
  if (id !== 'minecraft:test/row') return null;
  const palette = ['minecraft:air', 'test:cube_a', 'test:cube_b', 'test:half'];
  const baked = await bakeBlockStates(palette, readStructureJson);
  const data = {
    formatVersion: 1,
    id,
    format: 'nbt',
    name: 'row',
    size: [4, 1, 1],
    palette,
    blocks: Uint16Array.from([1, 2, 3, 1]),
    dataVersion: null,
    stats: { solid: 4, distinctStates: 3 },
    warnings: [],
  };
  return { kind: 'structure', data, baked: baked.blocks, warnings: baked.warnings };
}

let sans: Promise<VectorFontSetPayload> | null = null;

export async function fakeResolveResource(kind: ResourceKind, id: string): Promise<ResourcePayload | null> {
  if (kind === 'structure') return fakeStructure(id);
  if (kind === 'model') return fakeModel(id);
  if (kind === 'item-model') return fakeItemModel(id);
  // 不在方块目录里的方块（docs/03-assets.md 3.7.2）：只有上面虚构的 test: 方块状态（原版 ID 照旧没有，别的测试不受影响）
  if (kind === 'block-model' && (id.startsWith('test:') || id === 'minecraft:glowstone' || /^minecraft:(chest|item_frame|tnt)\[/.test(id))) {
    const baked = (await bakeBlockStates([id], readBlockJson)).blocks[0];
    return baked && baked.fallback !== 'placeholder' ? { kind: 'block-model', data: baked } : null;
  }
  if (kind === 'font' && id === EMBEDDED_UNIFONT_RESOURCE_ID) return structuredClone(await embeddedUnifont());
  if (kind === 'font' && id === EMBEDDED_SANS_FONT_ID) return structuredClone(await (sans ??= loadEmbeddedSans()));
  if (kind === 'font') {
    if (id === 'minecraft:alt') return testRunes();
    return vanillaFont && id === 'minecraft:default' ? testFont() : null;
  }
  if (kind === 'sound-meta') {
    // M6b：多变体事件（权重 1、2、1）和单变体事件；其余事件没有定义
    if (id === 'test:multi') {
      return {
        kind: 'sound',
        variants: [
          { file: 'test:multi/a', volume: 1, pitch: 1, weight: 1 },
          { file: 'test:multi/b', volume: 0.8, pitch: 1.1, weight: 2 },
          { file: 'test:multi/c', volume: 1, pitch: 0.9, weight: 1 },
        ],
      };
    }
    if (id === 'test:single') return { kind: 'sound', variants: [{ file: 'test:single/only', volume: 0.5, pitch: 1.2, weight: 1 }] };
    return null;
  }
  if (kind !== 'texture') return null;
  if (id.includes('does_not_exist') || id.includes('missing') || missingTextures.has(id)) return null;
  if (id.startsWith('test:scene/')) return { kind: 'rgba', width: 16, height: 16, data: image(16, 16, (x, y) => scenePixel(id.slice('test:scene/'.length), x, y)) };
  if (id === 'test:anim') {
    const data = image(16, 64, (_x, y) => [...ANIM_COLORS[y >> 4]!, 255]);
    return { kind: 'rgba', width: 16, height: 64, data, mcmeta: JSON.stringify({ animation: { frametime: 2 } }) };
  }
  // 同样四帧，frametime 4、两帧之间混合（.mcmeta 的 interpolate，T-ANIM-TEX-ENG）
  if (id === 'test:anim_interp') {
    const data = image(16, 64, (_x, y) => [...ANIM_COLORS[y >> 4]!, 255]);
    return { kind: 'rgba', width: 16, height: 64, data, mcmeta: JSON.stringify({ animation: { frametime: 4, interpolate: true } }) };
  }
  if (id === 'test:panel') {
    // 4 像素宽的红边框，中间绿色（九宫格测试）
    const data = image(16, 16, (x, y) => (x < 4 || y < 4 || x >= 12 || y >= 12 ? [255, 0, 0, 255] : [0, 255, 0, 255]));
    return { kind: 'rgba', width: 16, height: 16, data };
  }
  if (id === 'test:panel_tile') {
    // 平铺九宫格（T-SPR-TILE-ENG）：红角 4 像素；边和中间分左右（上下）两半：横边左黄右青、竖边上黄下青、中间左绿右蓝。
    // .mcmeta 是九宫格、没有 stretch_inner（中间平铺）
    const Y: [number, number, number, number] = [255, 255, 0, 255];
    const C: [number, number, number, number] = [0, 255, 255, 255];
    const data = image(16, 16, (x, y) => {
      const ex = x < 4 || x >= 12;
      const ey = y < 4 || y >= 12;
      if (ex && ey) return [255, 0, 0, 255];
      if (ey) return x < 8 ? Y : C;
      if (ex) return y < 8 ? Y : C;
      return x < 8 ? [0, 255, 0, 255] : [0, 0, 255, 255];
    });
    return { kind: 'rgba', width: 16, height: 16, data, mcmeta: JSON.stringify({ gui: { scaling: { type: 'nine_slice', width: 16, height: 16, border: 4 } } }) };
  }
  if (id === 'minecraft:item/diamond') {
    // 左半边透明，右半边不透明（物品挤出测试）
    const c = fakeColor(id);
    const data = image(16, 16, (x) => (x < 8 ? [0, 0, 0, 0] : [...c, 255]));
    return { kind: 'rgba', width: 16, height: 16, data };
  }
  // 监守者的发光层（T-ENG-PT-18）：生物发光层是 4 像素一格的青色，全透明、半透明、不透明轮着来；其余几层全透明
  if (id.startsWith('minecraft:entity/warden/warden_')) {
    const glow = id.endsWith('bioluminescent_layer');
    const cell = (x: number, y: number) => ((x >> 2) + (y >> 2)) % 3;
    const data = image(128, 128, (x, y) => (glow && cell(x, y) ? [0, 255, 255, [0, 128, 255][cell(x, y)]!] : [0, 0, 0, 0]));
    return { kind: 'rgba', width: 128, height: 128, data };
  }
  const c = fakeColor(id);
  return { kind: 'rgba', width: 16, height: 16, data: image(16, 16, () => [...c, 255]) };
}
