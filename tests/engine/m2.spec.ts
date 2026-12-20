// pnpm test:engine：M2 的引擎部分（docs/02-engine.md 2.8、03-assets.md）：贴图缺失、动画贴图、方块、物品、文字、精灵、缩略图。
// 资源来自测试页里的假资源栈（纯色色块，tests/engine/harness/fake-resources.ts），没有原版字体时文字走系统字体。
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { _electron as electron, expect, test, type ElectronApplication, type Page } from '@playwright/test';
import type { Harness } from './harness/harness';

const ROOT = resolve(import.meta.dirname, '../..');
const ELECTRON = createRequire(join(ROOT, 'apps/desktop/package.json'))('electron') as string;

let app: ElectronApplication;
let page: Page;

test.beforeAll(async () => {
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) if (v !== undefined && k !== 'ELECTRON_RUN_AS_NODE' && k !== 'NODE_OPTIONS') env[k] = v;
  app = await electron.launch({ executablePath: ELECTRON, args: [join(import.meta.dirname, 'electron-main.mjs')], env });
  page = await app.firstWindow();
  await page.waitForFunction(() => window.harnessReady === true);
});

test.afterAll(async () => {
  await app?.close();
});

type Fn = { [K in keyof Harness]: Harness[K] extends (...a: infer A) => infer R ? (...a: A) => R : never };
function call<K extends keyof Harness>(name: K, ...args: Parameters<Fn[K]>): Promise<Awaited<ReturnType<Fn[K]>>> {
  return page.evaluate(
    ([n, a]) => (window.harness[n as keyof Harness] as (...x: unknown[]) => unknown)(...(a as unknown[])),
    [name, args] as const,
  ) as Promise<Awaited<ReturnType<Fn[K]>>>;
}

const HD = { width: 1920, height: 1080, fps: 20 };

function near(actual: number[], expected: number[], tol: number): void {
  expect(actual.length).toBe(expected.length);
  actual.forEach((v, i) => expect(Math.abs(v - expected[i]!), `channel ${i}: ${actual.join(',')} vs ${expected.join(',')}`).toBeLessThanOrEqual(tol));
}

/** 和引擎里一样：sRGB 系数先换到线性空间再乘，近似等于 sRGB 里直接乘 */
const shade = (c: [number, number, number], k: number) => c.map((v) => Math.round(v * k));

test('T-AST-3 引用不存在的贴图、方块、物品：得到占位图和警告，不抛错', async () => {
  const r = await call('scenario', 'missing', {}, HD, [0], [[900, 480], [1000, 480]]);
  expect(r.warnings.some((w) => w.includes('minecraft:block/does_not_exist') && w.includes('placeholder'))).toBe(true);
  expect(r.warnings.some((w) => w.includes('minecraft:not_a_block'))).toBe(true);
  expect(r.warnings.some((w) => w.includes('minecraft:not_an_item'))).toBe(true);
  // 品红与黑的棋盘
  near(r.frames[0]![0]!, [248, 0, 248, 255], 1);
  near(r.frames[0]![1]!, [0, 0, 0, 255], 1);
});

test('T-TPL-OPT-1 可选贴图：没有时返回 null、不记警告；有时和普通贴图一样', async () => {
  const stone = await call('fakeColor', 'minecraft:block/stone');
  const r = await call('scenario', 'optional', {}, HD, [0], [[960, 540]]);
  expect(r.warnings).toEqual([]);
  near(r.frames[0]![0]!, [...stone, 255], 1);
});

test('T-TPL-OPT-2 可选方块、物品：目录里没有或贴图不全时返回 null、不记警告；贴图齐全时和普通句柄一样；非可选的照旧', async () => {
  const stone = await call('fakeColor', 'minecraft:block/stone');
  const diamond = await call('fakeColor', 'minecraft:item/diamond');
  const points: [number, number][] = [[660, 540], [1340, 540], [1180, 540]];
  const check = (frame: number[][]) => {
    near(frame[0]!, [...stone, 255], 1);
    near(frame[1]!, [...diamond, 255], 1);
    // 钻石贴图左半边透明
    expect(frame[2]![3]).toBe(0);
  };
  const full = await call('scenario', 'optional-handles', {}, HD, [0], points);
  expect(full.warnings).toEqual(['optional:null,handle,null,handle,handle']);
  check(full.frames[0]!);
  // 草方块缺侧面叠加层、绿宝石缺贴图：可选句柄都是 null（方块 ID 当物品时按方块的全部贴图算）
  await call('setFakeMissingTextures', ['minecraft:block/grass_block_side_overlay', 'minecraft:item/emerald']);
  try {
    const partial = await call('scenario', 'optional-handles', {}, HD, [0], points);
    expect(partial.warnings).toEqual(['optional:null,null,null,null,null', 'texture minecraft:block/grass_block_side_overlay is missing; a placeholder is used']);
    check(partial.frames[0]!);
  } finally {
    await call('setFakeMissingTextures', []);
  }
});

