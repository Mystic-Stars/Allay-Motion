// 方块图层的染色只落在按群系着色的面上；箱子、潜影盒这些方块实体也能单独当方块画。
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { parseBlockState, type BakedBlock } from '../../packages/assets/src/index';
import { createBlockHandle } from '../../packages/engine/src/blocks';
import type { EngineResources } from '../../packages/engine/src/resources';
import type { SetupContext } from '../../packages/template-sdk/src/index';

const THREE = (await import(pathToFileURL(createRequire(new URL('../../packages/engine/package.json', import.meta.url)).resolve('three')).href)) as SetupContext['THREE'];

function fakeResources(asked: string[] = []) {
  const texture = new THREE.DataTexture(new Uint8Array(4), 1, 1);
  const r = {
    withTextures: () => r,
    withClean: () => r,
    texture: async (id: string) => (asked.push(id), texture),
    placeholderTexture: () => texture,
    // 宿主对方块实体只给空的部件和 fallback 'entity'
    blockModel: async (state: string): Promise<BakedBlock> =>
      ({ state, name: parseBlockState(state)!.name, parts: [], fullFaces: 0, fluid: null, fallback: 'entity', render: null }) as unknown as BakedBlock,
  };
  return r as unknown as EngineResources;
}
type Mesh = InstanceType<typeof THREE.Mesh>;
const colors = async (id: string, color?: string) => {
  const mesh = (await createBlockHandle(fakeResources(), id, color ? { color } : undefined, () => undefined)).single() as Mesh;
  const g = mesh.geometry;
  // 每个顶点：法线朝上还是别的方向用 y 判断，第 k 个面的四个顶点颜色相同
  return Array.from({ length: g.getAttribute('position').count / 4 }, (_, f) => {
    const a = g.getAttribute('color');
    return [a.getX(f * 4), a.getY(f * 4), a.getZ(f * 4)] as const;
  });
};

describe('T-ENG-BLOCK-DYE-1 方块染色', () => {
  it('草方块只染草，泥土的侧面和底面照旧', async () => {
    const [plain, dyed] = [await colors('minecraft:grass_block'), await colors('minecraft:grass_block', '#FF0000')];
    const changed = plain.map((c, i) => c.some((v, k) => Math.abs(v - dyed[i]![k]!) > 1e-6));
    // 顶面和四个侧面的草边叠加层
    expect(changed.filter(Boolean).length).toBe(5);
    for (const [i, c] of dyed.entries()) if (changed[i]) expect(c[1]).toBe(0);
  });

  it('没有着色面的方块整块染；写错的颜色报错', async () => {
    for (const c of await colors('minecraft:stone', '#0000FF')) expect([c[0], c[1]]).toEqual([0, 0]);
    await expect(createBlockHandle(fakeResources(), 'minecraft:stone', { color: 'red' }, () => undefined)).rejects.toThrow('#RRGGBB');
  });
});

describe('T-ENG-BLOCK-DYE-2 方块实体当方块画', () => {
  it.each([
    ['minecraft:chest[facing=east]', 'minecraft:entity/chest/normal'],
    ['minecraft:lime_shulker_box', 'minecraft:entity/shulker/shulker_lime'],
  ])('%s 用实体贴图，不画占位格子', async (id, texture) => {
    const asked: string[] = [];
    const warnings: string[] = [];
    const mesh = (await createBlockHandle(fakeResources(asked), id, undefined, (m) => warnings.push(m))).single() as Mesh;
    expect(asked).toEqual([texture]);
    expect(warnings).toEqual([]);
    expect(mesh.geometry.getAttribute('position').count).toBeGreaterThan(24);
  });
});
