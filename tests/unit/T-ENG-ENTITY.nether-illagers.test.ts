// 生物模型（F5，主控 2026-12-10 的一批）：猪灵一家、疣猪兽和僵尸疣猪兽、灾厄村民（卫道士、唤魔者、恼鬼、劫掠兽）。
// 期望值按游戏 26.1.2 反编译核对的几何另写（仓库里不放代码原文）。
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { ModelBox, ModelPart } from '../../packages/engine/src/box-model';
import { createEntityHandle } from '../../packages/engine/src/entity';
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
const tex = (w = 64, h = 64) => new THREE.DataTexture(new Uint8Array(4 * w * h), w, h);
const handle = async (id: string, variant?: string) => (await createEntityHandle({ texture: async () => tex() }, id, variant ? { variant } : undefined, () => undefined))!;

describe('猪灵（AdultPiglinModel、AbstractPiglinModel）', () => {
  it('玩家粗手臂的网格：左臂单独的贴图 (32, 48)，袖子、裤子外扩 0.25；身子没有外套、头没有帽子', () => {
    const p = def('minecraft:piglin').parts;
    expect(find(p, 'head').boxes.map(flat)).toEqual([
      [0, 0, [-5, -8, -4], [10, 8, 8], 0, false],
      [31, 1, [-2, -4, -5], [4, 4, 1], 0, false],
      [2, 4, [2, -2, -5], [1, 2, 1], 0, false],
      [2, 0, [-3, -2, -5], [1, 2, 1], 0, false],
    ]);
    expect(find(p, 'left_arm').boxes.map(flat)).toEqual([[32, 48, [-1, -2, -2], [4, 12, 4], 0, false]]);
    expect(find(p, 'right_sleeve').boxes.map(flat)).toEqual([[40, 32, [-3, -2, -2], [4, 12, 4], 0.25, false]]);
    expect(find(p, 'left_pants').boxes.map(flat)).toEqual([[0, 48, [-2, 0, -2], [4, 12, 4], 0.25, false]]);
    expect(find(p, 'left_leg').pivot).toEqual([1.9, 12, 0]);
    expect(find(p, 'body').children ?? []).toEqual([]);
    expect(() => find(p, 'hat')).toThrow();
    expect(() => find(p, 'jacket')).toThrow();
    expect(def('minecraft:piglin').variants.default).toBe('minecraft:entity/piglin/piglin');
  });

  it('耳朵：age 0、不走时左耳 −30° − 0.08、右耳 30° + 0.08；age 10 时按 cos(1.2)、cos(1) 扇', async () => {
    const h = await handle('minecraft:piglin');
    h.setPose({ controls: { age: 0 } });
    expect(h.object.getObjectByName('left_ear')!.rotation.z).toBeCloseTo(-Math.PI / 6 - 0.08, 6);
    expect(h.object.getObjectByName('right_ear')!.rotation.z).toBeCloseTo(Math.PI / 6 + 0.08, 6);
    h.setPose({ controls: { age: 10, walkAmount: 0.5 } });
    expect(h.object.getObjectByName('left_ear')!.rotation.z).toBeCloseTo(-Math.PI / 6 - Math.cos(1.2) * 0.28, 6);
    expect(h.object.getObjectByName('right_ear')!.rotation.z).toBeCloseTo(Math.PI / 6 + Math.cos(1) * 0.28, 6);
    // 手臂按人形走路摆（cos(π)·0.5），不平举（猪灵不是僵尸），再加待机摆动 sin(age·0.067)·0.05
    expect(h.object.getObjectByName('right_arm')!.rotation.x).toBeCloseTo(-0.5 + Math.sin(0.67) * 0.05, 6);
  });
});

