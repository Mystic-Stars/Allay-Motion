// 变种和外层（F5）：冷、暖地区的猪牛鸡，村民的职业和等级，充能苦力怕，溺尸和流浪者的外层。
// 期望值按公开的贴图布局另写（游戏 26.1.2 本机核对），不从数据里抄。
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { ModelBox, ModelPart } from '../../packages/engine/src/box-model';
import { createEntityHandle, layerTexture, poseOpsMatrix } from '../../packages/engine/src/entity';
import { ALL_ENTITY_MODELS } from '../../packages/engine/src/entity-models';
import type { SetupContext } from '../../packages/template-sdk/src/index';

const THREE = (await import(pathToFileURL(createRequire(new URL('../../packages/engine/package.json', import.meta.url)).resolve('three')).href)) as SetupContext['THREE'];
const def = (id: string) => ALL_ENTITY_MODELS[id]!;
const flat = (b: ModelBox) => [b.uv[0], b.uv[1], [...b.from], [...b.size], b.grow ?? 0, b.mirror ?? false];
function find(parts: readonly ModelPart[], name: string): ModelPart {
  let found: ModelPart | undefined;
  const walk = (p: ModelPart) => {
    if (p.name === name) found = p;
    for (const c of p.children ?? []) walk(c);
  };
  for (const p of parts) walk(p);
  if (!found) throw new Error(`no ${name}`);
  return found;
}
const variantPart = (id: string, variant: string, name: string) => find(def(id).variantParts?.[variant] ?? def(id).parts, name);
const tex = (w = 64, h = 64) => new THREE.DataTexture(new Uint8Array(4 * w * h), w, h);

describe('冷、暖地区的猪牛鸡', () => {
  it('三种贴图：温带默认，冷、暖各一张', () => {
    for (const k of ['pig', 'cow', 'chicken']) {
      expect(Object.keys(def(`minecraft:${k}`).variants)).toEqual(['temperate', 'cold', 'warm']);
      expect(def(`minecraft:${k}`).variants.cold).toBe(`minecraft:entity/${k}/${k}_cold`);
    }
  });
  it('寒带的猪：身体多一层外扩 0.5 的毛 (28,32)；暖带的猪和温带一样', () => {
    expect(variantPart('minecraft:pig', 'cold', 'body').boxes.map(flat)).toEqual([
      [28, 8, [-5, -10, -7], [10, 16, 8], 0, false],
      [28, 32, [-5, -10, -7], [10, 16, 8], 0.5, false],
    ]);
    expect(def('minecraft:pig').variantParts!.warm).toBeUndefined();
  });
  it('寒带的牛：身上外扩 0.5 的长毛 (20,32)，鼻子 (9,33)，两只角转 90°', () => {
    expect(variantPart('minecraft:cow', 'cold', 'body').boxes.map(flat)[0]).toEqual([20, 32, [-6, -10, -7], [12, 18, 10], 0.5, false]);
    expect(variantPart('minecraft:cow', 'cold', 'head').boxes.map(flat)).toEqual([
      [0, 0, [-4, -4, -6], [8, 8, 6], 0, false],
      [9, 33, [-3, 1, -7], [6, 3, 1], 0, false],
    ]);
    const horn = variantPart('minecraft:cow', 'cold', 'left_horn');
    expect([[...horn.pivot], horn.boxes.map(flat)]).toEqual([[5.5, -2.5, -5], [[0, 32, [-1.5, -3, -0.5], [2, 6, 2], 0, false]]]);
    expect(horn.rotation![0]).toBeCloseTo(Math.PI / 2, 4);
  });
  it('暖带的牛：两边的角 4×2×2 (27,0) 加 2×2×2 (39,0)，左边镜像', () => {
    expect(variantPart('minecraft:cow', 'warm', 'head').boxes.map(flat).slice(2)).toEqual([
      [27, 0, [-8, -3, -5], [4, 2, 2], 0, false],
      [39, 0, [-8, -5, -5], [2, 2, 2], 0, false],
      [27, 0, [4, -3, -5], [4, 2, 2], 0, true],
      [39, 0, [6, -5, -5], [2, 2, 2], 0, true],
    ]);
  });
  it('寒带的鸡：头上羽冠 6×3×4 (44,0)，身后厚度 0 的尾羽 (38,9)；喙和肉垂还在', () => {
    expect(variantPart('minecraft:chicken', 'cold', 'head').boxes.map(flat)[1]).toEqual([44, 0, [-3, -7, -2.015], [6, 3, 4], 0, false]);
    expect(variantPart('minecraft:chicken', 'cold', 'body').boxes.map(flat)[1]).toEqual([38, 9, [0, 3, -1], [0, 3, 5], 0, false]);
    expect(variantPart('minecraft:chicken', 'cold', 'beak').boxes.map(flat)).toEqual([[14, 0, [-2, -4, -4], [4, 2, 2], 0, false]]);
  });
  it('换变种就换部件：寒带的牛有角这个部件，温带的没有', async () => {
    const cold = (await createEntityHandle({ texture: async () => tex() }, 'minecraft:cow', { variant: 'cold' }, () => undefined))!;
    const temperate = (await createEntityHandle({ texture: async () => tex() }, 'minecraft:cow', undefined, () => undefined))!;
    expect(cold.parts).toContain('left_horn');
    expect(temperate.parts).not.toContain('left_horn');
  });
});

