// 头上戴的物品（CustomHeadLayer，主控 2026-12-11 定的 armor.head 的 { item }）：哪些能戴、各渲染器的 Transforms、
// 头颅和物品的放法、物品模型的 display.head、和盔甲同槽、写法检查。期望值按游戏 26.1.2 反编译核对的数值另写。
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { resolveItemModel, type ReadJson } from '../../packages/assets/src/index';
import { createEntityHandle } from '../../packages/engine/src/entity';
import { ALL_ENTITY_MODELS } from '../../packages/engine/src/entity-models';
import { createHeadItemObject } from '../../packages/engine/src/held-item-object';
import { displayMatrix, HEAD_DISPLAY_DEFAULT, headItemMatrix, splitHeadItem } from '../../packages/engine/src/held-items';
import { createPlayerHandle } from '../../packages/engine/src/player-model';
import { EngineResources } from '../../packages/engine/src/resources';
import type { SetupContext } from '../../packages/template-sdk/src/index';

const THREE = (await import(pathToFileURL(createRequire(new URL('../../packages/engine/package.json', import.meta.url)).resolve('three')).href)) as SetupContext['THREE'];
type Matrix4 = InstanceType<typeof THREE.Matrix4>;
const closeMatrix = (a: Matrix4, b: Matrix4) => a.elements.forEach((v, i) => expect(v).toBeCloseTo(b.elements[i]!, 5));
const tex = () => new THREE.DataTexture(new Uint8Array(4 * 64 * 64), 64, 64);
const DEFAULT = { yOffset: 0, skullYOffset: 0, horizontalScale: 1 };

const FILES: Record<string, unknown> = {
  'assets/minecraft/models/item/generated.json': { parent: 'builtin/generated', display: { head: { rotation: [0, 180, 0], translation: [0, 13, 7], scale: [1, 1, 1] } } },
  'assets/minecraft/models/item/apple.json': { parent: 'item/generated', textures: { layer0: 'item/apple' } },
  'assets/minecraft/items/apple.json': { model: { type: 'minecraft:model', model: 'minecraft:item/apple' } },
};
const read: ReadJson = async (path) => FILES[path] ?? null;
function fakeResources(): EngineResources {
  return new EngineResources(async (kind, id) => {
    if (kind === 'texture') return { kind: 'rgba', width: 16, height: 16, data: new Uint8Array(16 * 16 * 4).fill(255) };
    if (kind === 'item-model') {
      const data = await resolveItemModel(id, read);
      return data ? { kind: 'item-model', data } : null;
    }
    return null;
  }, () => undefined);
}

