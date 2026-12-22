import { describe, expect, it } from 'vitest';
import { animationFormat, FORMAT_LAYER_TYPES } from '../../apps/desktop/src/shared/animation/format';
import { LocalRefs } from '../../apps/desktop/src/shared/animation/local-refs';
import { ANIM_PROPS, LAYER_TYPES } from '../../apps/desktop/src/shared/animation/schema';

describe('T-DEV-4 动画格式说明与本机引用', () => {
  it('格式说明从 schema 生成：每种图层、每个属性都在，单份不超过连接的上限', () => {
    expect([...FORMAT_LAYER_TYPES].sort()).toEqual([...LAYER_TYPES].sort());
    const overview = JSON.stringify(animationFormat());
    for (const type of LAYER_TYPES) {
      expect(overview).toContain(`"${type}"`);
      const schema = JSON.stringify(animationFormat(type));
      for (const prop of ANIM_PROPS) expect(schema).toContain(`"${prop}"`);
      expect(schema.length).toBeLessThan(200_000);
    }
    expect(overview.length).toBeLessThan(200_000);
    expect(animationFormat('nope')).toBeNull();
  });

  it('任何位置的本机引用都换成占位，同一个值同一个占位，还原后和原来一样', () => {
    const refs = new LocalRefs();
    const skin = 'b'.repeat(64);
    const doc = { a: [{ skin: { source: 'user', id: skin } }], sounds: [{ sound: 'allay_user:imported.x' }, { sound: 'minecraft:ui.button.click' }], image: 'asset:x.png', again: skin, n: 1, none: null };
    const hidden = refs.hide(doc);
    expect(hidden).toEqual({ a: [{ skin: { source: 'user', id: 'local:media-1' } }], sounds: [{ sound: 'local:sound-1' }, { sound: 'minecraft:ui.button.click' }], image: 'local:image-1', again: 'local:media-1', n: 1, none: null });
    expect(refs.restore(hidden)).toEqual({ value: doc, issues: [] });
    expect(refs.restore({ x: ['local:media-2'] }).issues).toMatchObject([{ path: 'x.0' }]);
    expect(new LocalRefs().restore(hidden).issues).toHaveLength(4);
  });
});