describe('村民的职业和等级', () => {
  const layers = () => def('minecraft:villager').layers!;
  it('变种：生物群系、生物群系/职业（等级 1）、生物群系/职业/等级；傻子没有等级', () => {
    const v = Object.keys(def('minecraft:villager').variants);
    expect(v).toContain('plains');
    expect(v).toContain('taiga/librarian');
    expect(v).toContain('snow/armorer/5');
    expect(v).not.toContain('plains/nitwit/2');
    expect(v).toHaveLength(7 * (1 + 14 + 13 * 5));
  });
  it('职业层和等级徽章：等级 1 石、3 金、5 钻石', () => {
    expect(layerTexture(layers()[2]!, 'plains/farmer')).toBe('minecraft:entity/villager/profession/farmer');
    expect(layerTexture(layers()[3]!, 'plains/farmer')).toBe('minecraft:entity/villager/profession_level/stone');
    expect(layerTexture(layers()[3]!, 'plains/farmer/3')).toBe('minecraft:entity/villager/profession_level/gold');
    expect(layerTexture(layers()[3]!, 'plains/mason/5')).toBe('minecraft:entity/villager/profession_level/diamond');
    expect(layerTexture(layers()[3]!, 'plains/nitwit')).toBeNull();
    expect(layerTexture(layers()[2]!, 'plains')).toBeNull();
  });
  it('帽子：职业是整顶帽子时，生物群系的衣服不画头这一组；屠夫半顶，遇到沙漠、雪原的整顶也不画', () => {
    const withHat = (v: string) => layerTexture(layers()[0]!, v) !== null;
    const noHat = (v: string) => layerTexture(layers()[1]!, v) !== null;
    expect(withHat('plains') && !noHat('plains')).toBe(true);
    expect(withHat('desert/armorer')).toBe(true);
    expect(noHat('plains/farmer') && !withHat('plains/farmer')).toBe(true);
    expect(withHat('plains/butcher')).toBe(true);
    expect(noHat('desert/butcher')).toBe(true);
    expect(noHat('snow/butcher/2')).toBe(true);
    expect(Object.keys(layers()[1]!.boxes)).not.toContain('head');
    expect(Object.keys(layers()[1]!.boxes)).not.toContain('hat');
  });
  it('几层按顺序叠：衣服、职业、徽章依次画在后面', async () => {
    const h = (await createEntityHandle({ texture: async () => tex() }, 'minecraft:villager', { variant: 'plains/farmer/2' }, () => undefined))!;
    const orders = new Set<number>();
    h.object.traverse((o) => {
      if (o instanceof THREE.Mesh) orders.add(o.renderOrder);
    });
    expect([...orders].sort((a, b) => a - b)).toEqual([0, 1, 2, 3]);
  });
});

