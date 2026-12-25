// 人形怪的盔甲（HumanoidArmorLayer，主控 2026-12-11 批的接口）：哪些怪能穿、各套盔甲网格、挂在部件上、别的实体不认。
// 期望值按游戏 26.1.2 反编译核对的 LayerDefinitions 另写（仓库里不放代码原文）。
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { ModelBox } from '../../packages/engine/src/box-model';
import { createEntityHandle } from '../../packages/engine/src/entity';
import { ALL_ENTITY_MODELS } from '../../packages/engine/src/entity-models';
import { armorBoxes, mobArmorBoxes } from '../../packages/engine/src/player-armor';
import type { SetupContext } from '../../packages/template-sdk/src/index';

const THREE = (await import(pathToFileURL(createRequire(new URL('../../packages/engine/package.json', import.meta.url)).resolve('three')).href)) as SetupContext['THREE'];
const flat = (b: ModelBox) => [b.uv[0], b.uv[1], [...b.from], [...b.size], b.grow ?? 0, b.mirror ?? false];
const tex = (w = 64, h = 64) => new THREE.DataTexture(new Uint8Array(4 * w * h), w, h);
const SNAKE: Record<string, string> = { head: 'head', body: 'body', rightArm: 'right_arm', leftArm: 'left_arm', rightLeg: 'right_leg', leftLeg: 'left_leg' };

describe('人形怪的盔甲（HumanoidArmorLayer、LayerDefinitions 的 *_ARMOR）', () => {
  it('能穿的怪：僵尸、骷髅、猪灵、僵尸村民几家，用各自那一套', () => {
    const kinds = Object.fromEntries(Object.entries(ALL_ENTITY_MODELS).flatMap(([id, d]) => (d.armor ? [[id.replace('minecraft:', ''), d.armor]] : [])));
    expect(kinds).toEqual({
      armor_stand: 'humanoid',
      zombie: 'humanoid',
      husk: 'humanoid',
      drowned: 'humanoid',
      giant: 'humanoid',
      skeleton: 'humanoid',
      stray: 'humanoid',
      bogged: 'humanoid',
      wither_skeleton: 'humanoid',
      parched: 'humanoid',
      piglin: 'piglin',
      piglin_brute: 'piglin',
      zombified_piglin: 'piglin',
      zombie_villager: 'zombie_villager',
    });
  });

  it('humanoid 同玩家的盔甲（部件名换成怪的）', () => {
    for (const slot of ['head', 'chest', 'legs', 'feet'] as const) {
      const player = Object.fromEntries(Object.entries(armorBoxes(slot)).map(([k, bs]) => [SNAKE[k]!, bs!.map(flat)]));
      const mob = Object.fromEntries(Object.entries(mobArmorBoxes('humanoid', slot)).map(([k, bs]) => [k, bs.map(flat)]));
      expect(mob).toEqual(player);
    }
  });

  it('piglin 外层外扩 1.02（帽子层 1.52、靴子 0.92），护腿照旧', () => {
    expect(mobArmorBoxes('piglin', 'head').head!.map((b) => b.grow)).toEqual([1.02, 1.52]);
    expect(mobArmorBoxes('piglin', 'chest').left_arm![0]!.grow).toBe(1.02);
    expect(mobArmorBoxes('piglin', 'feet').right_leg![0]!.grow).toBeCloseTo(0.92, 9);
    expect(mobArmorBoxes('piglin', 'legs').right_leg![0]!.grow).toBeCloseTo(0.4, 9);
  });

  it('zombie_villager：头盔从 y −10 起、帽子层照旧；身体、腿多 0.1', () => {
    expect(mobArmorBoxes('zombie_villager', 'head').head!.map(flat)).toEqual([
      [0, 0, [-4, -10, -4], [8, 8, 8], 1, false],
      [32, 0, [-4, -8, -4], [8, 8, 8], 1.5, false],
    ]);
    expect(mobArmorBoxes('zombie_villager', 'chest').body![0]!.grow).toBeCloseTo(1.1, 9);
    expect(mobArmorBoxes('zombie_villager', 'legs').body![0]!.grow).toBeCloseTo(0.6, 9);
    expect(mobArmorBoxes('zombie_villager', 'legs').left_leg![0]!.grow).toBeCloseTo(0.6, 9);
    expect(mobArmorBoxes('zombie_villager', 'feet').left_leg![0]!.grow).toBeCloseTo(1.1, 9);
  });

  it('挂在怪的部件上：贴图按材质取，跟着部件转；皮革两层', async () => {
    const asked: string[] = [];
    const warns: string[] = [];
    const h = (await createEntityHandle({ texture: async (id) => (asked.push(id), tex()) }, 'minecraft:skeleton', { armor: { head: 'iron', chest: { material: 'leather', color: '#ff0000' }, feet: 'gold' } }, (m) => warns.push(m)))!;
    expect(warns).toEqual([]);
    expect(asked).toEqual(expect.arrayContaining(['minecraft:entity/equipment/humanoid/iron', 'minecraft:entity/equipment/humanoid/leather', 'minecraft:entity/equipment/humanoid/leather_overlay', 'minecraft:entity/equipment/humanoid/gold']));
    const head = h.object.getObjectByName('head')!;
    expect(head.children.filter((c) => c.name === 'armor:head')).toHaveLength(1);
    const arm = h.object.getObjectByName('right_arm')!;
    expect(arm.children.filter((c) => c.name === 'armor:chest')).toHaveLength(2);
    expect(h.object.getObjectByName('left_leg')!.children.filter((c) => c.name === 'armor:feet')).toHaveLength(1);
    h.setPose({ controls: { headYaw: 40 } });
    expect(head.rotation.y).toBeCloseTo((40 * Math.PI) / 180, 6);
  });

  it('不是人形怪的不认 armor：记一条警告，照样有模型', async () => {
    const warns: string[] = [];
    const h = await createEntityHandle({ texture: async () => tex() }, 'minecraft:creeper', { armor: { head: 'iron' } }, (m) => warns.push(m));
    expect(h).not.toBeNull();
    expect(warns).toEqual(["minecraft:creeper can't wear armor"]);
    expect(h!.object.getObjectByName('armor:head')).toBeUndefined();
  });
});