describe('猪灵的手势（PiglinModel 的 PiglinArmPose）', () => {
  const rot = (h: Awaited<ReturnType<typeof handle>>, n: string) => h.object.getObjectByName(n)!.rotation;
  it('看金子：头低 0.5、不转，左手举到 −0.9、yRot 0.5', async () => {
    const h = await handle('minecraft:piglin');
    h.setPose({ controls: { armPose: 1, headYaw: 30 } });
    expect(rot(h, 'head').x).toBeCloseTo(0.5, 6);
    expect(rot(h, 'head').y).toBeCloseTo(0, 6);
    expect(rot(h, 'left_arm').x).toBeCloseTo(-0.9, 6);
    expect(rot(h, 'left_arm').y).toBeCloseTo(0.5, 6);
  });
  it('跳舞：两臂张开 70° + cos(age/60·40)·10°，身子、头跟着上下', async () => {
    const h = await handle('minecraft:piglin');
    h.setPose({ controls: { armPose: 2, age: 15 } });
    const d = 15 / 60;
    expect(rot(h, 'right_arm').z).toBeCloseTo(((70 + Math.cos(d * 40) * 10) * Math.PI) / 180, 6);
    expect(rot(h, 'left_arm').z).toBeCloseTo((-(70 + Math.cos(d * 40) * 10) * Math.PI) / 180, 6);
    expect(h.object.getObjectByName('body')!.position.y).toBeCloseTo(Math.sin(d * 40) * 0.35, 6);
    expect(rot(h, 'right_ear').z).toBeCloseTo(Math.PI / 6 + (Math.sin(d * 30) * 10 * Math.PI) / 180, 6);
  });
  it('端弩、上弩、举武器', async () => {
    const h = await handle('minecraft:piglin');
    h.setPose({ controls: { armPose: 3 } });
    expect(rot(h, 'right_arm').x).toBeCloseTo(-Math.PI / 2 + 0.1, 6);
    expect(rot(h, 'left_arm').x).toBeCloseTo(-1.5, 6);
    expect(rot(h, 'left_arm').y).toBeCloseTo(0.6, 6);
    h.setPose({ controls: { armPose: 4, charge: 1 } });
    expect(rot(h, 'right_arm').y).toBeCloseTo(-0.8, 6);
    expect(rot(h, 'left_arm').x).toBeCloseTo(-Math.PI / 2, 6);
    expect(rot(h, 'left_arm').y).toBeCloseTo(0.85, 6);
    h.setPose({ controls: { armPose: 5 } });
    expect(rot(h, 'right_arm').x).toBeCloseTo(-1.8, 6);
  });
  it('猪灵蛮兵一样有；僵尸猪灵没有（AbstractPiglinModel）', () => {
    expect(Object.keys(def('minecraft:piglin_brute').controls ?? {})).toContain('armPose');
    expect(Object.keys(def('minecraft:zombified_piglin').controls ?? {})).not.toContain('armPose');
  });
});

describe('僵尸猪灵（ZombifiedPiglinModel）', () => {
  it('几何同猪灵、贴图 zombified_piglin；僵尸平举双手，耳朵照样扇', async () => {
    expect(def('minecraft:zombified_piglin').parts).toEqual(def('minecraft:piglin').parts);
    expect(def('minecraft:zombified_piglin').variants.default).toBe('minecraft:entity/piglin/zombified_piglin');
    const h = await handle('minecraft:zombified_piglin');
    h.setPose({ controls: { age: 0 } });
    expect(h.object.getObjectByName('right_arm')!.rotation.x).toBeCloseTo(-Math.PI / 2.25, 6);
    h.setPose({ controls: { age: 0, aggressive: 1 } });
    expect(h.object.getObjectByName('right_arm')!.rotation.x).toBeCloseTo(-Math.PI / 1.5, 6);
    expect(h.object.getObjectByName('left_ear')!.rotation.z).toBeCloseTo(-Math.PI / 6 - 0.08, 6);
  });
});

describe('猪灵蛮兵', () => {
  it('几何、控制量同猪灵，贴图 piglin_brute', () => {
    expect(def('minecraft:piglin_brute').parts).toEqual(def('minecraft:piglin').parts);
    expect(def('minecraft:piglin_brute').controls).toEqual(def('minecraft:piglin').controls);
    expect(def('minecraft:piglin_brute').variants.default).toBe('minecraft:entity/piglin/piglin_brute');
  });
});

