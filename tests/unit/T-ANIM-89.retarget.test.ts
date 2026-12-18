import { describe, expect, it } from 'vitest';
import { fitCreaturePatch, retargetCreature, WOOL_COLORS, type CreatureFields } from '../../apps/desktop/src/shared/animation/roles';
import { AnimationDocSchema, newAnimationDoc } from '../../apps/desktop/src/shared/animation/schema';
import { DYE_PALETTE } from '../../packages/ui/src/editor/palettes';

const zombie = {
  id: 'mob', name: 'Mob', type: 'entity', entity: 'minecraft:zombie', props: {},
  items: { mainHand: 'minecraft:iron_sword', offHand: 'minecraft:shield' },
  armor: { head: 'iron', chest: 'diamond' }, controls: { aggressive: true },
} as const;
const valid = (layer: unknown) => AnimationDocSchema.safeParse({ ...newAnimationDoc('x'), layers: [layer] }).success;
/** 模拟 animUpdateLayer：按补丁改字段，再按种类清理 */
function update(layer: Record<string, unknown>, fields: Record<string, unknown>) {
  const next: Record<string, unknown> = structuredClone(layer);
  for (const [k, v] of Object.entries(fields)) {
    if (v === null) delete next[k];
    else next[k] = v;
  }
  fitCreaturePatch(layer as unknown as CreatureFields, next, fields);
  return next;
}

describe('T-ANIM-89 切换生物时清理不兼容的字段（命令层与检查器共用）', () => {
  it('僵尸↔骷髅保留装备和攻击姿势；换到狐狸只留主手；换到猪牛羊清空', () => {
    expect(valid(zombie)).toBe(true);
    const skeleton = update(zombie, { entity: 'minecraft:skeleton' });
    expect(skeleton).toMatchObject({ items: zombie.items, armor: zombie.armor, controls: { aggressive: true } });
    expect(valid(skeleton)).toBe(true);
    const fox = update(zombie, { entity: 'minecraft:fox' });
    expect(fox.items).toEqual({ mainHand: 'minecraft:iron_sword' });
    expect(fox.armor).toBeUndefined();
    expect(fox.controls).toBeUndefined();
    expect(valid(fox)).toBe(true);
    for (const entity of ['minecraft:pig', 'minecraft:cow', 'minecraft:sheep']) {
      const animal = update(fox, { entity });
      expect(animal.items, entity).toBeUndefined();
      expect(valid(animal), entity).toBe(true);
    }
  });

  it('变种只在新种类也有时保留；鞍只给成年猪；羊毛颜色只给羊；姿势只给狐狸', () => {
    const pig = { id: 'p', name: 'p', type: 'entity', entity: 'minecraft:pig', props: {}, variant: 'warm', controls: { saddle: true } };
    const cow = update(pig, { entity: 'minecraft:cow' });
    expect(cow.variant).toBe('warm');
    expect(cow.controls).toBeUndefined();
    expect(valid(cow)).toBe(true);
    expect(update(pig, { baby: true }).controls).toBeUndefined();
    expect(valid(update(pig, { baby: true }))).toBe(true);
    const sheep = { id: 's', name: 's', type: 'entity', entity: 'minecraft:sheep', props: {}, color: '#B02E26' };
    const fromSheep = update(sheep, { entity: 'minecraft:fox' });
    expect(fromSheep.color).toBeUndefined();
    const sleeping = update(fromSheep, { controls: { pose: 2 }, variant: 'snow' });
    expect(valid(sleeping)).toBe(true);
    const back = update(sleeping, { entity: 'minecraft:pig' });
    expect(back.controls).toBeUndefined();
    expect(back.variant).toBeUndefined();
    expect(valid(back)).toBe(true);
  });

  it('补丁里显式给出的不兼容字段不清理，由 schema 拒绝；没换种类时不动；retargetCreature 不改入参', () => {
    const bad = update(zombie, { entity: 'minecraft:pig', armor: { head: 'iron' } });
    expect(bad.armor).toEqual({ head: 'iron' });
    expect(valid(bad)).toBe(false);
    expect(update(zombie, { name: 'Z' })).toMatchObject({ items: zombie.items });
    const input = structuredClone(zombie) as unknown as CreatureFields;
    retargetCreature(input, 'minecraft:pig');
    expect(input).toEqual(zombie);
  });

  it('羊毛颜色限定为原版 16 种染料色，与界面色板同值', () => {
    expect(WOOL_COLORS.map((c) => c.hex)).toEqual(DYE_PALETTE.map((c) => c.hex));
    const sheep = (color: string) => valid({ id: 's', name: 's', type: 'entity', entity: 'minecraft:sheep', props: {}, color });
    expect(sheep('#3C44AA')).toBe(true);
    expect(sheep('#3c44aa')).toBe(true);
    expect(sheep('#3C44AB')).toBe(false);
  });
});
