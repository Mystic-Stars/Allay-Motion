// 结构编辑器第 2 步（docs/structures.md 13.3、13.5）：拾取、改格子、分块增量重建、方块面板、方块数的口径。
// T-STR-ED-1（放、删）、T-STR-ED-5（改一格只重建相关分块）、T-STR-ED-8（方块面板的搜索和退路）在这里；
// 撤销重做在第 5 步补进 T-STR-ED-1。
import { createRequire } from 'node:module';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { bakeBlockStates, parseStructure, type ReadJson } from '../../packages/assets/src/index';
import { planStructureMesh } from '../../packages/engine/src/structure-mesh';
import type { SetupContext } from '../../packages/template-sdk/src/index';
import { cameraSpec, fitOrbit, rayAt, rotateOrbit, type Orbit } from '../../apps/desktop/src/renderer/features/structure-editor/orbit';
import { cellIndex, chunksAffected, pickCell, setCell } from '../../apps/desktop/src/renderer/features/structure-editor/pick';
import { BLOCK_CATEGORIES, blockCategory, blockIdFromPath, blockName, buildBlockList, catalogBlockList, isPlaceable, paletteRows, parseLang, searchBlocks } from '../../apps/desktop/src/renderer/features/structure-editor/blocks';
import { StructureService, UserStructureStore } from '../../apps/desktop/src/main/resources/structures';
import { gz, vanillaNbt } from './helpers/nbt-writer';

const THREE = (await import(pathToFileURL(createRequire(new URL('../../packages/engine/package.json', import.meta.url)).resolve('three')).href)) as SetupContext['THREE'];

async function loadStore() {
  (globalThis as { window?: unknown }).window ??= { allay: {} };
  return import('../../apps/desktop/src/renderer/features/structure-editor/store');
}

describe('拾取的射线和 Three 的相机一致', () => {
  it.each(['persp', 'ortho'] as const)('%s：屏幕上几个点发出的射线经过 Three 反投影的同一点', (mode) => {
    const o: Orbit = rotateOrbit(fitOrbit([10, 6, 8], 16 / 9), 37, -12);
    const spec = cameraSpec(o, mode);
    const aspect = 16 / 9;
    const cam =
      mode === 'persp'
        ? new THREE.PerspectiveCamera(spec.fov, aspect, 0.05, 8000)
        : new THREE.OrthographicCamera((-spec.orthoHeight / 2) * aspect, (spec.orthoHeight / 2) * aspect, spec.orthoHeight / 2, -spec.orthoHeight / 2, 0.05, 8000);
    cam.position.set(...spec.position);
    cam.lookAt(...spec.target);
    cam.updateMatrixWorld();
    cam.updateProjectionMatrix();
    for (const [x, y] of [[0, 0], [0.7, -0.4], [-0.9, 0.85]] as const) {
      const ray = rayAt(spec, x, y, aspect);
      const p = new THREE.Vector3(x, y, 0.5).unproject(cam);
      // p 在射线上：(p - origin) 和 dir 平行
      const v = [p.x - ray.origin[0], p.y - ray.origin[1], p.z - ray.origin[2]];
      const len = Math.hypot(...v);
      const dot = (v[0]! * ray.dir[0] + v[1]! * ray.dir[1] + v[2]! * ray.dir[2]) / len;
      expect(dot).toBeCloseTo(1, 6);
    }
  });
});