describe('疣猪兽（HoglinModel）', () => {
  it('身子 16×14×26、鬃毛 0 厚、头低着 0.87266463，两只耳朵转 ∓40°、两只獠牙', () => {
    const p = def('minecraft:hoglin').parts;
    expect(def('minecraft:hoglin').texSize).toEqual([128, 64]);
    expect(find(p, 'body').boxes.map(flat)).toEqual([[1, 1, [-8, -7, -13], [16, 14, 26], 0, false]]);
    expect(find(p, 'mane').boxes.map(flat)).toEqual([[90, 33, [0, 0, -9], [0, 10, 19], 0.001, false]]);
    expect(find(p, 'head').rotation).toEqual([0.87266463, 0, 0]);
    expect(find(p, 'right_ear').rotation![2]).toBeCloseTo((-Math.PI * 2) / 9, 6);
    expect(find(p, 'left_horn').pivot).toEqual([7, 2, -12]);
    expect(find(p, 'right_hind_leg').boxes.map(flat)).toEqual([[21, 45, [-2.5, 0, -2.5], [5, 11, 5], 0, false]]);
  });

  it('顶撞抬头到 −π/9；走路时右前腿和左后腿同相、耳朵跟着扇', async () => {
    const h = await handle('minecraft:hoglin');
    h.setPose({ controls: { headbutt: 1, walk: 1, walkAmount: 1 } });
    expect(h.object.getObjectByName('head')!.rotation.x).toBeCloseTo(-Math.PI / 9, 6);
    expect(h.object.getObjectByName('right_front_leg')!.rotation.x).toBeCloseTo(Math.cos(1) * 1.2, 6);
    expect(h.object.getObjectByName('left_hind_leg')!.rotation.x).toBeCloseTo(Math.cos(1) * 1.2, 6);
    expect(h.object.getObjectByName('left_ear')!.rotation.z).toBeCloseTo((Math.PI * 2) / 9 + Math.sin(1), 6);
  });
});

describe('僵尸疣猪兽', () => {
  it('几何、控制量同疣猪兽，贴图 zoglin', () => {
    expect(def('minecraft:zoglin').parts).toEqual(def('minecraft:hoglin').parts);
    expect(def('minecraft:zoglin').controls).toEqual(def('minecraft:hoglin').controls);
    expect(def('minecraft:zoglin').variants.default).toBe('minecraft:entity/hoglin/zoglin');
  });
});

describe('卫道士（IllagerModel）', () => {
  it('几何同掠夺者、贴图 vindicator；默认交叉双手（只显示交叉的那组）', async () => {
    expect(def('minecraft:vindicator').parts).toEqual(def('minecraft:pillager').parts);
    expect(def('minecraft:vindicator').variants.default).toBe('minecraft:entity/illager/vindicator');
    const h = await handle('minecraft:vindicator');
    h.setPose({});
    expect(h.object.getObjectByName('arms')!.visible).toBe(true);
    expect(h.object.getObjectByName('right_arm')!.visible).toBe(false);
  });
});

describe('唤魔者（IllagerModel 的施法手势）', () => {
  it('施法（armPose 3）：两臂举起 zRot ±3π/4、xRot cos(age·0.6662)·0.25，分开的手臂显示', async () => {
    const h = await handle('minecraft:evoker');
    h.setPose({ controls: { armPose: 3, age: 0 } });
    const r = h.object.getObjectByName('right_arm')!;
    expect(r.visible).toBe(true);
    expect(h.object.getObjectByName('arms')!.visible).toBe(false);
    expect(r.rotation.z).toBeCloseTo((Math.PI * 3) / 4, 6);
    expect(r.rotation.x).toBeCloseTo(0.25, 6);
    expect(h.object.getObjectByName('left_arm')!.rotation.z).toBeCloseTo((-Math.PI * 3) / 4, 6);
    h.setPose({ controls: { armPose: 4, age: 10 } });
    expect(r.rotation.z).toBeCloseTo(2.670354, 6);
    expect(r.rotation.x).toBeCloseTo(Math.cos(6.662) * 0.05, 6);
  });
});

