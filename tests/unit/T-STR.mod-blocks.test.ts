import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { bakeBlockStates, bakedTextures, BakedBlocksSchema, buildBlockReport, layerItemIds, resolveItemModel, textureIdToPath, type ReadJson } from '../../packages/assets/src';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { importZipPack, openZipPack } from '../../apps/desktop/src/main/resources';
import { solidPng, writeZip } from './helpers/resource-fixtures';

// T-STR-MOD：模组 jar 当资源包用，结构里的模组方块按它自带的方块状态和模型画，画不全的说清是哪些、为什么。
// jar 全部现拼，没有任何模组的文件

const cube = (texture: string, extra: object = {}) => ({ textures: { all: texture, particle: texture }, elements: [{ from: [0, 0, 0], to: [16, 16, 16], ...extra, faces: Object.fromEntries(['up', 'down', 'north', 'south', 'east', 'west'].map((f) => [f, { texture: '#all', cullface: f }])) }] });
const slab = { textures: { all: 'fake:block/plank' }, elements: [{ from: [0, 0, 0], to: [16, 8, 16], faces: { north: { texture: '#all' }, up: { texture: '#all' } } }] };
const state = (model: string) => ({ variants: { '': { model } } });
const FILES: Record<string, unknown> = {
  'blockstates/plank.json': state('fake:block/plank'),
  'models/block/base.json': cube('fake:block/none'),
  'models/block/plank.json': { parent: 'fake:block/base', textures: { all: 'fake:block/plank' } },
  'blockstates/seat.json': { variants: { 'facing=north': { model: 'fake:block/seat' }, 'facing=east': { model: 'fake:block/seat', y: 90 } } },
  'models/block/seat.json': slab,
  'blockstates/rail.json': { multipart: [{ apply: { model: 'fake:block/seat' } }, { when: { lit: 'true' }, apply: { model: 'fake:block/lamp' } }] },
  'models/block/lamp.json': cube('fake:block/plank', { light_emission: 12 }),
  'blockstates/dyed.json': state('fake:block/dyed'),
  'models/block/dyed.json': { textures: { all: 'fake:block/plank' }, elements: [{ from: [0, 0, 0], to: [16, 16, 16], faces: { up: { texture: '#all', tintindex: 0 } } }] },
  // 形状写在代码里：只有粒子贴图、告示牌、什么都没有
  'blockstates/door.json': state('fake:block/door'),
  'models/block/door.json': { textures: { particle: 'fake:block/plank' } },
  'blockstates/willow_sign.json': state('fake:block/door'),
  'blockstates/ghost.json': state('fake:block/ghost'),
  'models/block/ghost.json': { textures: {} },
  // 自定义加载器：别的模型的 ID、内嵌的模型、没有可用的部分
  'blockstates/goblet.json': state('fake:block/goblet'),
  'models/block/goblet.json': { loader: 'fake:goblet', model: 'fake:block/seat', liquid: 'fake:block/none', textures: { particle: 'fake:block/plank' } },
  'blockstates/knot.json': state('fake:block/knot'),
  'models/block/knot.json': { loader: 'fake:knot', liquid: 'fake:block/plank', knot: slab },
  // 看不见的屏障：粒子贴图取物品图标。薄片：侧面厚度是零，写成 #missing
  'blockstates/barrier.json': state('fake:block/barrier'),
  'models/block/barrier.json': { textures: { particle: 'fake:item/knife' } },
  'blockstates/sheet.json': state('fake:block/sheet'),
  'models/block/sheet.json': { textures: { all: 'fake:block/plank' }, elements: [{ from: [0, 1, 0], to: [16, 1, 16], faces: { up: { texture: '#all' }, north: { texture: '#missing' }, east: { texture: '#missing' } } }] },
  'blockstates/board.json': state('fake:block/board'),
  'models/block/board.json': { loader: 'fake:board' },
  // 缺文件
  'blockstates/no_model.json': state('fake:block/no_parent'),
  'models/block/no_parent.json': { parent: 'other:block/gone' },
  'blockstates/no_texture.json': state('fake:block/no_texture'),
  'models/block/no_texture.json': cube('fake:block/gone'),
  // 斜着转、转轴在很远的地方：不能让整个结构读不进来
  'blockstates/tilted.json': state('fake:block/tilted'),
  'models/block/tilted.json': { textures: { all: 'fake:block/plank' }, elements: [
    { from: [30, 30, 0], to: [32, 32, 16], rotation: { origin: [-16, -16, 8], axis: 'z', angle: 45 }, faces: { up: { texture: '#all' } } },
    { from: [0, 0, 0], to: [16, 16, 16], rotation: { origin: [9000, 0, 0], axis: 'z', angle: 90 }, faces: { up: { texture: '#all' } } },
  ] },
  'models/item/knife.json': { parent: 'minecraft:item/generated', textures: { layer0: 'fake:item/knife' } },
  'models/item/plate.json': { ...slab, display: { gui: { rotation: [30, 225, 0], translation: [0, 0, 0], scale: [0.6, 0.6, 0.6] } } },
  'models/item/parts/handle.json': slab,
};

