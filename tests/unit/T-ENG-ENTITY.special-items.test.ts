// 实体渲染的物品（F5）：箱子、潜影盒、床、旗帜、盾牌的物品定义解析（special、一路上的 transformation、gui_light），
// 各自的模型（床的不画的面、旗帜的图案层），不祥旗帜。期望值按游戏 26.1.2 本机核对的数值另写，不从数据里抄。
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { resolveItemModel, ResolvedItemModelSchema, type ItemModelPart, type ReadJson } from '../../packages/assets/src/index';
import { modelBoxFaces } from '../../packages/engine/src/box-model';
import { createEntityHandle, createEntityModel, specialEntity } from '../../packages/engine/src/entity';
import { BLOCK_ENTITY_MODELS, DYE_TEXTURE_COLOR, OMINOUS_BANNER_LAYERS } from '../../packages/engine/src/entity-models';
import { GUI_FLAT_ITEM_LIGHTS } from '../../packages/engine/src/player-model';
import { crispTextures, itemIconSpecOf } from '../../packages/engine/src/structure-view';
import type { SetupContext } from '../../packages/template-sdk/src/index';

const THREE = (await import(pathToFileURL(createRequire(new URL('../../packages/engine/package.json', import.meta.url)).resolve('three')).href)) as SetupContext['THREE'];

const T = (translation: number[], left: number[] = [0, 0, 0, 1], scale: number[] = [1, 1, 1]) => ({ left_rotation: left, right_rotation: [0, 0, 0, 1], scale, translation });
const FILES: Record<string, unknown> = {
  'assets/minecraft/items/chest.json': {
    model: {
      type: 'minecraft:select',
      property: 'minecraft:local_time',
      pattern: 'MM-dd',
      cases: [{ when: ['12-24', '12-25', '12-26'], model: { type: 'minecraft:special', base: 'minecraft:item/chest', model: { type: 'minecraft:chest', texture: 'minecraft:christmas' } } }],
      fallback: { type: 'minecraft:special', base: 'minecraft:item/chest', model: { type: 'minecraft:chest', texture: 'minecraft:normal' } },
    },
  },
  'assets/minecraft/items/red_shulker_box.json': {
    model: {
      type: 'minecraft:special',
      base: 'minecraft:item/red_shulker_box',
      model: { type: 'minecraft:shulker_box', texture: 'minecraft:shulker_red' },
      transformation: T([0.5, 1.4995, 0.5], [1, 0, 0, 0], [0.9995, 0.9995, 0.9995]),
    },
  },
  'assets/minecraft/items/red_bed.json': {
    model: {
      type: 'minecraft:composite',
      models: [
        { type: 'minecraft:special', base: 'minecraft:item/red_bed', model: { type: 'minecraft:bed', part: 'head', texture: 'minecraft:red' }, transformation: T([1, 0.5625, 1], [0, -0.70710677, 0.70710677, 0]) },
        { type: 'minecraft:special', base: 'minecraft:item/red_bed', model: { type: 'minecraft:bed', part: 'foot', texture: 'minecraft:red' }, transformation: T([1, 0.5625, 0], [0, -0.70710677, 0.70710677, 0]) },
      ],
    },
  },
  'assets/minecraft/items/lime_banner.json': {
    model: {
      type: 'minecraft:special',
      base: 'minecraft:item/template_banner',
      model: { type: 'minecraft:banner', color: 'lime' },
      transformation: T([0.5, 0, 0.5], [0, 0, 0, 1], [0.6666667, -0.6666667, -0.6666667]),
    },
  },
  'assets/minecraft/items/shield.json': {
    model: {
      type: 'minecraft:condition',
      property: 'minecraft:using_item',
      on_false: { type: 'minecraft:special', base: 'minecraft:item/shield', model: { type: 'minecraft:shield' } },
      on_true: { type: 'minecraft:special', base: 'minecraft:item/shield_blocking', model: { type: 'minecraft:shield' } },
      transformation: T([0, 0, 0], [0, 0, 0, 1], [1, -1, -1]),
    },
  },
  // 铜傀儡雕像的物品：special 的 pose 和完整路径的贴图
  'assets/minecraft/items/exposed_copper_golem_statue.json': { model: { type: 'minecraft:special', base: 'minecraft:item/copper_golem_statue', model: { type: 'minecraft:copper_golem_statue', pose: 'star', texture: 'minecraft:textures/entity/copper_golem/copper_golem_exposed.png' } } },
  'assets/minecraft/items/decorated_pot.json': { model: { type: 'minecraft:special', base: 'minecraft:item/decorated_pot', model: { type: 'minecraft:decorated_pot' } } },
  'assets/minecraft/models/item/chest.json': { parent: 'minecraft:item/template_chest' },
  'assets/minecraft/models/item/template_chest.json': { display: { gui: { rotation: [30, 45, 0], translation: [0, 0, 0], scale: [0.625, 0.625, 0.625] } } },
  'assets/minecraft/models/item/shield.json': { gui_light: 'front', display: { gui: { rotation: [15, -25, -5], translation: [2, 3, 0], scale: [0.65, 0.65, 0.65] } } },
};
const read: ReadJson = async (p) => FILES[p] ?? null;
type Special = Extract<ItemModelPart, { type: 'special' }>;
async function gui(id: string): Promise<Special[]> {
  const r = await resolveItemModel(id, read);
  expect(ResolvedItemModelSchema.parse(r)).toEqual(r);
  return r!.gui as Special[];
}
const apply = (m: number[], v: [number, number, number]) => new THREE.Vector3(...v).applyMatrix4(new THREE.Matrix4().fromArray(m)).toArray();
const near = (a: number[], b: number[]) => a.forEach((v, i) => expect(v).toBeCloseTo(b[i]!, 4));