describe('充能苦力怕、溺尸和流浪者的外层', () => {
  it('充能：电流层外扩 2，只有 charged 变种画，灰色加法叠上', () => {
    const l = def('minecraft:creeper').layers![0]!;
    expect(l.kind).toBe('eyes');
    expect(l.tint).toBe('#808080');
    expect(layerTexture(l, 'charged')).toBe('minecraft:entity/creeper/creeper_armor');
    expect(layerTexture(l, 'default')).toBeNull();
    expect(l.boxes.head!.map(flat)).toEqual([[0, 0, [-4, -8, -4], [8, 8, 8], 2, false]]);
  });
  it('溺尸：左臂 (32,48)、左腿 (16,48) 不镜像；外层整体外扩 0.25，帽子 0.75', () => {
    expect(find(def('minecraft:drowned').parts, 'left_arm').boxes.map(flat)).toEqual([[32, 48, [-1, -2, -2], [4, 12, 4], 0, false]]);
    expect(find(def('minecraft:drowned').parts, 'left_leg').boxes.map(flat)).toEqual([[16, 48, [-2, 0, -2], [4, 12, 4], 0, false]]);
    const outer = def('minecraft:drowned').layers![0]!;
    expect(outer.texture).toBe('minecraft:entity/zombie/drowned_outer_layer');
    expect(outer.boxes.hat!.map(flat)).toEqual([[32, 0, [-4, -8, -4], [8, 8, 8], 0.75, false]]);
    expect(outer.boxes.left_arm!.map(flat)).toEqual([[32, 48, [-1, -2, -2], [4, 12, 4], 0.25, false]]);
  });
  it('流浪者：骷髅的身子；外衣是 4 宽的人形外扩 0.25，腿挪到骷髅的腿上', () => {
    expect(def('minecraft:stray').variants.default).toBe('minecraft:entity/skeleton/stray');
    const outer = def('minecraft:stray').layers![0]!;
    expect(outer.texture).toBe('minecraft:entity/skeleton/stray_overlay');
    expect(outer.boxes.right_arm!.map(flat)).toEqual([[40, 16, [-3, -2, -2], [4, 12, 4], 0.25, false]]);
    // 人形的右腿从 x = −3.9 到 0.1，骷髅右腿的枢轴在 −2
    expect(outer.boxes.right_leg!.map(flat)).toEqual([[0, 16, [-1.9, 0, -2], [4, 12, 4], 0.25, false]]);
    expect(outer.boxes.left_leg!.map(flat)).toEqual([[0, 16, [-2.1, 0, -2], [4, 12, 4], 0.25, true]]);
  });
});

