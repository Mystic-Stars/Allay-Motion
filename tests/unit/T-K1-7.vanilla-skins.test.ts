import { describe, expect, it } from 'vitest';
import { SkinValueSchema, VANILLA_SKINS, withSkinModel } from '../../packages/template-sdk/src';

describe('T-K1-7 原版默认皮肤', () => {
  it('两种手臂的贴图都收，别的原版贴图不收', () => {
    for (const id of VANILLA_SKINS) for (const model of ['wide', 'slim'] as const) expect(SkinValueSchema.safeParse({ source: 'preset', texture: `minecraft:entity/player/${model}/${id}`, model }).success).toBe(true);
    for (const texture of ['minecraft:entity/pig/pig', 'minecraft:entity/player/wide/../x', 'other:entity/player/wide/ari']) expect(SkinValueSchema.safeParse({ source: 'preset', texture, model: 'wide' }).success).toBe(false);
  });

  it('换手臂时原版皮肤连贴图一起换，别的只换手臂', () => {
    expect(withSkinModel({ source: 'preset', texture: 'minecraft:entity/player/wide/ari', model: 'wide' }, 'slim')).toEqual({ source: 'preset', texture: 'minecraft:entity/player/slim/ari', model: 'slim' });
    expect(withSkinModel({ source: 'preset', texture: 'cover:skin/dusk', model: 'wide' }, 'slim')).toEqual({ source: 'preset', texture: 'cover:skin/dusk', model: 'slim' });
    expect(withSkinModel({ source: 'default', model: 'wide' }, 'slim')).toEqual({ source: 'default', model: 'slim' });
  });
});
