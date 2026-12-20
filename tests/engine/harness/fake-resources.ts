// test:engine 的假资源栈：纯色色块和几张拼出来的测试图，只是测试数据，不是产品素材（docs/09-compliance.md 9.6）。
// minecraft:default 由 setFakeVanillaFont 控制，关闭时走系统字体。符文字体独立使用程序生成的测试点阵。
import { bakeBlockStates, parseUnifontOtf, parseUnihex, resolveItemModel, type ReadJson } from '../../../packages/assets/src/index';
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

// 即时结构也走宿主的单状态烘焙。普通方块用目录的面，目录外的测试形状由盒子组成。
// 只提供夹具声明的状态，拼错的名字或朝向仍会触发缺模型警告。
type Box = [number, number, number, number, number, number];
function fixtureModel(name: string, ...boxes: Box[]) {
  const faces = Object.fromEntries(['up', 'down', 'north', 'south', 'east', 'west'].map(face => [face, { texture: '#t' }]));
  STRUCTURE_FILES[`assets/test/models/block/${name}.json`] = {
    textures: { t: `test:block/${name}`, particle: '#t' },
    elements: boxes.map(box => ({ from: box.slice(0, 3), to: box.slice(3), faces })),
  };
  return { model: `test:block/${name}` };
}

function fixtureStates(names: string[], variants: Record<string, { model: string; x?: number; y?: number }>) {
  for (const name of names) STRUCTURE_FILES[`assets/minecraft/blockstates/${name}.json`] = { variants };
}

fixtureStates(['spruce_slab', 'dark_oak_slab', 'stone_slab', 'cut_copper_slab', 'tuff_brick_slab', 'deepslate_tile_slab', 'deepslate_brick_slab'], {
  'type=top': fixtureModel('slab_top', [0, 8, 0, 16, 16, 16]),
  'type=bottom': fixtureModel('slab_bottom', [0, 0, 0, 16, 8, 16]),
});
const upperStep = fixtureModel('upper_step', [0, 8, 0, 16, 16, 16], [0, 0, 0, 16, 8, 8]);
fixtureStates(['spruce_stairs', 'stone_stairs', 'dark_oak_stairs'], {
  'facing=west,half=bottom,shape=straight': { ...fixtureModel('west_step', [0, 0, 0, 16, 8, 16], [0, 8, 0, 16, 16, 8]), y: 270 },
  'facing=north,half=top,shape=straight': upperStep,
  'facing=north,half=bottom,shape=straight': fixtureModel('step', [0, 0, 0, 16, 8, 16], [0, 8, 0, 16, 16, 8]),
  'facing=east,half=top,shape=straight': { ...upperStep, y: 90 },
  'facing=west,half=top,shape=straight': { ...upperStep, y: 270 },
});
fixtureStates(['dark_oak_trapdoor', 'spruce_trapdoor'], {
  'facing=east,half=bottom,open=false': { ...fixtureModel('east_lid', [0, 0, 0, 16, 3, 16]), y: 270 },
  'facing=north,half=bottom,open=true': { ...fixtureModel('north_lid', [0, 0, 0, 16, 16, 3]), y: 180 },
  'facing=south,half=bottom,open=false': fixtureModel('lid', [0, 0, 0, 16, 3, 16]),
  'facing=south,half=bottom,open=true': fixtureModel('upright_lid', [0, 0, 0, 16, 16, 3]),
});
const cluster = fixtureModel('cluster', [2, 0, 2, 14, 6, 14], [5, 6, 5, 11, 12, 11]);
fixtureStates(['amethyst_cluster'], { 'facing=up': cluster, 'facing=south': { ...cluster, x: 270 } });
fixtureStates(['spruce_fence'], { '': fixtureModel('post', [6, 0, 6, 10, 16, 10]) });
fixtureStates(['dark_oak_fence'], {
  'east=true,north=false,south=false,west=false': fixtureModel('east_post', [6, 0, 6, 10, 16, 10], [10, 6, 7, 16, 9, 9], [10, 12, 7, 16, 15, 9]),
  'east=true,north=false,south=false,west=true': fixtureModel('cross_post', [6, 0, 6, 10, 16, 10], [0, 6, 7, 16, 9, 9], [0, 12, 7, 16, 15, 9]),
  'east=false,north=false,south=false,west=true': fixtureModel('west_post', [6, 0, 6, 10, 16, 10], [0, 6, 7, 6, 9, 9], [0, 12, 7, 6, 15, 9]),
});
// 试炼房的独立方块。格栅和刷怪笼保留空隙，以覆盖后层可见性和深度。
for (const name of ['tuff_bricks', 'polished_tuff']) {
  fixtureStates([name], { '': fixtureModel(name, [0, 0, 0, 16, 16, 16]) });
}
fixtureStates(['copper_bulb'], { 'lit=true,powered=false': fixtureModel('lamp_on', [0, 0, 0, 16, 16, 16]) });
fixtureStates(['oxidized_cut_copper_stairs'], {
  'facing=south,half=bottom,shape=straight': fixtureModel('southern_step', [0, 0, 0, 16, 8, 16], [0, 8, 8, 16, 16, 16]),
});
const rails: Box[] = [];
for (let i = 0; i < 16; i += 5) {
  rails.push([0, i, 0, 16, i + 1, 1], [0, i, 15, 16, i + 1, 16]);
  rails.push([i, 0, 0, i + 1, 16, 1], [i, 0, 15, i + 1, 16, 16]);
}
fixtureStates(['trial_spawner'], {
  'ominous=false,trial_spawner_state=inactive': fixtureModel('idle_cage', ...rails,
    [0, 0, 1, 16, 2, 15], [0, 14, 1, 16, 16, 15], [0, 2, 1, 1, 14, 15], [15, 2, 1, 16, 14, 15]),
});
fixtureStates(['copper_grate'], {
  'waterlogged=false': fixtureModel('open_grid', ...rails, [0, 0, 1, 16, 1, 15], [0, 15, 1, 16, 16, 15]),
});
fixtureStates(['cobweb'], { '': fixtureModel('web', [0, 0, 7, 16, 16, 8], [7, 0, 0, 8, 16, 16]) });

