// 头颅（F5）：七种头颅的部件、摆放、控制量，物品里的头颅（物品定义的 special 和 transformation），戴在头上的头颅，
// 物品栏里实体渲染的物品的光。期望值按公开的贴图布局和游戏 26.1.2 本机核对的数值另写，不从数据里抄。
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { pickItemModels, resolveItemModel, ResolvedItemModelSchema, transformationMatrix, type ReadJson } from '../../packages/assets/src/index';
import { GUI_FACE_SHADE } from '../../packages/engine/src/blocks';
import { createEntityModel, specialEntity } from '../../packages/engine/src/entity';
import { SKULL_MODELS } from '../../packages/engine/src/entity-models';
import { GUI_ITEM_LIGHTS } from '../../packages/engine/src/player-model';
import { wornToArmor } from '../../packages/engine/src/player-worn';
import type { SetupContext } from '../../packages/template-sdk/src/index';

const THREE = (await import(pathToFileURL(createRequire(new URL('../../packages/engine/package.json', import.meta.url)).resolve('three')).href)) as SetupContext['THREE'];

const tex = () => new THREE.DataTexture(new Uint8Array(4), 1, 1);
function bounds(id: string, controls: Record<string, number> = {}) {
  const m = createEntityModel(SKULL_MODELS[id]!, tex());
  m.setPose({ controls });
  m.object.updateMatrixWorld(true);
  return { box: new THREE.Box3().setFromObject(m.object), model: m };
}
const near = (a: number[], b: number[]) => a.forEach((v, i) => expect(v).toBeCloseTo(b[i]!, 4));

describe('头颅的模型', () => {
  it('七种头颅：骷髅、凋灵骷髅、苦力怕 64 × 32 没有帽子层；僵尸、玩家 64 × 64，帽子层外扩 0.25', () => {
    expect(Object.keys(SKULL_MODELS).sort()).toEqual(
      ['creeper_head', 'dragon_head', 'piglin_head', 'player_head', 'skeleton_skull', 'wither_skeleton_skull', 'zombie_head'].map((n) => `minecraft:${n}`),
    );
    for (const id of ['skeleton_skull', 'wither_skeleton_skull', 'creeper_head']) {
      const d = SKULL_MODELS[`minecraft:${id}`]!;
      expect(d.texSize).toEqual([64, 32]);
      expect(d.parts).toEqual([{ name: 'head', pivot: [0, 0, 0], boxes: [{ uv: [0, 0], from: [-4, -8, -4], size: [8, 8, 8] }] }]);
    }
    for (const id of ['zombie_head', 'player_head']) {
      const d = SKULL_MODELS[`minecraft:${id}`]!;
      expect(d.texSize).toEqual([64, 64]);
      expect(d.parts[0]!.children).toEqual([{ name: 'hat', pivot: [0, 0, 0], boxes: [{ uv: [32, 0], from: [-4, -8, -4], size: [8, 8, 8], grow: 0.25 }] }]);
    }
    expect(SKULL_MODELS['minecraft:player_head']!.variants.default).toBe('minecraft:entity/player/wide/steve');
    expect(SKULL_MODELS['minecraft:wither_skeleton_skull']!.variants.default).toBe('minecraft:entity/skeleton/wither_skeleton');
  });

  it('摆放：底面在 y = 0、x 和 z 以 0 为中心，边长 0.5 格', () => {
    const { box } = bounds('minecraft:skeleton_skull');
    near(box.min.toArray(), [-0.25, 0, -0.25]);
    near(box.max.toArray(), [0.25, 0.5, 0.25]);
  });

  it('正面朝 +z：猪灵头的鼻子在 +z 那边', () => {
    const { box } = bounds('minecraft:piglin_head');
    // 头 10 × 8 × 8，鼻子往前 1 像素；耳朵往两边张开
    expect(box.max.z).toBeCloseTo(5 / 16, 4);
    expect(box.min.z).toBeCloseTo(-4 / 16, 4);
    expect(box.max.x).toBeGreaterThan(5 / 16);
  });

  it('猪灵头的耳朵：animation = 0 时绕 z 转 ±0.7（游戏里 (cos + 2.5) × 0.2），随 animation 扇动', () => {
    const { model } = bounds('minecraft:piglin_head');
    expect(model.parts.get('left_ear')!.rotation.z).toBeCloseTo(-0.7, 6);
    expect(model.parts.get('right_ear')!.rotation.z).toBeCloseTo(0.7, 6);
    model.setPose({ controls: { animation: 5 } });
    expect(model.parts.get('right_ear')!.rotation.z).toBeCloseTo((Math.cos(Math.PI) + 2.5) * 0.2, 6);
    expect(model.parts.get('left_ear')!.rotation.z).toBeCloseTo(-(Math.cos(Math.PI * 1.2) + 2.5) * 0.2, 6);
  });

  it('末影龙头：整个头缩到 0.75，下巴 animation = 0 时张开 0.2 弧度', () => {
    const d = SKULL_MODELS['minecraft:dragon_head']!;
    expect(d.texSize).toEqual([256, 256]);
    expect(d.parts[0]!.scale).toBe(0.75);
    expect(d.parts[0]!.pivot).toEqual([0, -7.986666, 0]);
    const { model, box } = bounds('minecraft:dragon_head');
    expect(model.parts.get('jaw')!.rotation.x).toBeCloseTo(0.2, 6);
    // 头 16 宽 → 12 像素；上唇往前伸到 z = −24 → 18 像素（正面朝 +z）
    expect(box.max.x - box.min.x).toBeCloseTo(12 / 16, 3);
    expect(box.max.z).toBeCloseTo(18 / 16, 3);
    model.setPose({ controls: { animation: 2.5 } });
    expect(model.parts.get('jaw')!.rotation.x).toBeCloseTo(0.4, 6);
  });
});

