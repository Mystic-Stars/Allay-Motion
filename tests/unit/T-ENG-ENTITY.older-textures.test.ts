// 实体贴图按素材的版本取（entity-textures.ts）：改名的试旧名字，换过布局的搬到新布局，没有幼年贴图的用成年的缩小，
// 兔子用旧模型。贴图都是这里现算的色块，不含任何游戏素材；和真实素材的逐像素比对记在 docs/decisions.md。
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { createEntityHandle } from '../../packages/engine/src/entity';
import { loadWithOlderNames, olderEntityTextures, type TexturePixels } from '../../packages/engine/src/entity-textures';
import { EngineResources } from '../../packages/engine/src/resources';
import type { SetupContext } from '../../packages/template-sdk/src/index';

const THREE = (await import(pathToFileURL(createRequire(new URL('../../packages/engine/package.json', import.meta.url)).resolve('three')).href)) as SetupContext['THREE'];
const E = 'minecraft:entity/';

/** 每个像素的颜色都不同（按坐标和 seed），搬错一格就能看出来 */
function image(width: number, height: number, seed = 1): TexturePixels {
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) data.set([x, y, seed, 255], (y * width + x) * 4);
  return { width, height, data };
}
const at = (t: TexturePixels, x: number, y: number) => [...t.data.subarray((y * t.width + x) * 4, (y * t.width + x) * 4 + 4)];
const pack = (files: Record<string, TexturePixels>) => async (id: string) => files[id.replace(E, '')] ?? null;

/** 用一份假的资源栈建生物，返回句柄和警告 */
async function entity(files: Record<string, TexturePixels>, id: string, opts?: Parameters<typeof createEntityHandle>[2]) {
  const load = pack(files);
  const resources = new EngineResources(async (kind, name) => {
    const t = kind === 'texture' ? await load(name) : null;
    return t && { kind: 'rgba' as const, ...t };
  }, () => undefined);
  const warnings: string[] = [];
  const handle = (await createEntityHandle(resources, id, opts, (m) => warnings.push(m)))!;
  const meshes: InstanceType<typeof THREE.Mesh>[] = [];
  handle.object.traverse((o) => {
    if (o instanceof THREE.Mesh) meshes.push(o);
  });
  return { handle, warnings, meshes };
}