// 末地传送门框的空槽和嵌眼是不同的状态。夹具保留四向变换与高度差。
const emptyPortal = fixtureModel('portal_frame', [0, 0, 0, 16, 13, 16]);
const filledPortal = fixtureModel('portal_frame_eye', [0, 0, 0, 16, 13, 16], [4, 13, 4, 12, 16, 12]);
const portalStates: Record<string, { model: string; y: number }> = {};
for (const [index, facing] of ['north', 'east', 'south', 'west'].entries()) {
  portalStates[`eye=false,facing=${facing}`] = { ...emptyPortal, y: 90 * index };
  portalStates[`eye=true,facing=${facing}`] = { ...filledPortal, y: 90 * index };
}
fixtureStates(['end_portal_frame'], portalStates);
fixtureStates(['stripped_dark_oak_log', 'stripped_spruce_log'], { 'axis=y': fixtureModel('beam', [0, 0, 0, 16, 16, 16]) });
fixtureStates(['chain'], { 'axis=y': fixtureModel('chain', [7, 0, 7, 9, 16, 9]) });
fixtureStates(['lantern', 'soul_lantern'], { 'hanging=true': fixtureModel('lamp', [5, 2, 5, 11, 11, 11], [7, 11, 7, 9, 16, 9]) });
// 古城塔楼的立柱、墙和四向梯子。只声明模板实际使用的状态，缺项仍由模型解析器报告。
fixtureStates(['polished_basalt'], { 'axis=y': fixtureModel('basalt_column', [0, 0, 0, 16, 16, 16]) });
fixtureStates(['chiseled_deepslate'], { '': fixtureModel('carved_stone', [0, 0, 0, 16, 16, 16]) });
fixtureStates(['deepslate_tile_wall'], {
  'east=none,north=none,south=none,up=true,west=none': fixtureModel('stone_post', [4, 0, 4, 12, 16, 12]),
});
const ladder = fixtureModel('ladder', [1, 0, 14, 3, 16, 16], [13, 0, 14, 15, 16, 16],
  [3, 1, 14, 13, 3, 16], [3, 7, 14, 13, 9, 16], [3, 13, 14, 13, 15, 16]);