describe('刷怪笼里会出现的生物：沼骸、蠹虫（BoggedModel、SilverfishModel）', () => {
  it('沼骸：骷髅的身子，头上六片 0 厚的蘑菇（红两片在 (3, −8, 3)、棕四片），外衣 bogged_overlay 同流浪者', () => {
    expect(def('minecraft:bogged').variants.default).toBe('minecraft:entity/skeleton/bogged');
    expect(def('minecraft:bogged').layers![0]!.texture).toBe('minecraft:entity/skeleton/bogged_overlay');
    const mush = find(def('minecraft:bogged').parts, 'mushrooms');
    expect(mush.children!.map((c) => c.name)).toEqual(['red_mushroom_1', 'red_mushroom_2', 'brown_mushroom_1', 'brown_mushroom_2', 'brown_mushroom_3', 'brown_mushroom_4']);
    const red = find(def('minecraft:bogged').parts, 'red_mushroom_2');
    expect(red.pivot).toEqual([3, -8, 3]);
    expect(red.rotation![1]).toBeCloseTo((Math.PI * 3) / 4, 6);
    expect(red.boxes.map(flat)).toEqual([[50, 16, [-3, -3, 0], [6, 4, 0], 0, false]]);
    expect(find(def('minecraft:bogged').parts, 'brown_mushroom_3').boxes.map(flat)).toEqual([[50, 28, [-3, -4, 0], [6, 4, 0], 0, false]]);
    // 骷髅的细条四肢照旧，原来的骷髅没多出蘑菇
    expect(find(def('minecraft:bogged').parts, 'right_leg').boxes.map(flat)).toEqual(find(def('minecraft:skeleton').parts, 'right_leg').boxes.map(flat));
    expect(() => find(def('minecraft:skeleton').parts, 'mushrooms')).toThrow();
  });

  it('蠹虫：七节的 z 从 −3.5 起按深度一半接上（−3.5、−1.5、1、4、7、9.5、11.5），底面都着地；三片背甲照游戏的尺寸', () => {
    const parts = def('minecraft:silverfish').parts;
    const segs = [0, 1, 2, 3, 4, 5, 6].map((i) => find(parts, `segment${i}`));
    expect(segs.map((s) => s.pivot[2])).toEqual([-3.5, -1.5, 1, 4, 7, 9.5, 11.5]);
    for (const s of segs) expect(s.pivot[1] + s.boxes[0]!.size[1]).toBe(24);
    expect(segs[2]!.boxes.map(flat)).toEqual([[0, 9, [-3, 0, -1.5], [6, 4, 3], 0, false]]);
    expect(find(parts, 'layer0').boxes.map(flat)).toEqual([[20, 0, [-5, 0, -1.5], [10, 8, 3], 0, false]]);
    expect(find(parts, 'layer2').pivot).toEqual([0, 19, -1.5]);
    expect(find(parts, 'layer2').boxes.map(flat)).toEqual([[20, 18, [-3, 0, -1.5], [6, 5, 2], 0, false]]);
  });

  it('蠹虫扭身子：age 0 时第 0 节 yRot = 0.15π、x = 0；背甲跟着第 2、4、1 节', async () => {
    const h = (await createEntityHandle({ texture: async () => tex(64, 32) }, 'minecraft:silverfish', undefined, () => undefined))!;
    expect(h.controls).toEqual(['age']);
    h.setPose({ controls: { age: 0 } });
    const seg0 = h.object.getObjectByName('segment0')!;
    expect(seg0.rotation.y).toBeCloseTo(Math.PI * 0.05 * 3, 5);
    const seg4 = h.object.getObjectByName('segment4')!;
    const layer1 = h.object.getObjectByName('layer1')!;
    expect(layer1.rotation.y).toBeCloseTo(seg4.rotation.y, 6);
    expect(layer1.position.x).toBeCloseTo(seg4.position.x, 6);
  });
});

describe('旋风人（BreezeModel）', () => {
  it('本体只有头和三根棒；旋风挂在 wind_bottom → wind_mid → wind_top 上（breeze_wind 128 × 128、半透明），眼睛那层和头同形', () => {
    const d = def('minecraft:breeze');
    expect(d.variants.default).toBe('minecraft:entity/breeze/breeze');
    expect(d.texSize).toEqual([32, 32]);
    expect(find(d.parts, 'head').boxes.map(flat)).toEqual([
      [4, 24, [-5, -5, -4.2], [10, 3, 4], 0, false],
      [0, 0, [-4, -8, -4], [8, 8, 8], 0, false],
    ]);
    expect(find(d.parts, 'rods').children!.map((r) => r.pivot)).toEqual([[2.5981, -3, 1.5], [-2.5981, -3, 1.5], [0, -3, -3]]);
    for (const n of ['wind_body', 'wind_bottom', 'wind_mid', 'wind_top', 'eyes']) expect(find(d.parts, n).boxes).toEqual([]);
    expect(find(d.parts, 'wind_top').pivot).toEqual([0, -6, 0]);
    const [wind, eyes] = d.layers!;
    expect([wind!.texture, wind!.texSize, wind!.kind]).toEqual(['minecraft:entity/breeze/breeze_wind', [128, 128], 'translucent']);
    expect(wind!.boxes.wind_top!.map((b) => b.size)).toEqual([[18, 8, 18], [12, 8, 12], [5, 8, 5]]);
    expect([eyes!.texture, eyes!.kind]).toEqual(['minecraft:entity/breeze/breeze_eyes', 'emissive']);
    expect(eyes!.boxes.eyes).toEqual(find(d.parts, 'head').boxes);
  });
});