describe('物品里的头颅', () => {
  const ZOMBIE_HEAD = {
    model: {
      type: 'minecraft:special',
      base: 'minecraft:item/template_skull',
      model: { type: 'minecraft:head', kind: 'zombie' },
      transformation: { left_rotation: [1, 0, 0, -0], right_rotation: [0, 0, 0, 1], scale: [1, 1, 1], translation: [0.5, 0, 0.5] },
    },
  };
  const FILES: Record<string, unknown> = {
    'assets/minecraft/items/zombie_head.json': ZOMBIE_HEAD,
    'assets/minecraft/items/player_head.json': { model: { ...ZOMBIE_HEAD.model, model: { type: 'minecraft:player_head' } } },
    'assets/minecraft/items/trident_like.json': { model: { type: 'minecraft:special', base: 'minecraft:item/trident', model: { type: 'minecraft:trident' } } },
    'assets/minecraft/models/item/template_skull.json': { display: { gui: { rotation: [30, 45, 0], translation: [0, 3, 0], scale: [1, 1, 1] } } },
  };
  const read: ReadJson = async (p) => FILES[p] ?? null;

  it('transformation：平移 · 左转 · 缩放 · 右转；四元数 (1, 0, 0, 0) 是绕 x 转半圈', () => {
    const m = new THREE.Matrix4().fromArray(transformationMatrix(ZOMBIE_HEAD.model.transformation));
    // 头颅模型的顶面中心 (0, −8, 0) 像素 → 格子里 (0.5, 0.5, 0.5)；正面 −z → +z
    near(new THREE.Vector3(0, -0.5, 0).applyMatrix4(m).toArray(), [0.5, 0.5, 0.5]);
    near(new THREE.Vector3(0, 0, -0.25).applyMatrix4(m).toArray(), [0.5, 0, 0.75]);
    // 16 个数的矩阵按行写；没写是单位阵；轴角（度）
    near(transformationMatrix([1, 0, 0, 2, 0, 1, 0, 3, 0, 0, 1, 4, 0, 0, 0, 1]), new THREE.Matrix4().makeTranslation(2, 3, 4).toArray());
    near(transformationMatrix(undefined), new THREE.Matrix4().toArray());
    near(transformationMatrix({ left_rotation: { angle: 90, axis: [0, 1, 0] } }), new THREE.Matrix4().makeRotationY(Math.PI / 2).toArray());
  });

  it('special 的头颅解析成 special 部分，display 取 base 模型的；认不得的 special（三叉戟）照旧画不出来', async () => {
    const leaves = pickItemModels(ZOMBIE_HEAD.model, 'gui');
    expect(leaves).toHaveLength(1);
    expect(leaves[0]!.special).toMatchObject({ renderer: 'head', kind: 'zombie', texture: null, animation: 0 });
    const zombie = await resolveItemModel('minecraft:zombie_head', read);
    expect(ResolvedItemModelSchema.parse(zombie)).toEqual(zombie);
    expect(zombie!.gui[0]).toMatchObject({ type: 'special', renderer: 'head', kind: 'zombie', gui: { rotation: [30, 45, 0], translation: [0, 3, 0], scale: [1, 1, 1] } });
    const player = await resolveItemModel('minecraft:player_head', read);
    expect(player!.gui[0]).toMatchObject({ type: 'special', renderer: 'player_head', kind: null });
    expect(await resolveItemModel('minecraft:trident_like', read)).toBeNull();
  });

  it('kind → 头颅模型；物品定义的 texture 是 entity/ 下面的路径', () => {
    const part = { type: 'special' as const, renderer: 'head', kind: 'dragon', texture: null, part: null, color: null, animation: 0, transform: transformationMatrix(undefined), gui: null, guiLight: 'side' as const };
    expect(specialEntity(part)).toMatchObject({ def: { id: 'minecraft:dragon_head' }, texture: 'minecraft:entity/enderdragon/dragon' });
    expect(specialEntity({ ...part, renderer: 'player_head', kind: null })!.def.id).toBe('minecraft:player_head');
    expect(specialEntity({ ...part, kind: 'skeleton', texture: 'mypack:heads/odd' })!.texture).toBe('mypack:entity/heads/odd');
    expect(specialEntity({ ...part, kind: 'not_a_head' })).toBeNull();
  });

  it('物品栏里实体渲染的物品的光（ITEMS_3D）：方块按物品栏视角 (30, 225, 0) 转过后，六面明暗就是 GUI_FACE_SHADE', () => {
    const r = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler((30 * Math.PI) / 180, (225 * Math.PI) / 180, 0, 'XYZ'));
    const faces = { up: [0, 1, 0], down: [0, -1, 0], north: [0, 0, -1], south: [0, 0, 1], east: [1, 0, 0], west: [-1, 0, 0] } as const;
    for (const [face, n] of Object.entries(faces)) {
      const v = new THREE.Vector3(...n).transformDirection(r);
      const l = GUI_ITEM_LIGHTS.reduce((s, d) => s + Math.max(0, v.dot(new THREE.Vector3(...d))), 0);
      expect(Math.min(1, 0.4 + 0.6 * l)).toBeCloseTo(GUI_FACE_SHADE[face as keyof typeof faces], 3);
    }
  });
});

describe('戴在头上的头颅', () => {
  it('头盔栏里的头颅按头颅画，雕刻过的南瓜还是方块，别的槽里的头颅不戴', () => {
    expect(wornToArmor({ head: 'minecraft:creeper_head' })).toEqual({ armor: {}, headBlock: null, headSkull: 'minecraft:creeper_head' });
    expect(wornToArmor({ head: 'minecraft:carved_pumpkin' }).headSkull).toBeNull();
    expect(wornToArmor({ chest: 'minecraft:dragon_head' })).toEqual({ armor: {}, headBlock: null, headSkull: null });
  });
});
