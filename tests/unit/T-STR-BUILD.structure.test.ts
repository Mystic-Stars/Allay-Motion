// 即时结构和导入结构用同一批自生成模型，不读游戏文件。
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { bakeBlockStates, encodeStructureNbt, parseStructure, type StructureData } from '../../packages/assets/src/index';
import { EngineResources, textureInfo } from '../../packages/engine/src/resources';
import { createStructureBuilder, createStructureHandle } from '../../packages/engine/src/structures';
import type { SetupContext, StructureHandle } from '../../packages/template-sdk/src/index';

const THREE = (await import(pathToFileURL(createRequire(new URL('../../packages/engine/package.json', import.meta.url)).resolve('three')).href)) as SetupContext['THREE'];
const files = new Map<string, unknown>();
const faces = Object.fromEntries(['up', 'down', 'north', 'south', 'east', 'west'].map(face => [face, { texture: '#t' }]));
function model(name: string, ...boxes: number[][]) {
  files.set(`assets/test/models/block/${name}.json`, {
    textures: { t: `test:block/${name}` }, elements: boxes.map(box => ({ from: box.slice(0, 3), to: box.slice(3), faces })),
  });
  return { model: `test:block/${name}` };
}
const stairs = model('stairs', [0, 0, 0, 16, 8, 16], [0, 8, 0, 16, 16, 8]);
files.set('assets/test/blockstates/stairs.json', { variants: {
  'facing=north,shape=straight': stairs,
  'facing=east,shape=straight': { ...stairs, y: 90 },
  'facing=east,shape=outer_left': model('corner', [0, 0, 0, 16, 8, 16], [8, 8, 0, 16, 16, 8]),
} });
files.set('assets/test/blockstates/slab.json', { variants: {
  'type=top': model('top', [0, 8, 0, 16, 16, 16]), 'type=bottom': model('bottom', [0, 0, 0, 16, 8, 16]),
} });
files.set('assets/test/blockstates/furnace.json', { variants: { 'lit=true': model('lit', [0, 0, 0, 16, 16, 16]) } });
files.set('assets/test/blockstates/lantern.json', { variants: { 'hanging=true': model('hanging', [5, 6, 5, 11, 16, 11]) } });
files.set('assets/minecraft/blockstates/oak_sign.json', { variants: { '': { model: 'test:block/sign' } } });
files.set('assets/test/models/block/sign.json', { textures: { particle: 'test:block/wood' } });
const read = async (path: string) => files.get(path) ?? null;
const fixture: Pick<StructureData, 'size' | 'palette' | 'blocks' | 'dataVersion'> = {
  size: [3, 2, 2], dataVersion: null,
  palette: ['minecraft:air', 'test:slab[type=top]', 'test:slab[type=bottom]', 'test:stairs[facing=north,shape=straight]',
    'test:stairs[facing=east,shape=straight]', 'test:stairs[facing=east,shape=outer_left]', 'test:furnace[lit=true]', 'test:lantern[hanging=true]'],
  blocks: Uint16Array.of(3, 4, 5, 2, 1, 6, 0, 0, 7, 0, 0, 2),
};
const noop = () => undefined;
function setup() {
  const states: string[] = [], warnings: string[] = [];
  let done = false;
  const resources = new EngineResources(async (kind, id) => {
    if (kind === 'font' && id === 'minecraft:default') {
      const data = new Uint8Array(8 * 8 * 4).fill(255);
      return { kind, providers: [{ type: 'bitmap', ascent: 7, height: 8, rows: [[65]], image: { width: 8, height: 8, data } }], skipped: [] };
    }
    if (kind === 'structure') {
      const data = parseStructure(encodeStructureNbt(fixture), { id, name: 'test' });
      return { kind, data, baked: (await bakeBlockStates(data.palette, read)).blocks, warnings: [] };
    }
    if (kind === 'block-model') {
      states.push(id);
      if (id === 'test:missing') return null;
      const [data] = (await bakeBlockStates([id], read)).blocks;
      return { kind, data };
    }
    return kind === 'texture' && id !== 'test:block/lit' ? { kind: 'rgba', width: 1, height: 1, data: new Uint8Array(4).fill(255) } : null;
  }, noop);
  const build = createStructureBuilder(resources, message => warnings.push(message), noop, () => done);
  return { build, resources, states, warnings, finish() { done = true; } };
}
function snapshot(handle: StructureHandle) {
  return handle.mesh().object.children.map(child => {
    if (!(child instanceof THREE.Mesh) || !(child.material instanceof THREE.MeshBasicMaterial) || !child.material.map) throw new Error('结构材质异常');
    return {
      texture: textureInfo(child.material.map)?.id, index: child.geometry.index?.array,
      attributes: ['position', 'uv', 'color', 'blockId'].map(name => child.geometry.getAttribute(name).array),
    };
  });
}

