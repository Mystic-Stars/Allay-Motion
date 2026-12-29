// 存档导入的尺寸限制和网格预算不同。夹具只用一个自己定义的完整立方体，不读游戏数据。
import { describe, expect, it, vi } from 'vitest';
import { bakeBlockStates, structureFromGrid } from '../../packages/assets/src/index';
import { AssetError, EngineResources, type ResolveResource } from '../../packages/engine/src/resources';
import { createStructureHandle, inspectStructureBudget } from '../../packages/engine/src/structures';
import { MAX_STRUCTURE_DRAW_CALLS, MAX_STRUCTURE_TRIANGLES, measureStructureMesh } from '../../packages/engine/src/structure-mesh';
import { optionalStructure } from '../../packages/templates/_lib/src/optional-structure';
import type { SetupContext } from '../../packages/template-sdk/src';
import { AnimationDocSchema, newAnimationDoc } from '../../apps/desktop/src/shared/animation/schema';
import { budgetWarnings, structureChecks, verifyStructureChecks } from '../../apps/desktop/src/renderer/engine-host/structure-check';
import { BudgetResultSchema, MeshRequestSchema } from '../../apps/desktop/src/renderer/engine-host/structure-check-protocol';

const id = 'user:' + '1'.repeat(32);
const palette = ['minecraft:air', 'test:stone'];
const files: Record<string, unknown> = {
  'assets/test/blockstates/stone.json': { variants: { '': { model: 'test:block/stone' } } },
  'assets/test/models/block/stone.json': {
    textures: { t: 'test:block/stone' },
    elements: [{ from: [0, 0, 0], to: [16, 16, 16], faces: Object.fromEntries(['up', 'down', 'north', 'south', 'east', 'west'].map((f) => [f, { texture: '#t', cullface: f }])) }],
  },
};
async function cube(n: number): Promise<ResolveResource> {
  const data = structureFromGrid({ size: [n, n, n], palette, blocks: new Uint16Array(n ** 3).fill(1) }, id);
  const { blocks: baked } = await bakeBlockStates(data.palette, async (path) => files[path] ?? null);
  return async (kind, key) => {
    if (kind === 'texture') return { kind: 'rgba', width: 1, height: 1, data: new Uint8Array(4).fill(255) };
    return kind === 'structure' && key === id ? { kind, data, baked, warnings: [] } : null;
  };
}
const wall = (key: string, more: object = {}) => ({ type: 'structure', id: key, name: key, structure: id, props: {}, ...more });
const doc = (layers: unknown[]) => AnimationDocSchema.parse({ ...newAnimationDoc('test'), duration: 15, layers });