describe('拾取', () => {
  const size: [number, number, number] = [5, 4, 5];
  const solidAt = (cells: [number, number, number][]) => {
    const set = new Set(cells.map((c) => cellIndex(size, c)));
    return (i: number) => set.has(i);
  };

  it('从上往下看：碰到最上面的方块，法线朝上，放的位置在它上面', () => {
    const p = pickCell(size, { origin: [2.5, 20, 2.5], dir: [0, -1, 0] }, solidAt([[2, 0, 2], [2, 1, 2]]));
    expect(p).toMatchObject({ hit: [2, 1, 2], normal: [0, 1, 0], place: [2, 2, 2] });
    expect(p!.point[1]).toBeCloseTo(2);
  });

  it('从侧面看：碰到的面朝着相机', () => {
    const p = pickCell(size, { origin: [20, 0.5, 2.5], dir: [-1, 0, 0] }, solidAt([[1, 0, 2]]));
    expect(p).toMatchObject({ hit: [1, 0, 2], normal: [1, 0, 0], place: [2, 0, 2] });
    expect(p!.point.map((v) => Math.round(v * 1e6) / 1e6)).toEqual([2, 0.5, 2.5]);
  });

  it('什么都没碰到时落在地面上；地面在结构外、往上看时为 null', () => {
    const d = Math.SQRT1_2;
    expect(pickCell(size, { origin: [1.5, 3, 1.5 - 3], dir: [0, -d, d] }, () => false)).toMatchObject({ hit: null, normal: [0, 1, 0], place: [1, 0, 1] });
    expect(pickCell(size, { origin: [50, 3, 50], dir: [0, -1, 0] }, () => false)).toBeNull();
    expect(pickCell(size, { origin: [2, 1, 2], dir: [0, 1, 0] }, () => false)).toBeNull();
  });

  it('碰到结构最上层的方块，放的位置出了范围：place 为 null', () => {
    const p = pickCell(size, { origin: [0.5, 20, 0.5], dir: [0, -1, 0] }, solidAt([[0, 3, 0]]));
    expect(p?.hit).toEqual([0, 3, 0]);
    expect(p?.place).toBeNull();
  });
});

describe('T-STR-ED-1 放、删（改格子）', () => {
  it('放一块：调色板加一项、方块数加一；同样的再放一次没变化；删掉：方块数减一，调色板不缩', async () => {
    const { emptyStructure, displayedBlockCount } = await loadStore();
    const d = emptyStructure([4, 4, 4]);
    const i = cellIndex(d.size, [1, 0, 2]);
    expect(setCell(d, i, 'minecraft:stone')).toEqual({ index: i, from: 0, to: 1, added: true });
    expect(displayedBlockCount(d)).toBe(1);
    expect(setCell(d, i, 'minecraft:stone')).toBeNull();
    expect(setCell(d, cellIndex(d.size, [0, 0, 0]), 'minecraft:stone')).toMatchObject({ to: 1, added: false });
    expect(setCell(d, i, 'minecraft:dirt')).toMatchObject({ from: 1, to: 2, added: true });
    expect(displayedBlockCount(d)).toBe(2);
    expect(setCell(d, i, null)).toMatchObject({ from: 2, to: 0 });
    expect(displayedBlockCount(d)).toBe(1);
    expect(d.palette).toEqual(['minecraft:air', 'minecraft:stone', 'minecraft:dirt']);
    expect(setCell(d, -1, 'minecraft:stone')).toBeNull();
    expect(setCell(d, d.blocks.length, 'minecraft:stone')).toBeNull();
  });

  it('打开的结构是深拷贝：改了不影响宿主缓存里那一份', async () => {
    const { cloneStructure, emptyStructure } = await loadStore();
    const orig = { data: emptyStructure([2, 2, 2]), baked: [null], warnings: [] };
    const copy = cloneStructure(orig);
    setCell(copy.data, 0, 'minecraft:stone');
    expect(orig.data.blocks[0]).toBe(0);
    expect(orig.data.palette).toEqual(['minecraft:air']);
    expect(orig.data.stats.solid).toBe(0);
  });
});