const stair = fixtureModel('stone_step', [0, 0, 0, 16, 8, 16], [0, 8, 0, 16, 16, 8]);
const directions = ['north', 'east', 'south', 'west'];
fixtureStates(['ladder'], Object.fromEntries(directions.map((dir, i) => [
  'facing=' + dir, { ...ladder, y: 90 * i },
])));
fixtureStates(['deepslate_tile_stairs'], Object.fromEntries(directions.map((dir, i) => [
  'facing=' + dir + ',half=bottom,shape=straight', { ...stair, y: 90 * i },
])));
fixtureStates(['white_candle'], { 'candles=3': fixtureModel('candles', [4, 0, 5, 6, 6, 7], [8, 0, 8, 10, 8, 10], [10, 0, 4, 12, 5, 6]) });
// 空模型让烘焙器交给双箱的方块实体路径。
fixtureStates(['chest'], { 'facing=south': fixtureModel('chest') });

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
  // C325 的假物品定义。药液与透明瓶身分层，确认只有药液会跟着颜色参数变化。
  'assets/minecraft/items/splash_potion.json': { model: { type: 'minecraft:model', model: 'test:item/bottle' } },
  'assets/test/models/item/bottle.json': {
    parent: 'minecraft:item/generated',
    textures: { layer0: 'minecraft:item/potion_overlay', layer1: 'test:item/glass_rim' },
  },
  'assets/minecraft/items/chorus_fruit.json': { model: { type: 'minecraft:model', model: 'test:item/fruit' } },
  'assets/test/models/item/fruit.json': { parent: 'minecraft:item/generated', textures: { layer0: 'test:item/fruit' } },
  'assets/test/items/layered.json': { model: { type: 'minecraft:model', model: 'test:item/layered', tints: [{ type: 'minecraft:constant', value: -1 }, { type: 'minecraft:constant', value: -8355712 }] } },
  'assets/test/models/item/layered.json': { parent: 'minecraft:item/generated', textures: { layer0: 'test:item/base', layer1: 'minecraft:item/diamond' } },
  'assets/test/items/gizmo.json': { model: { type: 'minecraft:select', property: 'minecraft:display_context', cases: [{ when: 'gui', model: { type: 'minecraft:model', model: 'test:block/cube_a' } }], fallback: { type: 'minecraft:special', base: 'test:block/cube_a', model: { type: 'minecraft:trident' } } } },
  'assets/test/items/only_special.json': { model: { type: 'minecraft:special', base: 'test:block/cube_a', model: { type: 'minecraft:trident' } } },
  // test:shield：只有 special 的盾牌（实体渲染），物品栏视角按 base 模型的 display.gui 摆（数值是测试自定的）
  'assets/test/items/shield.json': { model: { type: 'minecraft:special', base: 'test:item/shield', model: { type: 'minecraft:shield' } } },
  // C175 副手请求盾牌的正式 ID，仍用上面的虚构模型、测试自定变换和程序生成的纯色纹理。
  'assets/minecraft/items/shield.json': { model: { type: 'minecraft:special', base: 'test:item/shield', model: { type: 'minecraft:shield' } } },
  'assets/test/models/item/shield.json': { gui_light: 'front', display: { gui: { rotation: [15, -25, 0], translation: [0, 0, 0], scale: [0.6, 0.6, 0.6] } } },
  ...BUNDLE_FILES,
  ...STRUCTURE_FILES,
};
const readItemJson: ReadJson = async (path) => ITEM_FILES[path] ?? null;

async function fakeItemModel(id: string): Promise<ResourcePayload | null> {
  const data = await resolveItemModel(id, readItemJson);
  return data ? { kind: 'item-model', data } : null;
}

/** minecraft:test/row：沿 x 排的 4 格：cube_a、cube_b、half、cube_a（y = 0、z = 0） */
async function fakeStructure(id: string): Promise<ResourcePayload | null> {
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
  if (kind === 'item-model') return fakeItemModel(id);
  // 只烘焙上面登记的虚构状态，包括 test: 样例和模板实际请求的方块名。没有匹配状态时仍返回空。
  if (kind === 'block-model') {
    const [data] = (await bakeBlockStates([id], readStructureJson)).blocks;
    return data && data.fallback !== 'placeholder' ? { kind, data } : null;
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
  if (id === 'test:item/glass_rim') {
    const data = image(16, 16, (x, y) => [198, 222, 243, x === 0 || y === 0 || x === 15 || y === 15 ? 255 : 0]);
    return { kind: 'rgba', width: 16, height: 16, data };
  }
  // 上半张全透明、下半张全实，错误地对整个图集取样时两个测点会给出不同结果。
  if (id === 'test:clip_anim' || id === 'test:clip_interp') {
    const data = image(16, 32, (_x, y) => [255, 255, 255, y < 16 ? 0 : 255]);
    return { kind: 'rgba', width: 16, height: 32, data,
      mcmeta: JSON.stringify({ animation: { frametime: 2, interpolate: id === 'test:clip_interp' } }) };
  }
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
  const c = fakeColor(id);
  return { kind: 'rgba', width: 16, height: 16, data: image(16, 16, () => [...c, 255]) };
}