describe('头上戴的物品（CustomHeadLayer）', () => {
  it('能戴的：人形怪几家（巨人除外）、灾厄村民、村民、流浪商人；Transforms 照各渲染器', () => {
    const heads = Object.fromEntries(Object.entries(ALL_ENTITY_MODELS).flatMap(([id, d]) => (d.head ? [[id.replace('minecraft:', ''), d.head]] : [])));
    expect(Object.keys(heads).sort()).toEqual(['armor_stand', 'bogged', 'drowned', 'evoker', 'husk', 'illusioner', 'parched', 'piglin', 'piglin_brute', 'pillager', 'skeleton', 'stray', 'villager', 'vindicator', 'wandering_trader', 'wither_skeleton', 'zombie', 'zombie_villager', 'zombified_piglin']);
    expect(heads.zombie).toEqual(DEFAULT);
    expect(heads.villager).toEqual({ yOffset: -0.1171875, skullYOffset: -0.07421875, horizontalScale: 1 });
    expect(heads.zombie_villager).toEqual(heads.villager);
    expect(heads.piglin!.horizontalScale).toBe(1.0019531);
  });

  it('物品模型解析带 display.head', async () => {
    expect((await resolveItemModel('minecraft:apple', read))!.model[0]!.head).toEqual(HEAD_DISPLAY_DEFAULT);
  });

  it('translateToHead：往上 0.25 格再挪 yOffset、转半圈、缩放 (0.625, −0.625, −0.625)；物品再乘 display.head', async () => {
    const t = { yOffset: -0.1171875, skullYOffset: 0, horizontalScale: 1 };
    const expected = new THREE.Matrix4().makeTranslation(0, (-0.25 - 0.1171875) * 16, 0).multiply(new THREE.Matrix4().makeRotationY(Math.PI)).multiply(new THREE.Matrix4().makeScale(10, -10, -10));
    closeMatrix(headItemMatrix(t), expected);
    const o = (await createHeadItemObject(fakeResources(), 'minecraft:apple', t, () => undefined))!;
    expect(o.name).toBe('head:item');
    closeMatrix(o.children[0]!.matrix, expected.clone().multiply(displayMatrix(HEAD_DISPLAY_DEFAULT)));
  });

  it('头颅：挪 skullYOffset、放大 1.1875 倍；水平缩放乘在外面', async () => {
    const o = (await createHeadItemObject(fakeResources(), 'minecraft:zombie_head', { yOffset: 0, skullYOffset: -0.07421875, horizontalScale: 1.5 }, () => undefined))!;
    expect(o.name).toBe('head:skull');
    expect([o.scale.x, o.scale.y, o.scale.z]).toEqual([1.5, 1, 1.5]);
    const p = new THREE.Vector3(0, 0, 0);
    const model = o.children[0]!;
    model.updateMatrixWorld(true);
    model.traverse((c) => {
      if (c.name === 'head') c.getWorldPosition(p);
    });
    expect(p.y).toBeCloseTo(-0.07421875 * 16, 6);
  });

  it('和盔甲同槽：head 是 { item } 时拆出来，其余槽照盔甲；写错抛 TypeError', () => {
    expect(splitHeadItem({ head: { item: 'minecraft:carved_pumpkin' }, chest: 'iron' })).toEqual({ armor: { chest: 'iron' }, headItem: 'minecraft:carved_pumpkin' });
    expect(splitHeadItem({ head: { item: 'minecraft:zombie_head' } })).toEqual({ armor: undefined, headItem: 'minecraft:zombie_head' });
    expect(splitHeadItem({ head: 'iron' })).toEqual({ armor: { head: 'iron' }, headItem: undefined });
    expect(() => splitHeadItem({ head: { item: 'Zombie Head' } } as never)).toThrow(TypeError);
  });

  it('entity()：挂在头部件上；村民没有盔甲层也能戴；不能戴的记警告', async () => {
    const got: [string, unknown][] = [];
    const source = async (item: unknown, t: unknown) => {
      got.push([String(typeof item === 'string' ? item : ''), t]);
      const g = new THREE.Group();
      g.name = 'head:test';
      return g;
    };
    const warns: string[] = [];
    const v = (await createEntityHandle({ texture: async () => tex() }, 'minecraft:villager', { armor: { head: { item: 'minecraft:carved_pumpkin' } } }, (m) => warns.push(m), undefined, undefined, source))!;
    expect(v.object.getObjectByName('head')!.children.some((c) => c.name === 'head:test')).toBe(true);
    expect(got).toEqual([['minecraft:carved_pumpkin', { yOffset: -0.1171875, skullYOffset: -0.07421875, horizontalScale: 1 }]]);
    expect(warns).toEqual([]);
    const z = (await createEntityHandle({ texture: async () => tex() }, 'minecraft:zombie', { armor: { head: { item: 'minecraft:skeleton_skull' }, chest: 'iron' } }, (m) => warns.push(m), undefined, undefined, source))!;
    expect(z.object.getObjectByName('armor:chest')).toBeDefined();
    expect(z.object.getObjectByName('armor:head')).toBeUndefined();
    await createEntityHandle({ texture: async () => tex() }, 'minecraft:giant', { armor: { head: { item: 'minecraft:carved_pumpkin' } } }, (m) => warns.push(m), undefined, undefined, source);
    expect(warns).toEqual(["minecraft:giant can't wear items on its head"]);
  });

  it('player()：DEFAULT 的 Transforms，挂在头上', async () => {
    let seen: unknown = null;
    const p = (await createPlayerHandle({ texture: async () => tex() }, null, { armor: { head: { item: { id: 'minecraft:player_head' } }, feet: 'gold' } }, () => undefined, undefined, async (_item, t) => {
      seen = t;
      const g = new THREE.Group();
      g.name = 'head:test';
      return g;
    }))!;
    expect(seen).toEqual(DEFAULT);
    expect(p.object.getObjectByName('head:test')!.parent!.name).toBe('head');
  });
});