describe('T-STR-ED-5 改一格只重建相关的分块', () => {
  it('分块内部的格子只动一个分块；贴着分块边的连邻居，最多 7 个', () => {
    const size = [48, 48, 48];
    expect(chunksAffected(size, [5, 5, 5])).toEqual(['0,0,0']);
    expect(chunksAffected(size, [15, 5, 5])).toEqual(['0,0,0', '1,0,0']);
    expect(chunksAffected(size, [16, 16, 16]).length).toBeLessThanOrEqual(7);
    expect(chunksAffected(size, [0, 0, 0])).toEqual(['0,0,0']);
  });

  it('按分块规划，各块加起来和整体规划的面数一样（分块边上的剔除一致）', async () => {
    const cube = { textures: { t: 'test:block/c' }, elements: [{ from: [0, 0, 0], to: [16, 16, 16], faces: Object.fromEntries(['up', 'down', 'north', 'south', 'east', 'west'].map((f) => [f, { texture: '#t', cullface: f }])) }] };
    const read: ReadJson = async (p) => ({ 'assets/test/blockstates/c.json': { variants: { '': { model: 'test:block/c' } } }, 'assets/test/models/block/c.json': cube })[p] ?? null;
    const palette = ['minecraft:air', 'test:c'];
    const baked = (await bakeBlockStates(palette, read)).blocks;
    const size: [number, number, number] = [20, 18, 33];
    const blocks = new Uint16Array(size[0] * size[1] * size[2]);
    for (let i = 0; i < blocks.length; i++) blocks[i] = (i * 2654435761) % 7 < 3 ? 1 : 0;
    const grid = { size, palette, blocks };
    const whole = planStructureMesh(grid, baked, { renderOf: () => 'opaque' });
    let tris = 0;
    let drawn = 0;
    for (let cy = 0; cy < 2; cy++)
      for (let cz = 0; cz < 3; cz++)
        for (let cx = 0; cx < 2; cx++) {
          const min: [number, number, number] = [cx * 16, cy * 16, cz * 16];
          const p = planStructureMesh(grid, baked, { renderOf: () => 'opaque', region: { min, max: [min[0] + 16, min[1] + 16, min[2] + 16] } });
          tris += p.triangles;
          drawn += p.blockCount;
        }
    expect(tris).toBe(whole.triangles);
    expect(drawn).toBe(whole.blockCount);
  });
});

describe('T-STR-ED-8 方块面板', () => {
  it('从方块状态文件路径认方块，只认 minecraft 下一层', () => {
    expect(blockIdFromPath('assets/minecraft/blockstates/oak_stairs.json')).toBe('minecraft:oak_stairs');
    expect(blockIdFromPath('assets/mymod/blockstates/a.json')).toBeNull();
    expect(blockIdFromPath('assets/minecraft/blockstates/sub/a.json')).toBeNull();
    expect(isPlaceable('minecraft:jigsaw')).toBe(false);
    expect(isPlaceable('minecraft:stone')).toBe(true);
  });

  it('名字：语言文件优先，其次应用自带的名称表，再其次 ID；按 ID 和两种语言的名字搜索', () => {
    const zh = parseLang(new TextEncoder().encode(JSON.stringify({ 'block.minecraft.oak_stairs': '橡木楼梯', 'item.minecraft.x': 'x' })));
    expect(zh).toEqual({ 'block.minecraft.oak_stairs': '橡木楼梯' });
    expect(blockName('minecraft:oak_stairs', zh, 'zh-CN')).toBe('橡木楼梯');
    expect(blockName('minecraft:stone', null, 'zh-CN')).toBe('石头');
    expect(blockName('minecraft:mystery', null, 'en')).toBe('minecraft:mystery');
    // 没有 zh_cn.json（本机常见）：中文界面先用自带的名称表，再用英文语言文件，最后才是 ID
    const en = parseLang(new TextEncoder().encode(JSON.stringify({ 'block.minecraft.cracked_polished_blackstone_bricks': 'Cracked Polished Blackstone Bricks', 'block.minecraft.stone': 'Stone' })));
    expect(blockName('minecraft:cracked_polished_blackstone_bricks', null, 'zh-CN', en)).toBe('Cracked Polished Blackstone Bricks');
    expect(blockName('minecraft:stone', null, 'zh-CN', en)).toBe('石头');
    expect(buildBlockList(['minecraft:cracked_polished_blackstone_bricks'], null, en)[0]!.zh).toBe('Cracked Polished Blackstone Bricks');
    const list = buildBlockList(['minecraft:oak_stairs', 'minecraft:stone', 'minecraft:jigsaw', 'minecraft:stone'], zh, null);
    expect(list.map((b) => b.id)).toEqual(['minecraft:oak_stairs', 'minecraft:stone']);
    expect(searchBlocks(list, '楼梯').map((b) => b.id)).toEqual(['minecraft:oak_stairs']);
    expect(searchBlocks(list, 'STONE').map((b) => b.id)).toEqual(['minecraft:stone']);
    expect(searchBlocks(list, 'oak 楼梯')).toHaveLength(1);
    expect(parseLang(new TextEncoder().encode('{'))).toBeNull();
  });

  it('没有原版素材时退到应用自带的方块目录', () => {
    const list = catalogBlockList();
    expect(list.length).toBeGreaterThan(200);
    expect(list.find((b) => b.id === 'minecraft:stone')?.zh).toBe('石头');
  });
});