describe('层的贴图滚动（OffsetTextureTransform）', () => {
  const meshUnder = (h: { object: { getObjectByName(n: string): unknown } }, name: string) => {
    const g = h.object.getObjectByName(name) as InstanceType<typeof THREE.Group>;
    return g.children.find((c) => c instanceof THREE.Mesh) as InstanceType<typeof THREE.Mesh>;
  };

  it('充能苦力怕的电流：u、v 都按 age · 0.01 滚（游戏 v 朝下，three 的 uv 取反），贴图按重复取样；不改共用的贴图', async () => {
    expect(def('minecraft:creeper').layers![0]!.scroll).toEqual({ control: 'age', u: 0.01, v: 0.01 });
    const shared = tex(64, 32);
    const h = (await createEntityHandle({ texture: async () => shared }, 'minecraft:creeper', { variant: 'charged' }, () => undefined))!;
    const head = h.object.getObjectByName('head')!;
    const swirl = (head.children.find((c) => c instanceof THREE.Mesh && c.material instanceof THREE.MeshBasicMaterial) as InstanceType<typeof THREE.Mesh>).material as InstanceType<typeof THREE.MeshBasicMaterial>;
    expect(swirl.map).not.toBe(shared);
    expect([swirl.map!.wrapS, swirl.map!.wrapT]).toEqual([THREE.RepeatWrapping, THREE.RepeatWrapping]);
    h.setPose({ controls: { age: 30 } });
    expect(swirl.map!.offset.x).toBeCloseTo(0.3, 6);
    expect(swirl.map!.offset.y).toBeCloseTo(-0.3, 6);
    // 取模 1：age 130 和 30 一样
    h.setPose({ controls: { age: 130 } });
    expect(swirl.map!.offset.x).toBeCloseTo(0.3, 6);
    expect(shared.offset.x).toBe(0);
  });

  it('旋风人的风：只按 age · 0.02 横着滚，在着色器的 uvOffset 上；本体不滚', async () => {
    const h = (await createEntityHandle({ texture: async (id: string) => (id.endsWith('breeze_wind') ? tex(128, 128) : tex(32, 32)) }, 'minecraft:breeze', undefined, () => undefined))!;
    expect(h.controls).toEqual(['age']);
    h.setPose({ controls: { age: 10 } });
    const wind = meshUnder(h, 'wind_top').material as InstanceType<typeof THREE.ShaderMaterial>;
    const off = wind.uniforms.uvOffset!.value as InstanceType<typeof THREE.Vector2>;
    expect(off.x).toBeCloseTo(0.2, 6);
    expect(off.y).toBeCloseTo(0, 6);
    const body = meshUnder(h, 'head').material as InstanceType<typeof THREE.ShaderMaterial>;
    expect((body.uniforms.uvOffset!.value as InstanceType<typeof THREE.Vector2>).x).toBe(0);
  });
});