test('T-ITEM-GUI-ENG 物品栏视角：方块是斜视角的小方块，顶、左（东）、右（北）三面按界面光照 1、0.6505、0.4；平面物品正对镜头；同一帧两次逐字节相同', async () => {
  const stone = await call('fakeColor', 'minecraft:block/stone');
  const diamond = await call('fakeColor', 'minecraft:item/diamond');
  // 石头的格子中心在 (660, 540)、边长 400：面中心 = 法线 × 0.5 经 display.gui 转、× 0.625 × 400。
  // 顶 (0, 108)，左 (−88, −44)，右 (88, −44)（设计单位，+y 向上；HD 下 1 设计单位 = 1 像素）
  const points: [number, number][] = [[660, 432], [572, 584], [748, 584], [1340, 540], [660, 300]];
  const r = await call('scenario', 'gui-item', {}, HD, [0, 0], points);
  expect(r.warnings).toEqual(['kind:block,item']);
  const [top, left, right, flat, above] = r.frames[0]!;
  // 引擎把 sRGB 系数换到线性空间、在线性空间里乘（同世界里的面明暗）；系数小时和 sRGB 里直接乘差得多（0.4 时差约 5），这里照引擎算
  const lin = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  const enc = (c: number) => (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055);
  const shadeLinear = (c: [number, number, number], k: number) => c.map((v) => Math.round(enc(lin(v / 255) * lin(k)) * 255));
  near(top!, [...shadeLinear(stone, 1), 255], 2);
  near(left!, [...shadeLinear(stone, 0.6505), 255], 2);
  near(right!, [...shadeLinear(stone, 0.4), 255], 2);
  near(flat!, [...diamond, 255], 1);
  // 小方块的上沿约在格子中心上方 0.49 格（196 像素）：再往上是透明的
  expect(above![3]).toBe(0);
  expect(r.frames[1]).toEqual(r.frames[0]);
});

test('T-ITM-MDL-ENG 目录里没有的物品按资源栈的物品定义画：平面物品逐层叠、层按定义着色；带元素的物品按方块模型画、物品栏视角按 display.gui；只有 special 的可选句柄为 null', async () => {
  const base = await call('fakeColor', 'test:item/base');
  const diamond = await call('fakeColor', 'minecraft:item/diamond');
  const cube = await call('fakeColor', 'test:block/cube_a');
  const lin = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  const enc = (c: number) => (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055);
  const shadeLinear = (c: [number, number, number], k: number) => c.map((v) => Math.round(enc(lin(v / 255) * lin(k)) * 255));
  // 物品栏视角的顶面中心：格子中心上方 0.5 × 0.625 × cos30° × 300 ≈ 81 像素
  const points: [number, number][] = [[560, 540], [760, 540], [1260, 540], [1660, 459], [960, 300]];
  const r = await call('scenario', 'item-model', {}, HD, [0, 0], points);
  expect(r.warnings).toEqual(['item-model:item,block,true']);
  const [left, right, south, top, empty] = r.frames[0]!;
  // 左半边只有第一层（乘白色），右半边第二层盖上去、乘 #808080
  near(left!, [...base, 255], 1);
  near(right!, [...shadeLinear(diamond, 128 / 255), 255], 2);
  near(south!, [...shadeLinear(cube, 0.8), 255], 2);
  near(top!, [...cube, 255], 2);
  expect(empty![3]).toBe(0);
  expect(r.frames[1]).toEqual(r.frames[0]);
});