describe('物品定义', () => {
  it('箱子：local_time 的选择器取 fallback（普通箱子），display 取 parent 链上的 template_chest，光是 side', async () => {
    const [p] = await gui('minecraft:chest');
    expect(p).toMatchObject({ type: 'special', renderer: 'chest', texture: 'minecraft:normal', guiLight: 'side', gui: { rotation: [30, 45, 0], scale: [0.625, 0.625, 0.625] } });
    expect(specialEntity(p!)).toMatchObject({ def: { id: 'minecraft:chest' }, texture: 'minecraft:entity/chest/normal' });
  });
  it('潜影盒：贴图 shulker_red → entity/shulker/shulker_red；转半圈后底面落在 y = 0', async () => {
    const [p] = await gui('minecraft:red_shulker_box');
    expect(specialEntity(p!)!.texture).toBe('minecraft:entity/shulker/shulker_red');
    // 游戏的缩放是 0.9995（防止和旁边的方块共面），所以只差到千分之一以内
    apply(p!.transform, [0, 24 / 16, 0]).forEach((v, i) => expect(v).toBeCloseTo([0.5, 0, 0.5][i]!, 3));
  });
  it('床：composite 的两部分，床头、床尾各有 transformation；身子转平后上面在 y = 0.5625', async () => {
    const parts = await gui('minecraft:red_bed');
    expect(parts.map((p) => p.part)).toEqual(['head', 'foot']);
    expect(specialEntity(parts[0]!)).toMatchObject({ def: { id: 'bed_head' }, texture: 'minecraft:entity/bed/red' });
    expect(specialEntity(parts[1]!)!.def.id).toBe('bed_foot');
    // 床头身子的原点 → (1, 0.5625, 1)，往 +z 6 像素（厚度）是往下
    near(apply(parts[0]!.transform, [0, 0, 0]), [1, 0.5625, 1]);
    near(apply(parts[0]!.transform, [0, 0, 6 / 16]), [1, 0.5625 - 6 / 16, 1]);
  });
  it('旗帜：color 照抄；图案层先是底色（base 按底色染），不祥旗帜再叠八层', async () => {
    const [p] = await gui('minecraft:lime_banner');
    expect(p!.color).toBe('lime');
    const plain = specialEntity(p!)!;
    expect(plain.layers.map((l) => [l.texture, l.tint])).toEqual([['minecraft:entity/banner/base', DYE_TEXTURE_COLOR.lime]]);
    const ominous = specialEntity(p!, OMINOUS_BANNER_LAYERS)!;
    expect(ominous.layers).toHaveLength(9);
    expect(ominous.layers[1]).toMatchObject({ texture: 'minecraft:entity/banner/rhombus', tint: DYE_TEXTURE_COLOR.cyan, kind: 'translucent' });
    expect(itemIconSpecOf({ id: 'minecraft:white_banner', components: { ominousBanner: true } }).banner).toBe(OMINOUS_BANNER_LAYERS);
  });
  it('盾牌：transformation 写在 condition 上，一路乘到 special；gui_light front', async () => {
    const [p] = await gui('minecraft:shield');
    expect(p).toMatchObject({ renderer: 'shield', guiLight: 'front' });
    near(apply(p!.transform, [1, 2, 3]), [1, -2, -3]);
    expect(specialEntity(p!)!.texture).toBe('minecraft:entity/shield/shield_base_nopattern');
  });

  it('铜傀儡雕像、饰纹陶罐：pose 记进 kind，贴图从完整路径取回 entity/…；陶罐四面是素面的层', async () => {
    const [g] = await gui('minecraft:exposed_copper_golem_statue');
    expect(g).toMatchObject({ renderer: 'copper_golem_statue', kind: 'star' });
    expect(specialEntity(g!)).toMatchObject({ def: { id: 'copper_golem_statue_star' }, texture: 'minecraft:entity/copper_golem/copper_golem_exposed' });
    const [p] = await gui('minecraft:decorated_pot');
    const pot = specialEntity(p!)!;
    expect(pot.texture).toBe('minecraft:entity/decorated_pot/decorated_pot_base');
    expect(pot.layers.map((l) => l.texture)).toEqual(Array.from({ length: 4 }, () => 'minecraft:entity/decorated_pot/decorated_pot_side'));
  });
});