describe('T-STR-BUILD 模板即时结构', () => {
  it('T-STR-BUILD-1 非对称网格逐顶点与同一输入的第二次构造、导入 NBT 一致', async () => {
    const { build, resources, states } = setup();
    const { size, palette, blocks } = fixture;
    const a = await build({ size, palette, blocks });
    const b = await build({ size, palette, blocks: Uint32Array.from(blocks) });
    const imported = await createStructureHandle(resources, 'minecraft:test/row', undefined, noop, noop);
    if (!imported) throw new Error('测试结构装载失败');
    expect(a.blockCount).toBe(8);
    expect(a.block(7)).toEqual({ x: 2, y: 1, z: 1, step: 0, name: 'test:slab' });
    expect(states).toHaveLength(7);
    const vertices = snapshot(a);
    expect(vertices).toEqual(snapshot(b));
    expect(vertices).toEqual(snapshot(imported));
    expect(vertices.map(group => group.texture)).toEqual(expect.arrayContaining(['test:block/hanging', 'test:block/top', 'test:block/bottom', 'test:block/corner', 'placeholder']));
    expect(a.warnings.join(' ')).toContain('test:block/lit');
    const mesh = a.mesh();
    mesh.setBlock(7, [0, 1, 0], 0.5, 0.6);
    mesh.setOpacity(0.8);
    mesh.commit();
    expect(() => mesh.setBlock(8, [0, 0, 0], 1)).toThrow(RangeError);
    mesh.dispose();
    resources.dispose();
  });

  it('T-STR-BUILD-2 属性排序、去重、隐藏和同步快照，互不串用网格', async () => {
    const { build, states } = setup();
    const blocks = [1, 2, 3];
    const p = build({ size: [3, 1, 1], palette: ['air', ' TEST:stairs[shape=straight, facing=EAST]', 'test:stairs[facing=east,shape=straight]', 'barrier'], blocks });
    blocks.fill(0);
    const h = await p;
    expect(states).toEqual(['test:stairs[facing=east,shape=straight]']);
    expect(h.blockCount).toBe(2);
    expect(h.warnings.join(' ')).toContain('barrier');
    const hidden = await build({ size: [3, 1, 1], palette: ['air', 'barrier'], blocks: [1, 1, 1] });
    expect(hidden.warnings).toContain('隐藏了 3 个 minecraft:barrier');
    expect((await build({ size: [3, 1, 1], palette: ['air'], blocks })).blockCount).toBe(0);
    expect((await build({ size: [1, 1, 1], palette: ['air', 'test:slab[type=top]'], blocks: [1] }, { hide: ['test:slab'] })).blockCount).toBe(0);
  });

  it('T-STR-BUILD-3 坏状态、越界格、宿主缺模型都显示占位并报告位置', async () => {
    const { build, warnings } = setup();
    const result = await build({ size: [4, 1, 1], palette: ['air', 'test:unknown', 'test:missing', 'bad['], blocks: [1, 2, 3, 65537] });
    expect(result.blockCount).toBe(4);
    expect(snapshot(result).map(group => group.texture)).toEqual(['placeholder']);
    for (const part of ['test:unknown', 'test:missing', 'palette[3]', 'blocks[3]']) {
      expect(result.warnings.join(' ')).toContain(part);
      expect(warnings.join(' ')).toContain(part);
    }
  });

  it('T-STR-BUILD-4 越过尺寸、体积、调色板上限、非法下标和重复实体在预取前拒绝', async () => {
    const { build, states } = setup();
    const grid = { size: [1, 1, 1] as const, palette: ['air', 'chest'], blocks: [1] };
    const entry = { index: 0, data: { kind: 'chest' } };
    await expect(build({ ...grid, size: [1025, 1, 1] })).rejects.toThrow();
    await expect(build({ ...grid, size: [257, 256, 256] })).rejects.toThrow();
    await expect(build({ ...grid, palette: Array<string>(65536).fill('air') })).rejects.toThrow();
    await expect(build({ ...grid, palette: ['stone'] })).rejects.toThrow();
    for (const blocks of [[], [1, 1], [NaN], [1.5], [-1]]) await expect(build({ ...grid, blocks })).rejects.toThrow();
    for (const blockEntities of [[entry, entry], [{ ...entry, index: 1 }], [{ index: 0, data: { kind: 'unknown' } }]]) {
      await expect(build({ ...grid, blockEntities })).rejects.toThrow();
    }
    expect(states).toEqual([]);
  });

  it('T-STR-BUILD-6 复用资源栈重建告示牌，文字按 setup 独立持有', async () => {
    const { resources } = setup();
    const owned: InstanceType<typeof THREE.Texture>[] = [];
    const make = (text: string) => {
      const side = { messages: [text, '', '', ''], color: 'black', glowing: false };
      return createStructureBuilder(resources, noop, tex => owned.push(tex), () => false)({
        size: [1, 1, 1], palette: ['air', 'oak_sign[rotation=0]'], blocks: [1],
        blockEntities: [{ index: 0, data: { kind: 'sign', front: side, back: side, waxed: false } }],
      });
    };
    const a = await make('A'), b = await make('AA');
    expect(a.id).toBe(b.id);
    expect(owned).toHaveLength(2);
    expect(owned[0]).not.toBe(owned[1]);
    const count = (tex: InstanceType<typeof THREE.Texture>) => textureInfo(tex)!.pixels.reduce((n, v) => n + v, 0);
    expect(count(owned[0]!)).toBeGreaterThan(0);
    expect(count(owned[1]!)).toBeGreaterThan(count(owned[0]!));
    const spies = owned.map(tex => vi.spyOn(tex, 'dispose'));
    resources.dispose();
    for (const spy of spies) expect(spy).not.toHaveBeenCalled();
    for (const tex of owned) tex.dispose();
  });

  it('T-STR-BUILD-7 未等待的请求在 setup 结束后停止', async () => {
    const { build, finish, resources } = setup();
    const p = build({ size: [1, 1, 1], palette: ['air', 'test:missing'], blocks: [1] });
    finish();
    await expect(p).rejects.toThrow(/setup/);
    resources.dispose();
  });

  it('T-STR-BUILD-8 超过绘制调用预算时拒绝，不丢弃额外的方块', async () => {
    const palette = ['air', ...Array.from({ length: 257 }, (_, i) => `test:cube_${i}`)];
    const resources = new EngineResources(async (kind, id) => {
      if (kind !== 'block-model') return null;
      const [data] = (await bakeBlockStates(['test:furnace[lit=true]'], read)).blocks;
      if (!data) throw new Error('缺少测试模型');
      for (const part of data.parts) for (const choice of part.choices) for (const q of choice.quads) q.texture = id;
      return { kind, data };
    }, noop);
    const build = createStructureBuilder(resources, noop, noop, () => false);
    await expect(build({ size: [257, 1, 1], palette, blocks: palette.slice(1).map((_, i) => i + 1) })).rejects.toThrow(/257 draw calls/);
    resources.dispose();
  });

  it('T-STR-BUILD-5 setup 结束后同步拒绝，不能从 update 发请求', () => {
    const { finish, build, states } = setup();
    finish();
    expect(() => build({ size: [1, 1, 1], palette: ['air', 'test:missing'], blocks: [1] })).toThrow(/setup/);
    expect(states).toEqual([]);
  });
});