test('T-ANIM-TEX-ENG interpolate 的动画贴图：精灵按游戏刻混合两帧（frametime 4：t = 0 … 0.15 混入下一帧 0、1/4、2/4、3/4，t = 0.2 换帧）；ctx.resources.animation 与之一致', async () => {
  const colors = await call('animColors');
  const r = await call('scenario', 'anim-interp', {}, HD, [0, 1, 2, 3, 4, 2], [[960, 540]]);
  expect(r.warnings).toEqual(['anim:4,true,0,1,0.75;still:null']);
  // 照游戏在 8 位 sRGB 值上混：trunc(d × 当前 + (1 − d) × 下一帧)，d = 1 − mix
  const mixed = (a: number[], b: number[], m: number) => a.map((v, i) => Math.trunc((1 - m) * v + m * b[i]!));
  const want = [0, 0.25, 0.5, 0.75].map((m) => mixed(colors[0]!, colors[1]!, m));
  want.push(colors[1]!, want[2]!);
  r.frames.forEach((f, i) => near(f[0]!, [...want[i]!, 255], 1));
  // 乱序：第 2 帧渲染两次逐字节相同
  expect(r.frames[5]).toEqual(r.frames[2]);
});

test('T-AST-4（引擎）4 帧动画贴图、frametime 2：t = 0, 0.1, 0.2, 0.3, 0.4 依次显示第 0, 1, 2, 3, 0 帧', async () => {
  const colors = await call('animColors');
  // 20 fps：第 0、2、4、6、8 帧就是 t = 0 … 0.4
  const r = await call('scenario', 'anim', {}, HD, [0, 2, 4, 6, 8], [[960, 540]]);
  expect(r.warnings).toEqual([]);
  const seq = [0, 1, 2, 3, 0];
  r.frames.forEach((f, i) => near(f[0]!, [...colors[seq[i]!]!, 255], 1));
});

test('方块：面明暗、shading: false、着色、逐实例不透明度与染色', async () => {
  const stone = await call('fakeColor', 'minecraft:block/stone');
  const grassTop = await call('fakeColor', 'minecraft:block/grass_block_top');
  const wool = await call('fakeColor', 'minecraft:block/white_wool');
  const r = await call('scenario', 'block', {}, HD, [0], [[360, 540], [660, 540], [960, 540], [1260, 540], [1560, 540], [100, 100]]);
  expect(r.warnings).toEqual([]);
  const [south, flat, grass, half, red, empty] = r.frames[0]!;
  near(south!, [...shade(stone, 0.8), 255], 3);
  near(flat!, [...stone, 255], 1);
  // 草的着色 #91BD59 乘在贴图上（顶面明暗 1.0）。游戏在 sRGB 里相乘，引擎在线性空间里乘（顶点色），
  // 两者只在 sRGB 曲线偏离幂函数的地方差一点：暗色上差到 4–5（decisions.md M2b）
  near(grass!, [Math.round((grassTop[0] * 0x91) / 255), Math.round((grassTop[1] * 0xbd) / 255), Math.round((grassTop[2] * 0x59) / 255), 255], 6);
  near(half!, [...shade(wool, 0.8), 128], 3);
  near(red!, [Math.round(wool[0] * 0.8), 0, 0, 255], 3);
  expect(empty![3]).toBe(0);
});

test('物品：按不透明像素挤出，透明的部分没有几何', async () => {
  const diamond = await call('fakeColor', 'minecraft:item/diamond');
  const r = await call('scenario', 'item', {}, HD, [0], [[880, 540], [1040, 540], [1040, 400]]);
  expect(r.warnings).toEqual([]);
  const [left, right, upper] = r.frames[0]!;
  expect(left![3]).toBe(0);
  near(right!, [...diamond, 255], 1);
  near(upper!, [...diamond, 255], 1);
});

test('文字：资源栈的位图字体（墨水宽度 + 1 像素间距）、阴影为正文颜色 × 0.25', async () => {
  await call('setFakeVanillaFont', true);
  try {
    // A、B 的墨水宽度 2、3 → 前进 3、4，共 7 个字体像素；高 8。size 10 → 70×80
    const r = await call('scenario', 'text', { text: 'AB' }, HD, [0], [[65, 205], [85, 205], [85, 215]]);
    expect(r.warnings).toEqual(['text-size:70x80']);
    const [ink, gap, shadow] = r.frames[0]!;
    near(ink!, [255, 255, 255, 255], 1);
    expect(gap![3]).toBe(0);
    near(shadow!, [64, 64, 64, 255], 1);
  } finally {
    await call('setFakeVanillaFont', false);
  }
});