describe('方块面板的分组（照创造模式物品栏的大类，规则写在代码里）', () => {
  it('典型方块分到对的组', () => {
    const cases: Record<string, string> = {
      'minecraft:stone_bricks': 'building', 'minecraft:oak_stairs': 'building', 'minecraft:oak_planks': 'building', 'minecraft:tuff_bricks': 'building', 'minecraft:oak_door': 'building',
      'minecraft:red_wool': 'colored', 'minecraft:light_blue_concrete': 'colored', 'minecraft:white_stained_glass': 'colored', 'minecraft:glass': 'colored', 'minecraft:terracotta': 'colored',
      'minecraft:grass_block': 'natural', 'minecraft:oak_log': 'natural', 'minecraft:diamond_ore': 'natural', 'minecraft:poppy': 'natural', 'minecraft:cobweb': 'natural', 'minecraft:stone': 'natural',
      'minecraft:crafting_table': 'functional', 'minecraft:chest': 'functional', 'minecraft:lantern': 'functional', 'minecraft:trial_spawner': 'functional', 'minecraft:oak_sign': 'functional', 'minecraft:red_bed': 'colored',
      'minecraft:redstone_wire': 'redstone', 'minecraft:repeater': 'redstone', 'minecraft:stone_button': 'redstone', 'minecraft:piston': 'redstone', 'minecraft:waxed_copper_bulb': 'redstone', 'minecraft:tnt': 'redstone',
    };
    for (const [id, cat] of Object.entries(cases)) expect([id, blockCategory(id)]).toEqual([id, cat]);
  });

  it('行：最近使用在最前（搜索时不出现），各组有标题和数量，空组不出现', () => {
    const list = buildBlockList(['minecraft:stone_bricks', 'minecraft:red_wool', 'minecraft:chest', 'minecraft:oak_log'], null, null);
    const rows = paletteRows(list, '', ['minecraft:chest', 'minecraft:not_there']);
    expect(rows.filter((r) => r.kind === 'header').map((r) => (r.kind === 'header' ? `${r.key}:${r.count}` : ''))).toEqual(['recent:1', 'building:1', 'colored:1', 'natural:1', 'functional:1']);
    expect(rows[1]).toEqual({ kind: 'block', block: expect.objectContaining({ id: 'minecraft:chest' }) });
    const searched = paletteRows(list, 'wool', ['minecraft:chest']);
    expect(searched.map((r) => (r.kind === 'header' ? r.key : r.block.id))).toEqual(['colored', 'minecraft:red_wool']);
    expect(BLOCK_CATEGORIES).toHaveLength(5);
  });
});