describe('模型', () => {
  it('不画的面按名字去掉：床头身子不画 up（y 大的那面），床尾不画 down', () => {
    const head = BLOCK_ENTITY_MODELS.bed_head!.parts[0]!.boxes[0]!;
    const foot = BLOCK_ENTITY_MODELS.bed_foot!.parts[0]!.boxes[0]!;
    expect(modelBoxFaces(head).map((f) => f.normal)).toEqual([
      [0, -1, 0],
      [-1, 0, 0],
      [0, 0, -1],
      [1, 0, 0],
      [0, 0, 1],
    ]);
    expect(modelBoxFaces(foot).map((f) => f.normal[1])).not.toContain(-1);
  });
  it('旗帜：phase = 0 时旗面绕 x 转 −0.0025π，phase = 0.5 时 −0.0225π；挂在墙上的没有旗杆', () => {
    const m = createEntityModel(BLOCK_ENTITY_MODELS.banner!, new THREE.DataTexture(new Uint8Array(4), 1, 1));
    expect(m.parts.get('flag')!.rotation.x).toBeCloseTo(-0.0025 * Math.PI, 6);
    m.setPose({ controls: { phase: 0.5 } });
    expect(m.parts.get('flag')!.rotation.x).toBeCloseTo(-0.0225 * Math.PI, 6);
    expect(BLOCK_ENTITY_MODELS.wall_banner!.parts.map((p) => p.name)).toEqual(['bar', 'flag']);
  });
  it('平的物品的光（ITEMS_FLAT）在图标相机里：正面全亮', () => {
    const l = GUI_FLAT_ITEM_LIGHTS.reduce((s, d) => s + Math.max(0, d[2]), 0);
    expect(Math.min(1, 0.4 + 0.6 * l)).toBe(1);
  });
  it('图标里的贴图缩小也取最近的像素、不做 mipmap；共享的原贴图不改，副本按原贴图缓存', () => {
    const tex = new THREE.DataTexture(new Uint8Array(4), 1, 1);
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.generateMipmaps = true;
    const cache = new WeakMap<InstanceType<typeof THREE.Texture>, InstanceType<typeof THREE.Texture>>();
    const make = () => createEntityModel(BLOCK_ENTITY_MODELS.shield!, tex).object;
    const a = make();
    const b = make();
    crispTextures(a, cache);
    crispTextures(b, cache);
    const maps = (o: InstanceType<typeof THREE.Object3D>) => {
      const out: unknown[] = [];
      o.traverse((m) => {
        if (m instanceof THREE.Mesh) out.push((m.material as InstanceType<typeof THREE.ShaderMaterial>).uniforms.map!.value);
      });
      return out;
    };
    const crisp = maps(a)[0] as InstanceType<typeof THREE.Texture>;
    expect(crisp).not.toBe(tex);
    expect(crisp.minFilter).toBe(THREE.NearestFilter);
    expect(crisp.generateMipmaps).toBe(false);
    expect(maps(b)[0]).toBe(crisp);
    expect(tex.minFilter).toBe(THREE.LinearMipmapLinearFilter);
  });
});