test('T-TXT-RICH-ENG 分段文字：各段各自的颜色和粗体、阴影按各段颜色 × 1/4；乱码字的帧只由 t 决定（同一帧两次相同）', async () => {
  await call('setFakeVanillaFont', true);
  try {
    // A 前进 3、粗体 B 前进 4 + 1、A 3、B 4：共 15 个字体像素；size 10 → 150 × 80。文字左上角在 (60, 200)
    const obf: [number, number][] = [140, 150, 160, 170, 180, 190, 200, 210].map((x) => [x + 5, 205]);
    const r = await call('scenario', 'rich-text', {}, HD, [0, 1, 0], [[65, 205], [85, 215], [95, 205], [125, 205], ...obf]);
    expect(r.warnings).toEqual(['text-size:150x80']);
    const [red, redShadow, blue, blueBold] = r.frames[0]!;
    near(red!, [255, 0, 0, 255], 1);
    near(redShadow!, [63, 0, 0, 255], 1);
    near(blue!, [0, 0, 255, 255], 1);
    near(blueBold!, [0, 0, 255, 255], 1);
    expect(r.frames[2]).toEqual(r.frames[0]);
  } finally {
    await call('setFakeVanillaFont', false);
  }
});

test('T-TXT-OUT-ENG 文字描边四方向：上下左右是描边色、字形外角缺一个像素；不写方向时仍是八方向（外角有描边）', async () => {
  await call('setFakeVanillaFont', true);
  try {
    // A 的墨迹 2 × 7 个字体像素，size 10：四方向那段左上角在 (60, 200)，八方向那段在 (60, 500)；各取左上外角、左边、上边
    const at = (y: number): [number, number][] => [[55, y - 5], [55, y + 5], [65, y - 5]];
    const r = await call('scenario', 'text-outline', {}, HD, [0], [...at(200), ...at(500)]);
    const [corner4, left4, top4, corner8, left8, top8] = r.frames[0]!;
    expect(corner4![3]).toBe(0);
    for (const p of [left4!, top4!, corner8!, left8!, top8!]) near(p, [0, 0, 0, 255], 1);
  } finally {
    await call('setFakeVanillaFont', false);
  }
});

test('T-COVER-7-ENG 粗描边：宽 2 个字体像素（20 像素）的连续描边，角是圆的（对角 22.6 像素处透明）；正文仍是白色', async () => {
  await call('setFakeVanillaFont', true);
  try {
    // 墨迹左上角在 (60, 200)：左 15、上 15 像素和对角 12 × 12 像素都在描边里；对角 16 × 16（距离 22.6）在描边外
    const r = await call('scenario', 'text-outline-thick', {}, HD, [0], [[45, 205], [65, 185], [48, 188], [44, 184], [65, 205]]);
    const [left, top, corner, outside, ink] = r.frames[0]!;
    for (const p of [left!, top!, corner!]) near(p, [0, 0, 0, 255], 1);
    expect(outside![3]).toBe(0);
    near(ink!, [255, 255, 255, 255], 1);
  } finally {
    await call('setFakeVanillaFont', false);
  }
});

test('T-TXT-CRISP-ENG crisp 文字：字边落在半个输出像素上时是硬边（正好压线的像素归右边）；默认的半透明', async () => {
  await call('setFakeVanillaFont', true);
  try {
    // A 的墨迹 2 × 7 个字体像素，size 10，左边在 x = 60.5、右边在 80.5；默认那段在 y 200–270，crisp 那段在 500–570
    const r = await call('scenario', 'text-crisp', {}, HD, [0], [[60, 230], [80, 230], [70, 230], [60, 530], [80, 530], [70, 530], [59, 530]]);
    const [softL, softR, softMid, crispL, crispR, crispMid, crispOut] = r.frames[0]!;
    for (const p of [softL!, softR!]) {
      expect(p[3]).toBeGreaterThan(110);
      expect(p[3]).toBeLessThan(146);
    }
    for (const p of [softMid!, crispL!, crispMid!]) near(p, [255, 255, 255, 255], 1);
    expect(crispR![3]).toBe(0);
    expect(crispOut![3]).toBe(0);
  } finally {
    await call('setFakeVanillaFont', false);
  }
});

test('T-TXT-INK-ENG 取字形的像素：和 text.create 同一套排版和字体（资源栈位图字体）；cells 2 时宽高加倍；cells 只能是 1 或 2', async () => {
  await call('setFakeVanillaFont', true);
  try {
    const r = await call('scenario', 'text-ink', {}, HD, [], []);
    // A、B 的墨水宽度 2、3 → 前进 3、4，共 7 列；高 8 行，第 0–6 行有墨
    const row = '1101110';
    expect(r.warnings).toEqual([`ink:7x8:${Array(7).fill(row).join('/')}/0000000`, 'fine:14x16', 'cells:RangeError']);
  } finally {
    await call('setFakeVanillaFont', false);
  }
});