describe('恼鬼（VexModel）', () => {
  it('根往上 2.5 像素，身子下面那层缩 0.2、手臂缩 0.1，两片 0 厚的翅膀', () => {
    const p = def('minecraft:vex').parts;
    expect(find(p, 'root').pivot).toEqual([0, -2.5, 0]);
    expect(find(p, 'body').boxes.map(flat)).toEqual([
      [0, 10, [-1.5, 0, -1], [3, 4, 2], 0, false],
      [0, 16, [-1.5, 1, -1], [3, 5, 2], -0.2, false],
    ]);
    expect(find(p, 'right_arm').boxes.map(flat)).toEqual([[23, 0, [-1.25, -0.5, -1], [2, 4, 2], -0.1, false]]);
    expect(find(p, 'left_wing').boxes.map(flat)).toEqual([[16, 14, [0, 0, 0], [0, 5, 8], 0, true]]);
    expect(def('minecraft:vex').variants.charging).toBe('minecraft:entity/illager/vex_charging');
  });

  it('age 0：翅膀 yRot ±(1.0995574 + 16.2°)、身子前倾 π/20；冲刺时身子直、两臂往前', async () => {
    const h = await handle('minecraft:vex');
    h.setPose({ controls: { age: 0 } });
    const wing = 1.0995574 + (16.2 * Math.PI) / 180;
    expect(h.object.getObjectByName('left_wing')!.rotation.y).toBeCloseTo(wing, 6);
    expect(h.object.getObjectByName('right_wing')!.rotation.y).toBeCloseTo(-wing, 6);
    expect(h.object.getObjectByName('body')!.rotation.x).toBeCloseTo(Math.PI / 20, 6);
    expect(h.object.getObjectByName('right_arm')!.rotation.z).toBeCloseTo(Math.PI / 5 + 0.1, 6);
    h.setPose({ controls: { age: 0, charging: 1 } });
    expect(h.object.getObjectByName('body')!.rotation.x).toBeCloseTo(0, 6);
    expect(h.object.getObjectByName('right_arm')!.rotation.x).toBeCloseTo(-1.2217305, 6);
  });
});

describe('劫掠兽（RavagerModel）', () => {
  it('脖子 → 头 → 角、下巴；身子转 π/2；腿 8×37×8 从 y −13 挂下来', () => {
    const p = def('minecraft:ravager').parts;
    expect(find(p, 'neck').pivot).toEqual([0, -7, 5.5]);
    expect(find(p, 'head').boxes.map(flat)).toEqual([
      [0, 0, [-8, -20, -14], [16, 20, 16], 0, false],
      [0, 0, [-2, -6, -18], [4, 8, 4], 0, false],
    ]);
    expect(find(p, 'left_horn').boxes.map(flat)).toEqual([[74, 55, [0, -14, -2], [2, 14, 4], 0, true]]);
    expect(find(p, 'body').rotation).toEqual([Math.PI / 2, 0, 0]);
    expect(find(p, 'right_front_leg').boxes.map(flat)).toEqual([[64, 0, [-4, 0, -4], [8, 37, 8], 0, false]]);
  });

  it('平时嘴张 0.01π；攻击剩 10 刻时脖子顶到 z −6.5 + 12、嘴 sin(1.5)·0.4π；眩晕时脖子低 0.21991149', async () => {
    const h = await handle('minecraft:ravager');
    h.setPose({});
    expect(h.object.getObjectByName('mouth')!.rotation.x).toBeCloseTo(Math.PI * 0.01, 6);
    h.setPose({ controls: { attack: 10 } });
    // 三角波(10, 10) = (|0 − 5| − 2.5) / 2.5 = 1 → ((1 + 1)/2)³·12 = 12
    expect(h.object.getObjectByName('neck')!.position.z).toBeCloseTo(5.5, 6);
    expect(h.object.getObjectByName('mouth')!.rotation.x).toBeCloseTo(Math.sin(1.5) * Math.PI * 0.4, 6);
    h.setPose({ controls: { stunned: 20 } });
    expect(h.object.getObjectByName('neck')!.rotation.x).toBeCloseTo(0.21991149, 6);
    expect(h.object.getObjectByName('neck')!.position.x).toBeCloseTo(Math.sin(5) * 3, 6);
  });
});