describe('T-STR-BUDGET 结构预算预检', () => {
  it('多于 256 组不能合批的材质超限；模板走替代画面时也能区分超限和缺少原版', async () => {
    const count = MAX_STRUCTURE_DRAW_CALLS + 1;
    const blocks = Array.from({ length: count }, (_, i) => i + 1);
    const grid = { size: [count, 1, 1] as const, blocks, palette: ['minecraft:air', ...blocks.map((i) => `test:surface${i}`)] };
    const baked = blocks.map((i) => ({
      state: grid.palette[i]!, name: grid.palette[i]!, fullFaces: 0, fluid: null, fallback: null, render: null,
      parts: [{ choices: [{ weight: 1, quads: [{ pos: [0, 1, 0, 0, 1, 1, 1, 1, 1, 1, 1, 0], uv: [0, 1, 0, 0, 1, 0, 1, 1], texture: `test:block/${i}`, cull: 'up' as const, dir: 'up' as const, tint: null, shade: true }] }] }],
    }));
    expect(() => measureStructureMesh(grid, [null, ...baked], { renderOf: () => 'opaque' }, new Map())).toThrow(/257 draw calls/);
    const log: string[] = [];
    const ctx = {
      warn: (message: string) => log.push(message),
      resources: { structure: async (_id: string, opts: { onBudgetExceeded(kind: string, limit: number): void }) => {
        opts.onBudgetExceeded('drawCalls', MAX_STRUCTURE_DRAW_CALLS);
        return null;
      } },
    } as unknown as SetupContext;
    expect(await optionalStructure(ctx, id, true, 'building')).toBeNull();
    expect(budgetWarnings(log)).toMatchObject([{ structure: id, parameter: 'building', kind: 'drawCalls', limit: 256 }]);
  });
  it('55³ 碎裂仍能画，56³ 碎裂超预算，关掉碎裂保留外壳', async () => {
    const ok = await cube(55);
    const large = await cube(56);
    expect(await inspectStructureBudget(ok, id, { cutaway: true })).toEqual({ code: 'ok', triangles: 55 ** 3 * 12, drawCalls: 1 });
    expect(await inspectStructureBudget(large, id, { cutaway: true })).toEqual({ code: 'budget', kind: 'triangles', limit: MAX_STRUCTURE_TRIANGLES });
    expect(await inspectStructureBudget(large, id, {})).toEqual({ code: 'ok', triangles: 56 ** 2 * 12, drawCalls: 1 });
    expect(await inspectStructureBudget(large, id, {}, 110)).toMatchObject({ code: 'budget', kind: 'copyTriangles' });
  });

  it('缺失、超标和读取失败各走各的路径。原有可选结构仍可静默换画法', async () => {
    const resources = new EngineResources(await cube(56), () => undefined);
    const warn = vi.fn();
    const onBudgetExceeded = vi.fn();
    const opts = { optional: true, cutaway: true, onBudgetExceeded };
    expect(await createStructureHandle(resources, 'minecraft:test', opts, warn, vi.fn())).toBeNull();
    expect(onBudgetExceeded).not.toHaveBeenCalled();
    expect(await createStructureHandle(resources, id, opts, warn, vi.fn())).toBeNull();
    expect(onBudgetExceeded).toHaveBeenCalledWith('triangles', MAX_STRUCTURE_TRIANGLES);
    expect(await createStructureHandle(resources, id, { optional: true, cutaway: true }, warn, vi.fn())).toBeNull();
    expect(warn).not.toHaveBeenCalled();
    resources.dispose();
    await expect(inspectStructureBudget(async () => { throw new Error('busy'); }, id, {})).rejects.toThrow(AssetError);
    expect(await inspectStructureBudget(async () => null, id, {})).toEqual({ code: 'missing' });
  });

  it('隐藏、独显和组内偏移影响预检，单层试开碎裂仍会检查当前不可见的层', () => {
    const d = doc([
      { type: 'group', id: 'room', name: 'room', props: {}, composite: true, scene3d: true, offset: 4, solo: true },
      wall('one', { parent: 'room', from: 1, to: 3 }),
      wall('two', { parent: 'room', hidden: true }),
      wall('three'),
      { type: 'cell', parent: 'one', id: 'handle', name: 'handle', at: [1, 2, 3], props: {}, state: { powered: 'true' } },
    ]);
    expect(structureChecks(d, {}, { from: 0, to: 4 })).toHaveLength(0);
    const checks = structureChecks(d, {}, { from: 6, to: 7 });
    expect(checks).toHaveLength(1);
    expect(checks[0]).toMatchObject({ layerId: 'one', request: { id, options: { cutaway: false, movable: [{ at: [1, 2, 3], states: ['[powered=true]'] }] } } });
    expect(MeshRequestSchema.safeParse(checks[0]!.request).success).toBe(true);
    expect(structureChecks(d, {}, undefined, 'two')[0]?.request.options.cutaway).toBe(true);
  });

  it('相同请求只检查一遍，每个图层单独提示。超标信息不混入不存在的素材', async () => {
    const d = doc([wall('a'), wall('b'), wall('c', { shatter: {} })]);
    const checks = structureChecks(d);
    const inspect = vi.fn(async ({ options }: { options: { cutaway?: boolean } }) => options.cutaway ?
      { code: 'budget', kind: 'triangles', limit: MAX_STRUCTURE_TRIANGLES } as const :
      { code: 'ok', triangles: 12, drawCalls: 1 } as const);
    const issues = await verifyStructureChecks(checks, inspect);
    expect(inspect).toHaveBeenCalledTimes(2);
    expect(issues).toMatchObject([{ layerId: 'c', shatter: true, code: 'budget' }]);
    const warning = `structure ${id} exceeds triangles limit ${MAX_STRUCTURE_TRIANGLES} on layer c`;
    expect(budgetWarnings([warning, warning, `structure ${id} is not available`, 'other'], d)).toEqual(issues);
    expect((await verifyStructureChecks(checks, async () => { throw new Error('busy'); })).map((i) => i.code)).toEqual(['failed', 'failed', 'failed']);
    await expect(verifyStructureChecks(checks, inspect, AbortSignal.abort())).rejects.toMatchObject({ name: 'AbortError' });
    expect(MeshRequestSchema.safeParse({ ...checks[0]!.request, copies: 500 }).success).toBe(false);
    expect(MeshRequestSchema.safeParse({ ...checks[0]!.request, id: '../../x' }).success).toBe(false);
    expect(BudgetResultSchema.safeParse({ code: 'budget', kind: 'drawCalls', limit: -1 }).success).toBe(false);
  });
});
