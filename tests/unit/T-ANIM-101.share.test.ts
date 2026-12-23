// T-ANIM-101：改一层时别的图层保持同一个对象（docs/animation-editor.md 第 8 节），分层记着的文本和换算与整份重算的结果相同。
import { describe, expect, it } from 'vitest';
import { toOuterTime } from '../../apps/desktop/src/shared/animation/composition-time';
import { resolveDoc, resolveShared } from '../../apps/desktop/src/shared/animation/resolve';
import { AnimationDocSchema, serializeAnimation, type AnimationDoc } from '../../apps/desktop/src/shared/animation/schema';
import { cloneJson, sameJson, serializeShared, shareWith } from '../../apps/desktop/src/shared/animation/share';

const doc = (over: Record<string, unknown> = {}): AnimationDoc =>
  AnimationDocSchema.parse({
    kind: 'allay-animation', formatVersion: 2, name: '共享 "引号" \\n', category: 'overlay', duration: 4,
    params: [{ key: 'tint', label: '颜色', type: 'color', default: '#FF0000' }],
    layers: [
      { id: 'g', name: '组', type: 'group', composite: true, offset: 0.5, props: {} },
      { id: 'a', name: 'A', type: 'rect', width: 10, height: 10, color: { $param: 'tint' }, parent: 'g', props: { x: { keys: [{ t: 0, v: 1 }, { t: 1, v: 2, ease: 'cubicOut' }] } } },
      { id: 'b', name: 'B', type: 'text', text: '两行\n{ "t": 1 }', size: 4, props: { y: 3 } },
    ],
    ...over,
  });

describe('T-ANIM-101 没变的部分沿用原来的对象', () => {
  it('改一层：别的图层、参数表是同一个对象；没有改动时整组图层都是', () => {
    const before = doc();
    const edited = cloneJson(before);
    edited.layers[2]!.props.y = 9;
    const after = shareWith(before, edited);
    expect(after).toEqual(edited);
    expect(after.layers[0]).toBe(before.layers[0]);
    expect(after.layers[1]).toBe(before.layers[1]);
    expect(after.layers[2]).not.toBe(before.layers[2]);
    expect(after.params).toBe(before.params);
    expect(shareWith(before, cloneJson(before)).layers).toBe(before.layers);
    expect(shareWith(before, { ...edited, layers: edited.layers.slice(1) }).layers).toHaveLength(2);
    expect(sameJson({ a: 1, b: 2 }, { b: 2, a: 1 })).toBe(false);
  });

  it('文本与整份排版逐字相同，包括空图层', () => {
    for (const d of [doc(), doc({ layers: [] })]) for (let i = 0; i < 2; i++) expect(serializeShared(d)).toBe(serializeAnimation(d));
  });

  it('换算结果与重算相同；没变的图层返回同一个对象；参数或组的偏移变了就重算', () => {
    const before = doc();
    const edited = cloneJson(before);
    edited.layers[2]!.props.y = 9;
    const after = shareWith(before, edited);
    expect(resolveShared(before)).toEqual(resolveDoc(before));
    expect(resolveShared(after)).toEqual(resolveDoc(after));
    expect(resolveShared(after).layers[1]).toBe(resolveShared(before).layers[1]);
    expect(toOuterTime(after).layers[1]).toBe(toOuterTime(before).layers[1]);
    expect(toOuterTime(before).layers[1]!.props.x).toEqual({ keys: [{ t: 0.5, v: 1 }, { t: 1.5, v: 2, ease: 'cubicOut' }] });

    const recolor = cloneJson(before);
    recolor.params[0]!.default = '#00FF00';
    expect(resolveShared(shareWith(before, recolor)).layers[1]).toMatchObject({ color: '#00FF00' });
    const later = cloneJson(before);
    (later.layers[0] as { offset?: number }).offset = 1;
    expect(toOuterTime(shareWith(before, later)).layers[1]!.props.x).toMatchObject({ keys: [{ t: 1 }, { t: 2 }] });

    const bound = doc({ duration: { $param: 'len' }, params: [{ key: 'len', label: '时长', type: 'duration', default: 2, min: 1, max: 5 }, { key: 'tint', label: '颜色', type: 'color', default: '#FF0000' }] });
    expect(resolveShared(bound)).toEqual(resolveDoc(bound));
  });
});