describe('旋风人的待机动画（BreezeAnimation.IDLE，关键帧照游戏取样）', () => {
  const handle = async () => (await createEntityHandle({ texture: async (id: string) => (id.endsWith('breeze_wind') ? tex(128, 128) : tex(32, 32)) }, 'minecraft:breeze', undefined, () => undefined))!;

  it('age 10（0.5 秒）：头按 catmull-rom 往上 0.5625 像素（y 4 → 3.4375），三根棒转 270°、往上 0.5；旋风上段在 (−0.25, −0.5) 的中点', async () => {
    const h = await handle();
    h.setPose({ controls: { age: 10 } });
    const head = h.object.getObjectByName('head')!;
    expect(head.position.y).toBeCloseTo(3.4375, 6);
    const rods = h.object.getObjectByName('rods')!;
    expect(rods.rotation.y).toBeCloseTo((270 * Math.PI) / 180, 6);
    expect(rods.position.y).toBeCloseTo(8 + 0.5, 6);
    const top = h.object.getObjectByName('wind_top')!;
    // 0.25 → 0.75 秒之间线性：x 0.5 → −0.5，0.5 秒在正中
    expect(top.position.x).toBeCloseTo(0, 6);
    expect(top.position.z).toBeCloseTo(-0.5, 6);
  });

  it('2 秒一圈：age 0 和 age 40 一样；age 0 时上段 x 偏 0.5、中段 (0.5, −0.5)', async () => {
    const h = await handle();
    h.setPose({ controls: { age: 40 } });
    const a = h.object.getObjectByName('wind_mid')!.position.toArray();
    h.setPose({ controls: { age: 0 } });
    const b = h.object.getObjectByName('wind_mid')!.position.toArray();
    expect(a[0]).toBeCloseTo(b[0]!, 6);
    expect(a[2]).toBeCloseTo(b[2]!, 6);
    expect(b[0]).toBeCloseTo(0.5, 6);
    expect(b[2]).toBeCloseTo(-0.5, 6);
    expect(h.object.getObjectByName('wind_top')!.position.x).toBeCloseTo(0.5, 6);
    expect(h.object.getObjectByName('head')!.position.y).toBeCloseTo(4, 6);
  });
});

describe('僵尸村民（ZombieVillagerModel、VillagerProfessionLayer）', () => {
  it('人形：两臂分开在 (±5, 2, 0)，头带鼻子 (24, 0)，帽子外扩 0.5，袍子外扩 0.05；不缩放', () => {
    const d = def('minecraft:zombie_villager');
    expect(d.space).toEqual({ kind: 'entity' });
    expect(find(d.parts, 'head').boxes.map(flat)).toEqual([
      [0, 0, [-4, -10, -4], [8, 10, 8], 0, false],
      [24, 0, [-1, -3, -6], [2, 4, 2], 0, false],
    ]);
    expect(find(d.parts, 'hat').boxes.map(flat)).toEqual([[32, 0, [-4, -10, -4], [8, 10, 8], 0.5, false]]);
    expect(find(d.parts, 'body').boxes.map(flat)).toEqual([
      [16, 20, [-4, 0, -3], [8, 12, 6], 0, false],
      [0, 38, [-4, 0, -3], [8, 20, 6], 0.05, false],
    ]);
    expect(find(d.parts, 'right_arm').pivot).toEqual([-5, 2, 0]);
    expect(find(d.parts, 'left_arm').boxes.map(flat)).toEqual([[44, 22, [-1, -2, -2], [4, 12, 4], 0, true]]);
    expect(() => find(d.parts, 'arms')).toThrow();
  });

  it('变种和村民一样；三层贴图在 entity/zombie_villager/ 下，帽子遮挡同村民（农民的整顶帽子挡住衣服的帽子）', () => {
    const d = def('minecraft:zombie_villager');
    expect(Object.keys(d.variants)).toEqual(Object.keys(def('minecraft:villager').variants));
    expect(d.variants['plains/farmer/3']).toBe('minecraft:entity/zombie_villager/zombie_villager');
    const [typeWithHat, typeNoHat, profession, level] = d.layers!;
    expect(layerTexture(typeWithHat!, 'desert')).toBe('minecraft:entity/zombie_villager/type/desert');
    expect(layerTexture(typeWithHat!, 'plains/farmer')).toBeNull();
    expect(layerTexture(typeNoHat!, 'plains/farmer')).toBe('minecraft:entity/zombie_villager/type/plains');
    expect(typeNoHat!.boxes.head).toBeUndefined();
    expect(layerTexture(profession!, 'plains/farmer')).toBe('minecraft:entity/zombie_villager/profession/farmer');
    expect(layerTexture(level!, 'snow/librarian/5')).toBe('minecraft:entity/zombie_villager/profession_level/diamond');
    expect(layerTexture(level!, 'plains/nitwit')).toBeNull();
  });

  it('僵尸平举双手（同僵尸）', async () => {
    const h = (await createEntityHandle({ texture: async () => tex() }, 'minecraft:zombie_villager', undefined, () => undefined))!;
    expect(h.object.getObjectByName('right_arm')!.rotation.x).toBeCloseTo(-Math.PI / 2.25, 6);
  });
});