test('文字：没有原版字体时整段用系统字体（含中文），不报缺字形', async () => {
  const ok = await call('scenario', 'text', { text: 'A中' }, HD, [0], []);
  expect(ok.warnings).toHaveLength(1);
  const [w, h] = ok.warnings[0]!.replace('text-size:', '').split('x').map(Number);
  expect(w).toBeGreaterThan(100);
  expect(h).toBeGreaterThan(80);
});

test('T-ANIM-32 文字缓存：同样的参数再 setup 一次（命中缓存）画面和警告都与第一次相同；换文字画面变，换回来又相同（位图字体和系统字体）', async () => {
  for (const vanilla of [true, false]) {
    await call('setFakeVanillaFont', vanilla);
    try {
      const r = await call('textCache', 'AB中', 'BA', HD);
      expect(r.second).toEqual(r.first);
      expect(r.fourth).toEqual(r.first);
      expect(r.third.hash).not.toBe(r.first.hash);
    } finally {
      await call('setFakeVanillaFont', false);
    }
  }
});

test('T-ANIM-31 逐字动画的排版与整段文字一致：位图字体（含空格、多行、三种对齐）和 unihex 的中文字形', async () => {
  for (const mode of [true, 'unihex'] as const) {
    await call('setFakeVanillaFont', mode);
    try {
      const texts = mode === 'unihex' ? ['A中国B', '中 国\nDA'] : ['ABCD', 'AB CD', 'AB C\nDA B'];
      for (const text of texts)
        for (const align of ['left', 'center', 'right'] as const) {
          const r = await call('charsLayout', text, align, HD);
          expect(r.ink, `${text} ${align}`).toBeGreaterThan(100);
          expect(r.diff, `${text} ${align}`).toBe(0);
        }
    } finally {
      await call('setFakeVanillaFont', false);
    }
  }
});

test('文字：原版字体里缺的字形用系统字体按像素补上（前进宽度同游戏的 Unifont 字形）', async () => {
  await call('setFakeVanillaFont', true);
  try {
    // 测试字体只有 A–D：“中”由系统字体补，前进宽度 8 + 1 = 9 个字体像素；A 前进 3 → 共 12 个字体像素，size 10 → 宽 120
    const r = await call('scenario', 'text', { text: 'A中' }, HD, [0], []);
    expect(r.warnings).toEqual(['text-size:120x80']);
  } finally {
    await call('setFakeVanillaFont', false);
  }
});

test('T-FNT-12 内嵌 Unifont 的两种模式（引擎里、导出路径）：普通模式 ASCII 用原版、中文用 Unifont，强制 Unicode 全用 Unifont，没有原版素材时普通模式全用 Unifont；两次画面相同', async () => {
  // 测试字体的 A 前进 3；Unifont 的 A 前进 4、中文 9；Unifont 字形高 8 个字体像素；size 10
  const size = async (text: string, family: string) => (await call('scenario', 'text', { text, font: { family } }, HD, [0], [])).warnings;
  await call('setFakeVanillaFont', true);
  try {
    expect(await size('AA', 'embedded:default')).toEqual(['text-size:60x80']);
    expect(await size('A中', 'embedded:default')).toEqual(['text-size:120x80']);
    expect(await size('A中', 'embedded:uniform')).toEqual(['text-size:130x80']);
    const pts: [number, number][] = [[70, 240], [75, 245], [80, 250], [90, 255], [100, 260], [110, 245], [150, 250], [170, 255]];
    const a = await call('scenario', 'text', { text: 'A中文', font: { family: 'embedded:default' } }, HD, [0], pts);
    const b = await call('scenario', 'text', { text: 'A中文', font: { family: 'embedded:default' } }, HD, [0], pts);
    expect(b.frames).toEqual(a.frames);
  } finally {
    await call('setFakeVanillaFont', false);
  }
  // 没有原版素材：普通模式等于全部用 Unifont（不是 minecraft:default 那样整段换成系统字体）
  expect(await size('A中', 'embedded:default')).toEqual(['text-size:130x80']);
});