describe('模板的 entity()：床、旗帜、盾牌、潮涌核心、饰纹陶罐、钟、铜傀儡雕像', () => {
  const asked: string[] = [];
  const resources = { texture: async (id: string) => (asked.push(id), new THREE.DataTexture(new Uint8Array(4), 1, 1)) };
  const box = (o: InstanceType<typeof THREE.Object3D>) => {
    o.updateMatrixWorld(true);
    return new THREE.Box3().setFromObject(o);
  };
  it('床：两格长、平放，底面中心在原点，床头（枕头）在 +z；变种是 16 种颜色', async () => {
    const h = (await createEntityHandle(resources, 'minecraft:bed', { variant: 'cyan' }, () => undefined))!;
    expect(asked.at(-1)).toBe('minecraft:entity/bed/cyan');
    const b = box(h.object);
    near(b.min.toArray(), [-0.5, 0, -1]);
    near(b.max.toArray(), [0.5, 9 / 16, 1]);
    expect(h.parts).toContain('head_main');
    expect(h.parts).toContain('foot_right_leg');
    // 床头的身子在 z ∈ [0, 1]
    const head = box(h.object.getObjectByName('head_main')!);
    expect(head.min.z).toBeCloseTo(0, 4);
  });
  it('旗帜：2/3 大、底边着地、高 44 × 2/3 像素；底色和 patterns 叠成图案层，正面朝 +z', async () => {
    asked.length = 0;
    const h = (await createEntityHandle(resources, 'minecraft:banner', { variant: 'red', patterns: [{ pattern: 'creeper', color: 'black' }, { pattern: 'minecraft:border', color: 'yellow' }] }, () => undefined))!;
    expect(asked).toEqual(['minecraft:entity/banner/banner_base', 'minecraft:entity/banner/base', 'minecraft:entity/banner/creeper', 'minecraft:entity/banner/border']);
    const b = box(h.object);
    expect(b.min.y).toBeCloseTo(0, 3);
    expect(b.max.y).toBeCloseTo(((44 * 2) / 3) / 16, 2);
    // 旗面在旗杆前面（+z）
    expect(box(h.object.getObjectByName('flag')!).max.z).toBeGreaterThan(box(h.object.getObjectByName('pole')!).max.z);
    await expect(createEntityHandle(resources, 'minecraft:banner', { patterns: [{ pattern: 'Creeper!', color: 'red' }] }, () => undefined)).rejects.toThrow(/bad pattern/);
    await expect(createEntityHandle(resources, 'minecraft:banner', { patterns: Array.from({ length: 17 }, () => ({ pattern: 'base', color: 'red' })) }, () => undefined)).rejects.toThrow(/at most 16/);
    expect((await createEntityHandle(resources, 'minecraft:wall_banner', { variant: 'blue' }, () => undefined))!.parts).toEqual(['bar', 'flag']);
  });
  it('盾牌：default 没有图案；底色变种用 shield_base 加图案层；底边着地、正面朝 +z', async () => {
    asked.length = 0;
    const plain = (await createEntityHandle(resources, 'minecraft:shield', undefined, () => undefined))!;
    expect(plain.variant).toBe('default');
    expect(asked).toEqual(['minecraft:entity/shield/shield_base_nopattern']);
    const b = box(plain.object);
    near([b.min.y, b.max.y], [0, 22 / 16]);
    // 把手在背面（−z）
    expect(box(plain.object.getObjectByName('handle')!).min.z).toBeLessThan(box(plain.object.getObjectByName('plate')!).min.z);
    asked.length = 0;
    const warns: string[] = [];
    await createEntityHandle(resources, 'minecraft:shield', { variant: 'white', patterns: [{ pattern: 'cross', color: 'red' }] }, (m) => warns.push(m));
    expect(asked).toEqual(['minecraft:entity/shield/shield_base', 'minecraft:entity/shield/base', 'minecraft:entity/shield/cross']);
    await createEntityHandle(resources, 'minecraft:shield', { patterns: [{ pattern: 'cross', color: 'red' }] }, (m) => warns.push(m));
    expect(warns.some((w) => /no pattern layers/.test(w))).toBe(true);
  });
  it('潮涌核心、饰纹陶罐、钟：底面中心在原点；陶罐四面叠素面贴图', async () => {
    asked.length = 0;
    const c = (await createEntityHandle(resources, 'minecraft:conduit', undefined, () => undefined))!;
    near(box(c.object).min.toArray(), [-3 / 16, 0, -3 / 16]);
    near(box(c.object).max.toArray(), [3 / 16, 6 / 16, 3 / 16]);
    asked.length = 0;
    const pot = (await createEntityHandle(resources, 'minecraft:decorated_pot', undefined, () => undefined))!;
    expect(asked).toEqual(['minecraft:entity/decorated_pot/decorated_pot_base', ...Array.from({ length: 4 }, () => 'minecraft:entity/decorated_pot/decorated_pot_side')]);
    near(box(pot.object).min.toArray(), [-7 / 16, 0, -7 / 16]);
    near(box(pot.object).max.toArray(), [7 / 16, 19.9 / 16, 7 / 16]);
    const bell = (await createEntityHandle(resources, 'minecraft:bell', undefined, () => undefined))!;
    near(box(bell.object).min.toArray(), [-4 / 16, 4 / 16, -4 / 16]);
    near(box(bell.object).max.toArray(), [4 / 16, 13 / 16, 4 / 16]);
  });
  it('铜傀儡雕像：变种是姿势（氧化了的写 exposed/sitting），脚着地、鼻子朝 +z', async () => {
    asked.length = 0;
    const h = (await createEntityHandle(resources, 'minecraft:copper_golem_statue', undefined, () => undefined))!;
    expect(h.variant).toBe('standing');
    expect(asked).toEqual(['minecraft:entity/copper_golem/copper_golem']);
    const b = box(h.object);
    expect(b.min.y).toBeCloseTo(0, 4);
    expect(b.max.y).toBeCloseTo(24 / 16, 2);
    // 头的脸前面 5 像素，鼻子再前 1 像素
    expect(b.max.z).toBeCloseTo(6 / 16, 3);
    asked.length = 0;
    const s = (await createEntityHandle(resources, 'minecraft:copper_golem_statue', { variant: 'oxidized/sitting' }, () => undefined))!;
    expect(asked).toEqual(['minecraft:entity/copper_golem/copper_golem_oxidized']);
    expect(box(s.object).max.y).toBeLessThan(b.max.y);
    expect(box(s.object).min.y).toBeGreaterThan(-0.05);
  });
});