describe('哞菇（MushroomCowRenderer、MushroomCowMushroomLayer）', () => {
  const blocks = (seen: string[]) => async (id: string) => {
    seen.push(id);
    return new THREE.Object3D();
  };

  it('温带牛的身子，红、棕两种贴图；背上两朵、头上一朵蘑菇按变种取方块', async () => {
    const d = def('minecraft:mooshroom');
    expect(d.variants).toEqual({ red: 'minecraft:entity/cow/mooshroom_red', brown: 'minecraft:entity/cow/mooshroom_brown' });
    expect(find(d.parts, 'head').boxes.map(flat)).toEqual(find(def('minecraft:cow').parts, 'head').boxes.map(flat));
    const seen: string[] = [];
    const h = (await createEntityHandle({ texture: async () => tex() }, 'minecraft:mooshroom', { variant: 'brown' }, () => undefined, blocks(seen)))!;
    expect(seen).toEqual(['minecraft:brown_mushroom', 'minecraft:brown_mushroom', 'minecraft:brown_mushroom']);
    const head = h.object.getObjectByName('head')!;
    expect(head.children.filter((c) => c.name === 'block:minecraft:brown_mushroom')).toHaveLength(1);
    let all = 0;
    h.object.traverse((o) => (all += o.name === 'block:minecraft:brown_mushroom' ? 1 : 0));
    expect(all).toBe(3);
  });

  it('放法：背上第一朵的中心在模型像素 (3.2, −5.6, 8)（游戏 translate(0.2, −0.35, 0.5) 格），翻转 S(−1, −1, 1) 后绕 y 转 −48°', () => {
    const m = poseOpsMatrix(def('minecraft:mooshroom').blocks!.at[0]!.ops);
    const c = new THREE.Vector3(0, 0, 0).applyMatrix4(m);
    expect([c.x, c.y, c.z].map((v) => Math.round(v * 1e6) / 1e6)).toEqual([3.2, -5.6, 8]);
    // 方块的 +x（东）方向：S 翻成 −x，再绕 y 转 −48°
    const e = new THREE.Vector3(1 / 16, 0, 0).applyMatrix4(m).sub(c);
    const a = (-48 * Math.PI) / 180;
    expect(e.x).toBeCloseTo(-Math.cos(a), 6);
    expect(e.z).toBeCloseTo(Math.sin(a), 6);
    // S(−1, −1, 1) 翻了两个轴，等于绕 z 转半圈，不改手性
    expect(m.determinant()).toBeCloseTo(16 ** 3, 6);
  });

  it('幼年不画蘑菇；没给方块来源（结构里的刷怪笼等）时也不画', async () => {
    const seen: string[] = [];
    await createEntityHandle({ texture: async () => tex() }, 'minecraft:mooshroom', { baby: true }, () => undefined, blocks(seen));
    expect(seen).toEqual([]);
    const h = (await createEntityHandle({ texture: async () => tex() }, 'minecraft:mooshroom', undefined, () => undefined))!;
    let n = 0;
    h.object.traverse((o) => (n += o.name.startsWith('block:') ? 1 : 0));
    expect(n).toBe(0);
  });
});