let dir: string;
beforeEach(() => void (dir = mkdtempSync(join(tmpdir(), 'allay-t-str-mod-'))));
afterEach(() => rmSync(dir, { recursive: true, force: true }));

async function fakeMod() {
  const file = join(dir, 'fake-mod.jar');
  writeZip(file, [
    { name: 'META-INF/MANIFEST.MF', data: 'Manifest-Version: 1.0\n' },
    { name: 'fabric.mod.json', data: '{}' },
    { name: 'com/example/Main.class', data: 'not run' },
    { name: 'data/fake/recipe/plank.json', data: '{}' },
    // 有的模组用带 BOM 的编辑器存 JSON
    ...Object.entries(FILES).map(([path, json], i) => ({ name: `assets/fake/${path}`, data: (i % 2 ? '\uFEFF' : '') + JSON.stringify(json) })),
    ...['block/plank', 'item/knife'].map((t) => ({ name: `assets/fake/textures/${t}.png`, data: solidPng('#804020') })),
  ]);
  const userData = join(dir, 'userData');
  mkdirSync(userData, { recursive: true });
  const imported = await importZipPack(file, userData);
  return openZipPack(imported.path, 'zip:fake', 'fake-mod');
}

const jsonOf = (layer: Awaited<ReturnType<typeof fakeMod>>): ReadJson => async (path) => {
  // 原版层里有的父模型
  if (path === 'assets/minecraft/models/item/generated.json') return { parent: 'builtin/generated' };
  const bytes = await layer.read(path);
  return bytes ? JSON.parse(new TextDecoder().decode(bytes)) : null;
};

describe('T-STR-MOD-1 模组 jar 当资源包', () => {
  it('没有 pack.mcmeta 也能用；只露出 assets/，class 和数据包查不到、读不到', async () => {
    const layer = await fakeMod();
    expect(layer.has('assets/fake/blockstates/plank.json')).toBe(true);
    for (const path of ['com/example/Main.class', 'fabric.mod.json', 'META-INF/MANIFEST.MF', 'data/fake/recipe/plank.json']) {
      expect(layer.has(path)).toBe(false);
      expect(await layer.read(path)).toBeNull();
    }
    expect(layer.list('').every((p) => p.startsWith('assets/'))).toBe(true);
    layer.close();
  });
});