test('精灵：九宫格的边框不拉伸，中间拉伸', async () => {
  // 800×400、边框 4 像素 × pixelSize 10 = 40：x 560–1360，y 340–740
  const r = await call('scenario', 'sprite', {}, HD, [0], [[570, 540], [590, 540], [610, 540], [960, 540], [1350, 540], [960, 350], [960, 730], [550, 540]]);
  expect(r.warnings).toEqual([]);
  const [l1, l2, inner, center, right, top, bottom, outside] = r.frames[0]!;
  for (const p of [l1, l2, right, top, bottom]) near(p!, [255, 0, 0, 255], 1);
  for (const p of [inner, center]) near(p!, [0, 255, 0, 255], 1);
  expect(outside![3]).toBe(0);
});

test('T-SPR-TILE-ENG 九宫格平铺：边从左（上）往右（下）按原大小平铺、最后一块截短，中间平铺，角原样', async () => {
  // 280 × 280 在 x 820–1100、y 400–680；角 40；中间 860–1060、440–640，一块 80（黄 / 青、绿 / 蓝各 40）
  const pts: [number, number][] = [[830, 410], [1050, 420], [990, 420], [840, 630], [840, 500], [1050, 630], [990, 460], [880, 460]];
  const r = await call('scenario', 'sprite-tile', {}, HD, [0], pts);
  expect(r.warnings).toEqual([]);
  const [corner, topLast, topCyan, leftLast, leftCyan, centerLast, centerBlue, centerGreen] = r.frames[0]!;
  near(corner!, [255, 0, 0, 255], 1);
  // 截短的最后一块只露出源的前半（拉伸的话这里是青色）
  for (const p of [topLast, leftLast]) near(p!, [255, 255, 0, 255], 1);
  for (const p of [topCyan, leftCyan]) near(p!, [0, 255, 255, 255], 1);
  for (const p of [centerLast, centerGreen]) near(p!, [0, 255, 0, 255], 1);
  near(centerBlue!, [0, 0, 255, 255], 1);
});

test('缩略图：方块（等轴视角、面明暗）和物品，64 与 128 两档', async () => {
  for (const size of [64, 128] as const) {
    const block = await call('thumbnail', 'block', 'minecraft:stone', size);
    expect(block.width).toBe(size);
    expect(block.height).toBe(size);
    expect(block.center[3]).toBe(255);
    expect(block.corner).toBe(0);
    expect(block.opaqueFraction).toBeGreaterThan(0.4);
    expect(block.opaqueFraction).toBeLessThan(0.9);
  }
  const item = await call('thumbnail', 'item', 'minecraft:diamond', 64);
  expect(item.opaqueFraction).toBeGreaterThan(0.2);
  expect(item.opaqueFraction).toBeLessThan(0.6);
});

test('T-ITM-MDL-ENG-2 物品缩略图取物品栏视角：拿在手里是 special 的按物品栏那一支画，只有 special 的立体物品（盾牌）按 display.gui 画出来', async () => {
  // test:gizmo 物品栏里是带元素的立方体，手持是引擎不画的 special；以前按手持视角画，缩略图是空的
  const gizmo = await call('thumbnail', 'item', 'test:gizmo', 64);
  expect(gizmo.center[3]).toBe(255);
  expect(gizmo.corner).toBe(0);
  expect(gizmo.opaqueFraction).toBeGreaterThan(0.3);
  expect(gizmo.opaqueFraction).toBeLessThan(0.9);
  const shield = await call('thumbnail', 'item', 'test:shield', 64);
  expect(shield.corner).toBe(0);
  expect(shield.opaqueFraction).toBeGreaterThan(0.05);
  const equipped = await call('thumbnail', 'item', 'minecraft:shield', 64);
  expect(equipped.corner).toBe(0);
  expect(equipped.opaqueFraction).toBe(shield.opaqueFraction);
});

test('T-PICK-ENG 不在方块目录里的方块按资源栈里的方块模型画：完整方块和半砖的缩略图不同，不是占位立方体', async () => {
  const cube = await call('thumbnail', 'block', 'test:cube_a', 64);
  const half = await call('thumbnail', 'block', 'test:half', 64);
  const stone = await call('thumbnail', 'block', 'minecraft:stone', 64);
  expect(cube.corner).toBe(0);
  // 完整方块和目录里的石头一样大
  expect(Math.abs(cube.opaqueFraction - stone.opaqueFraction)).toBeLessThan(0.02);
  // 半砖只占下半格：投影明显更小
  expect(half.opaqueFraction).toBeLessThan(cube.opaqueFraction * 0.85);
  expect(half.opaqueFraction).toBeGreaterThan(0.1);
});