describe('方块数的口径（主控审第 1 步截图时指出顶栏和状态栏不一致）', () => {
  it('结构控件（主进程 structures.info 的 solid）和编辑器状态栏（displayedBlockCount）是同一个数：不算空气和结构空位、jigsaw，算被挡住的', async () => {
    const { displayedBlockCount, cloneStructure } = await loadStore();
    const dir = mkdtempSync(join(tmpdir(), 'allay-ed-'));
    try {
      // 3×3×3 实心石头（中心那块一个面都看不见），外加一个结构空位和一个 jigsaw
      const blocks = [];
      for (let y = 0; y < 3; y++) for (let z = 0; z < 3; z++) for (let x = 0; x < 3; x++) blocks.push({ pos: [x, y, z] as [number, number, number], state: 0 });
      blocks.push({ pos: [0, 3, 0] as [number, number, number], state: 1 }, { pos: [1, 3, 0] as [number, number, number], state: 2 });
      const file = gz(vanillaNbt({ size: [3, 4, 3], palette: [{ Name: 'minecraft:stone' }, { Name: 'minecraft:structure_void' }, { Name: 'minecraft:jigsaw' }], blocks }));
      const src = join(dir, 'cube.nbt');
      writeFileSync(src, file);
      const store = new UserStructureStore(join(dir, 'ud'));
      const r = await store.importFile(src);
      if (!('ok' in r) || !r.ok) throw new Error('import failed');
      const svc = new StructureService(store, { vanillaStructures: () => ({ available: false, gameVersion: null, ids: [] }), readVanillaStructure: async () => null });
      const info = await svc.info(r.structure.id);
      const data = (await svc.read(r.structure.id))!;
      const editorCount = displayedBlockCount(cloneStructure({ data, baked: [], warnings: [] }).data);
      expect(info!.solid).toBe(27);
      expect(editorCount).toBe(27);
      expect(r.structure.solid).toBe(27);
      // 渲染统计（画出来的方块）是另一回事：中心那块不画
      const read: ReadJson = async () => null;
      const baked = (await bakeBlockStates(data.palette, read)).blocks;
      expect(planStructureMesh(data, baked, { renderOf: () => 'opaque' }).blockCount).toBe(26);
      expect(parseStructure).toBeTypeOf('function');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('主进程的方块名字（resources.blockNames）', () => {
  it('从资源栈的语言文件取 block.minecraft.* 的键：jar 里的 en_us、资源索引里的 zh_cn；没有时为 null', async () => {
    const { ResourceService } = await import('../../apps/desktop/src/main/resources/service');
    const { SettingsStore } = await import('../../apps/desktop/src/main/settings-store');
    const { createLogger } = await import('../../apps/desktop/src/main/logger');
    const { writeFiles, writeZip, solidPng } = await import('./helpers/resource-fixtures');
    const { createHash } = await import('node:crypto');
    const dir = mkdtempSync(join(tmpdir(), 'allay-names-'));
    try {
      const game = join(dir, '.minecraft');
      const zhJson = JSON.stringify({ 'block.minecraft.oak_stairs': '橡木楼梯', 'item.minecraft.x': 'x' });
      const hash = createHash('sha1').update(zhJson).digest('hex');
      writeFiles(join(game, 'versions', '9.9'), { '9.9.json': JSON.stringify({ id: '9.9', type: 'release', releaseTime: '2030-01-01T00:00:00+00:00', assetIndex: { id: 'idx' } }) });
      writeZip(join(game, 'versions', '9.9', '9.9.jar'), [
        { name: 'assets/minecraft/textures/block/stone.png', data: solidPng('#808080') },
        { name: 'assets/minecraft/lang/en_us.json', data: JSON.stringify({ 'block.minecraft.oak_stairs': 'Oak Stairs', 'gui.done': 'Done' }) },
      ]);
      writeFiles(join(game, 'assets', 'indexes'), { 'idx.json': JSON.stringify({ objects: { 'minecraft/lang/zh_cn.json': { hash, size: Buffer.byteLength(zhJson) } } }) });
      writeFiles(join(game, 'assets', 'objects', hash.slice(0, 2)), { [hash]: zhJson });
      const userData = join(dir, 'ud');
      const log = createLogger(null, false);
      const settings = new SettingsStore(join(userData, 'settings.json'), log);
      await settings.load();
      const offline = { findCached: async () => null, listCached: async () => [], fetchSoundObjects: async () => ({ fetched: 0, missing: [] }) } as never;
      const svc = new ResourceService({ userDataDir: userData, builtinDir: join(dir, 'no-builtin'), settings, log, gameEnv: { platform: 'win32', appData: join(dir, 'roaming'), home: dir }, downloader: offline, onChanged: () => undefined });
      await svc.init();
      await svc.detectMinecraft();
      expect(await svc.useGameDir(game)).toEqual({ ok: true });
      const names = await svc.blockNames();
      expect(names.en).toEqual({ 'block.minecraft.oak_stairs': 'Oak Stairs' });
      expect(names.zh).toEqual({ 'block.minecraft.oak_stairs': '橡木楼梯' });
      svc.close();
    } finally {
      rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
    }
  });
});