describe('T-STR-MOD-2 结构里的模组方块', () => {
  it('父模型、旋转、multipart、发光、没有染色规则的，都按模型画，过得了线程边界', async () => {
    const layer = await fakeMod();
    const palette = ['minecraft:air', 'fake:plank', 'fake:seat[facing=east]', 'fake:rail[lit=true]', 'fake:rail[lit=false]', 'fake:dyed', 'fake:goblet', 'fake:knot', 'fake:tilted'];
    const r = await bakeBlockStates(palette, jsonOf(layer));
    layer.close();
    const quads = r.blocks.map((b) => b?.parts.flatMap((p) => p.choices[0]!.quads) ?? []);
    expect(quads.map((q) => q.length)).toEqual([0, 6, 2, 8, 2, 1, 2, 2, 1]);
    expect(r.blocks[1]!.fullFaces).toBe(63);
    expect(quads[2]!.map((q) => q.dir).sort()).toEqual(['east', 'up']);
    expect(quads[3]!.filter((q) => q.light === 12)).toHaveLength(6);
    expect(quads[5]![0]!.tint).toBeNull();
    expect(r.untinted).toEqual(palette.map((s) => s === 'fake:dyed'));
    expect(() => BakedBlocksSchema.parse(r.blocks)).not.toThrow();
  });
});

describe('T-STR-MOD-3 哪些方块画不全', () => {
  it('按方块合并格数，每种说出原因和画成了什么；代码渲染的不会变成空气', async () => {
    const layer = await fakeMod();
    const palette = ['minecraft:air', 'fake:plank', 'fake:door', 'fake:willow_sign[rotation=1]', 'fake:ghost', 'fake:goblet', 'fake:board', 'fake:no_model', 'fake:no_texture', 'fake:dyed', 'gone:thing[a=1]', 'gone:thing[a=2]', 'fake:sheet', 'fake:barrier'];
    const counts = [500, 100, 9, 8, 7, 6, 5, 4, 3, 2, 10, 20, 1, 1];
    const baked = await bakeBlockStates(palette, jsonOf(layer));
    const missingTextures = new Set(baked.blocks.flatMap((b) => (b ? bakedTextures(b) : [])).filter((t) => !layer.has(textureIdToPath(t)!)));
    layer.close();
    for (const b of baked.blocks.slice(1, -1)) expect(b!.parts.some((p) => p.choices[0]!.quads.length > 0), b!.name).toBe(true);
    const report = buildBlockReport({ palette, counts, ...baked, missingTextures });
    expect(report).toMatchObject({ total: 176, kinds: 12, untinted: [{ id: 'fake:dyed', count: 2 }] });
    expect(report.problems).toEqual([
      { id: 'gone:thing', count: 30, problem: 'no-blockstate', drawn: 'placeholder', missing: [] },
      { id: 'fake:door', count: 9, problem: 'code-rendered', drawn: 'particle', missing: [] },
      { id: 'fake:willow_sign', count: 8, problem: 'code-rendered', drawn: 'particle', missing: [] },
      { id: 'fake:ghost', count: 7, problem: 'code-rendered', drawn: 'placeholder', missing: [] },
      { id: 'fake:goblet', count: 6, problem: 'code-rendered', drawn: 'partial', missing: [] },
      { id: 'fake:board', count: 5, problem: 'code-rendered', drawn: 'placeholder', missing: [] },
      { id: 'fake:no_model', count: 4, problem: 'missing-model', drawn: 'placeholder', missing: ['other:block/gone'] },
      { id: 'fake:no_texture', count: 3, problem: 'missing-texture', drawn: 'placeholder', missing: ['fake:block/gone'] },
      { id: 'fake:barrier', count: 1, problem: 'code-rendered', drawn: 'nothing', missing: [] },
    ]);
  });
});

describe('T-STR-MOD-4 模组物品', () => {
  it('没有物品定义也进清单、按 models/item 画；子文件夹里的零件不算物品', async () => {
    const layer = await fakeMod();
    expect(layerItemIds(layer)).toEqual(['fake:knife', 'fake:plate']);
    expect((await resolveItemModel('fake:knife', jsonOf(layer)))!.model).toMatchObject([{ type: 'generated', layers: [{ texture: 'fake:item/knife' }] }]);
    expect((await resolveItemModel('fake:plate', jsonOf(layer)))!.gui).toMatchObject([{ type: 'elements', gui: { rotation: [30, 225, 0] } }]);
    layer.close();
  });
});