describe('旧版本素材里的实体贴图', () => {
  it('羊毛：1.21.1 只有 sheep_fur 时照样有羊毛层，不报缺失；两个名字都有时用新的', async () => {
    const sheep = image(64, 32);
    const old = await entity({ 'sheep/sheep': sheep, 'sheep/sheep_fur': image(64, 32, 2) }, 'minecraft:sheep');
    const now = await entity({ 'sheep/sheep': sheep, 'sheep/sheep_wool': image(64, 32, 3) }, 'minecraft:sheep');
    const none = await entity({ 'sheep/sheep': sheep }, 'minecraft:sheep');
    expect(old.warnings).toEqual([]);
    expect(old.meshes.length).toBe(now.meshes.length);
    expect(old.meshes.length).toBeGreaterThan(none.meshes.length);
    expect(none.warnings).toEqual(['entity layer texture missing: minecraft:entity/sheep/sheep_wool']);
    const both = await loadWithOlderNames(`${E}sheep/sheep_wool`, pack({ 'sheep/sheep_fur': image(64, 32, 2), 'sheep/sheep_wool': image(64, 32, 3) }));
    expect(at(both!, 0, 0)[2]).toBe(3);
  });

  it.each([
    ['spider/spider_eyes', 'spider_eyes'],
    ['cat/cat_all_black', 'cat/all_black'],
    ['llama/llama_creamy', 'llama/creamy'],
    ['panda/panda_lazy', 'panda/lazy_panda'],
    ['frog/frog_warm', 'frog/warm_frog'],
    ['fox/fox_snow_sleep', 'fox/snow_fox_sleep'],
    ['turtle/turtle', 'turtle/big_sea_turtle'],
    ['pig/pig_cold', 'pig/cold_pig'],
    ['cow/cow_warm', 'cow/warm_cow'],
    ['chicken/chicken_temperate', 'chicken/temperate_chicken'],
    ['cow/mooshroom_red', 'cow/red_mooshroom'],
    ['copper_golem/copper_golem_exposed', 'copper_golem/exposed_copper_golem'],
    ['copper_golem/copper_golem_eyes_oxidized', 'copper_golem/oxidized_copper_golem_eyes'],
    ['banner/banner_base', 'banner_base'],
    ['equipment/llama_body/trader_llama', 'llama/decor/trader_llama'],
    ['equipment/horse_body/iron', 'horse/armor/horse_armor_iron'],
    ['equipment/wolf_body/armadillo_scute_overlay', 'wolf/wolf_armor_overlay'],
    ['equipment/strider_saddle/saddle', 'strider/strider_saddle'],
  ])('%s 的旧名字是 %s', (now, old) => {
    expect(olderEntityTextures(E + now).map((o) => o.id)).toContain(E + old);
  });

  it('没改过名的、别的命名空间的不试旧名字，对象原型上的名字不当成贴图', () => {
    for (const id of [`${E}cat/cat_collar`, `${E}wolf/wolf`, 'minecraft:block/stone', 'other:entity/sheep/sheep_wool', `${E}constructor`, `${E}__proto__`]) expect(olderEntityTextures(id)).toEqual([]);
  });

  it('猪、牛：64 × 32 的旧贴图补成 64 × 64，原来的像素位置不变、下半张透明；高清包按倍数', async () => {
    for (const unit of [1, 4]) {
      const src = image(64 * unit, 32 * unit);
      const t = (await loadWithOlderNames(`${E}pig/pig_temperate`, pack({ 'pig/pig': src })))!;
      expect([t.width, t.height]).toEqual([64 * unit, 64 * unit]);
      expect(t.data.subarray(0, src.data.length)).toEqual(src.data);
      expect(t.data.subarray(src.data.length).every((v) => v === 0)).toBe(true);
    }
    const mooshroom = image(64, 64);
    expect(await loadWithOlderNames(`${E}cow/mooshroom_red`, pack({ 'cow/red_mooshroom': mooshroom }))).toBe(mooshroom);
  });

  it('岩浆怪：旧布局的八片和核搬到新布局，新布局的不动', async () => {
    const t = (await loadWithOlderNames(`${E}slime/magmacube`, pack({ 'slime/magmacube': image(64, 32) })))!;
    expect([t.width, t.height]).toEqual([64, 64]);
    // 每片的侧面从 (u, v + 8) 开始，顶面从 (u + 8, v) 开始
    const slices = [[0, 0, 0, 0], [0, 1, 0, 9], [24, 10, 0, 18], [24, 19, 0, 27], [0, 4, 32, 0], [0, 7, 32, 27]] as const;
    for (const [ou, ov, nu, nv] of slices) {
      expect(at(t, nu, nv + 8)).toEqual([ou, ov + 8, 1, 255]);
      expect(at(t, nu + 8, nv)).toEqual([ou + 8, ov, 1, 255]);
    }
    expect(at(t, 24, 44)).toEqual([0, 20, 1, 255]);
    const now = image(64, 64);
    expect(await loadWithOlderNames(`${E}slime/magmacube`, pack({ 'slime/magmacube': now }))).toBe(now);
  });

  it('马的鞍：旧版画在本体贴图上，只取鞍和笼头那几块，身子的像素不带过来', async () => {
    const t = (await loadWithOlderNames(`${E}equipment/horse_saddle/saddle`, pack({ 'horse/horse_white': image(64, 64) })))!;
    expect(at(t, 26, 9)).toEqual([26, 9, 1, 255]);
    expect(at(t, 0, 32)).toEqual([0, 0, 0, 0]);
    expect(at(t, 30, 50)).toEqual([0, 0, 0, 0]);
  });

  it('床：26.2 起没有 entity/bed，用方块贴图拼；缺一张就算没有', async () => {
    const names = ['red_bed_head_up', 'red_bed_head_east', 'red_bed_head_west', 'red_bed_foot_up', 'red_bed_foot_east', 'red_bed_foot_west', 'red_bed_foot_south', 'bed_down', 'bed_head_north'];
    const files = Object.fromEntries(names.map((n, i) => [`minecraft:block/${n}`, image(16, 16, i + 1)]));
    const t = (await loadWithOlderNames(`${E}bed/red`, pack(files)))!;
    expect([t.width, t.height]).toEqual([64, 64]);
    expect(at(t, 6, 6)).toEqual([0, 0, 1, 255]);
    expect(at(t, 6, 28)).toEqual([0, 0, 4, 255]);
    // 床头西面那一排横着的 16 × 6 转成竖着的 6 × 16
    expect(at(t, 0, 6)).toEqual([0, 12, 3, 255]);
    expect(at(t, 5, 21)).toEqual([15, 7, 3, 255]);
    delete files['minecraft:block/bed_down'];
    expect(await loadWithOlderNames(`${E}bed/red`, pack(files))).toBeNull();
  });

  it('幼年：没有 _baby 贴图的旧素材用成年的模型整体缩小一半，羊毛照样有', async () => {
    const files = { 'sheep/sheep': image(64, 32), 'sheep/sheep_fur': image(64, 32, 2) };
    const baby = await entity(files, 'minecraft:sheep', { baby: true });
    const adult = await entity(files, 'minecraft:sheep');
    expect(baby.warnings).toEqual([]);
    expect(baby.handle.object.scale.x).toBe(0.5);
    expect(baby.meshes.length).toBe(adult.meshes.length);
    const now = await entity({ ...files, 'sheep/sheep_baby': image(64, 32), 'sheep/sheep_wool_baby': image(64, 32) }, 'minecraft:sheep', { baby: true });
    expect(now.handle.object.scale.x).toBe(1);
  });

  it('兔子：只有旧贴图时用旧模型（0.6 倍，后脚是单独的部件），跳的时候后腿摆；有新贴图时不变', async () => {
    const old = await entity({ 'rabbit/brown': image(64, 32) }, 'minecraft:rabbit');
    expect(old.warnings).toEqual([]);
    expect(old.handle.parts).toContain('left_hind_foot');
    old.handle.object.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(old.handle.object);
    expect(box.min.y).toBeCloseTo(0, 1);
    expect(box.max.y).toBeGreaterThan(0.5);
    expect(box.max.y).toBeLessThan(0.75);
    const foot = old.handle.object.getObjectByName('left_hind_foot')!;
    expect(foot.rotation.x).toBe(0);
    old.handle.setPose({ controls: { hop: 7.5 } });
    expect(foot.rotation.x).toBeCloseTo((50 * Math.PI) / 180);
    const now = await entity({ 'rabbit/rabbit_brown': image(64, 64), 'rabbit/brown': image(64, 32) }, 'minecraft:rabbit');
    expect(now.handle.parts).not.toContain('left_hind_foot');
  });

  it('蝙蝠：1.20.1 的贴图名和现在一样、布局不同，按贴图里哪一块不透明认出来，换旧模型', async () => {
    // 旧布局的身子侧面占 (0, 22)–(24, 34)，现在的布局里那里是空的
    const paint = (size: number, rects: readonly (readonly [number, number, number, number])[]) => {
      const t: TexturePixels = { width: size, height: size, data: new Uint8Array(size * size * 4) };
      for (const [x, y, w, h] of rects) for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) t.data.set([200, 200, 200, 255], (j * size + i) * 4);
      return t;
    };
    const old = await entity({ bat: paint(64, [[0, 0, 24, 12], [0, 22, 24, 12]]) }, 'minecraft:bat');
    expect(old.warnings).toEqual([]);
    old.handle.object.updateMatrixWorld(true);
    // 旧模型的身子是 6 × 12 × 6 再缩到 0.35，比现在的 3 × 5 × 2 大
    const body = old.meshes.find((m) => m.parent?.name === 'body')!;
    body.geometry.computeBoundingBox();
    expect(body.geometry.boundingBox!.max.y).toBe(22);
    // 现在的贴图和它的两倍高清包都不当成旧的
    for (const k of [1, 2]) {
      const now = await entity({ bat: paint(32 * k, [[0, 2 * k, 10 * k, 5 * k], [0, 7 * k, 12 * k, 5 * k]]) }, 'minecraft:bat');
      expect(now.handle.parts).toContain('feet');
    }
  });

  it('新旧名字都没有：报缺的是现在的名字；optional 返回 null', async () => {
    const r = await entity({}, 'minecraft:rabbit');
    expect(r.warnings).toEqual(['texture minecraft:entity/rabbit/rabbit_brown is missing; a placeholder is used']);
    const resources = new EngineResources(async () => null, () => undefined);
    expect(await createEntityHandle(resources, 'minecraft:rabbit', { optional: true }, () => undefined)).toBeNull();
  });
});
