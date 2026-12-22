import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { animationFormat, FORMAT_LAYER_TYPES } from '../../apps/desktop/src/shared/animation/format';
import { LocalRefs } from '../../apps/desktop/src/shared/animation/local-refs';
import { AnimationDocShape, ANIM_PROPS, LAYER_TYPES, LIGHT_KINDS, newAnimationDoc } from '../../apps/desktop/src/shared/animation/schema';

/** schema 不认识的位置一律按引用处理 */
const Unknown = z.unknown();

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
    expect(animationFormat()).toHaveProperty('document.properties.layers.maxItems');
    expect(animationFormat('nope')).toBeNull();
  });

  it('三维内容都在格式说明里：第 3 版、场景开关、结构、灯光的字段、方块状态', () => {
    expect(animationFormat()).toMatchObject({ formatVersion: 3 });
    const fields = (type: string) => z.object({ schema: z.object({ properties: z.record(z.string(), z.unknown()) }) }).parse(animationFormat(type)).schema.properties;
    expect(fields('group')).toHaveProperty('scene3d');
    expect(fields('block')).toHaveProperty('state');
    expect(Object.keys(fields('structure'))).toEqual(expect.arrayContaining(['structure', 'size', 'parent', 'props']));
    expect(Object.keys(fields('light'))).toEqual(expect.arrayContaining(['kind', 'color', 'colorTo', 'castShadow', 'shadowDistance', 'range']));
    for (const kind of LIGHT_KINDS) expect(JSON.stringify(animationFormat('light'))).toContain(`"${kind}"`);
    // 写不进 JSON Schema 的规则在说明里
    expect(JSON.stringify(animationFormat())).toContain('Lights work only inside a 3D scene');
  });

  it('用户的结构换成 structure 占位，图层和参数里同一个结构同一个占位；游戏里的结构、字体不受影响', () => {
    const refs = new LocalRefs();
    const mine = `user:${'1'.repeat(32)}`;
    const font = `user:${'2'.repeat(32)}`;
    const doc = AnimationDocShape.parse({
      ...newAnimationDoc('S', undefined, { blank: true }),
      layers: [
        { id: 'town', name: 'T', type: 'structure', structure: mine, props: {} },
        { id: 'house', name: 'H', type: 'structure', structure: 'minecraft:village/plains/houses/plains_small_house_1', props: {} },
        { id: 'bound', name: 'B', type: 'structure', structure: { $param: 'build' }, props: {} },
        { id: 'txt', name: 'X', type: 'text', text: 'Hi', font: { family: font }, props: {} },
      ],
      params: [{ key: 'build', label: 'Build', type: 'structure', default: mine }],
    });
    const hidden = refs.hide(doc, AnimationDocShape);
    expect(JSON.stringify(hidden)).not.toContain('user:');
    expect(hidden.layers).toMatchObject([{ structure: 'local:structure-1' }, doc.layers[1]!, doc.layers[2]!, { font: { family: 'local:font-1' } }]);
    expect(hidden.params).toMatchObject([{ default: 'local:structure-1' }]);
    expect(refs.restore(hidden, AnimationDocShape)).toEqual({ value: doc, issues: [] });
  });

  it('普通文字写着占位或本机引用的样子也原样进出，占位写进文字不会变成真实编号', () => {
    const refs = new LocalRefs();
    const image = 'file:3f2504e0-4f89-41d3-9a0c-0305e82c3301';
    const text = 'local:image-1';
    const doc = AnimationDocShape.parse({
      ...newAnimationDoc(text, undefined, { blank: true }),
      layers: [
        { id: 'pic', name: text, type: 'image', image, width: 1, height: 1, props: {} },
        { id: 'txt', name: image, type: 'text', text, props: {} },
        { id: 'bound', name: 'B', type: 'text', text: { $param: 'title' }, props: {} },
      ],
      markers: [{ id: 'm', t: 0, label: text }],
      params: [
        { key: 'title', label: { en: text }, group: text, type: 'text', default: text },
        { key: 'pic', label: text, type: 'texture', default: 'asset:logo.png' },
      ],
    });
    const hidden = refs.hide(doc, AnimationDocShape);
    expect(hidden).toEqual({ ...doc, layers: [{ ...doc.layers[0], image: text }, doc.layers[1], doc.layers[2]], params: [doc.params[0], { ...doc.params[1], default: 'local:image-2' }] });
    expect(refs.restore(hidden, AnimationDocShape)).toEqual({ value: doc, issues: [] });
  });

  it('按 schema 判断，不写死图层类型；用户的编号恰好长得像占位时也能还原', () => {
    const refs = new LocalRefs();
    const Ref = z.string().refine((v) => v.includes(':'));
    const Future = z.object({ items: z.array(z.discriminatedUnion('type', [z.object({ type: z.literal('a'), v: Ref }), z.object({ type: z.literal('b'), v: z.string().optional() })])) });
    const value = { items: [{ type: 'a', v: 'local:image-7' }, { type: 'b', v: 'local:image-7' }] };
    const hidden = refs.hide(value, Future);
    expect(hidden).toEqual({ items: [{ type: 'a', v: 'local:id-1' }, { type: 'b', v: 'local:image-7' }] });
    expect(refs.restore(hidden, Future)).toEqual({ value, issues: [] });
  });

  it('任何位置的本机引用都换成占位，同一个值同一个占位，还原后和原来一样', () => {
    const refs = new LocalRefs();
    const skin = 'b'.repeat(64);
    const doc = { a: [{ skin: { source: 'user', id: skin } }], sounds: [{ sound: 'allay_user:imported.x' }, { sound: 'minecraft:ui.button.click' }], image: 'asset:x.png', again: skin, n: 1, none: null };
    const hidden = refs.hide(doc, Unknown);
    expect(hidden).toEqual({ a: [{ skin: { source: 'user', id: 'local:media-1' } }], sounds: [{ sound: 'local:sound-1' }, { sound: 'minecraft:ui.button.click' }], image: 'local:image-1', again: 'local:media-1', n: 1, none: null });
    expect(refs.restore(hidden, Unknown)).toEqual({ value: doc, issues: [] });
    expect(refs.restore({ x: ['local:media-2'] }, Unknown).issues).toMatchObject([{ path: 'x.0' }]);
    expect(new LocalRefs().restore(hidden, Unknown).issues).toHaveLength(4);
  });
});
