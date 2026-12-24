import { describe, expect, it } from 'vitest';
import { deleteKeys, pasteKeys } from '../../apps/desktop/src/shared/animation/edit';
import { alignLayers } from '../../apps/desktop/src/shared/animation/layer-edit';
import { duplicateLayers, groupLayers, removeLayer } from '../../apps/desktop/src/shared/animation/layers';
import { canLink } from '../../apps/desktop/src/shared/animation/property-links';
import { resolveDoc } from '../../apps/desktop/src/shared/animation/resolve';
import { AnimationDocSchema, newAnimationDoc } from '../../apps/desktop/src/shared/animation/schema';
import { hitTest, layerFrames } from '../../apps/desktop/src/shared/animation/stage-geometry';
import { pos, runAnimation } from './helpers/anim-runtime';

const layer = (id: string, patch: Record<string, unknown> = {}) => ({ id, name: id, type: 'rect', props: {}, ...patch });
const raw = (...layers: unknown[]) => ({ ...newAnimationDoc('Links'), duration: 1, layers });
const doc = (...layers: unknown[]) => AnimationDocSchema.parse(raw(...layers));
const linked = layer('a', { props: { x: 7 }, links: { x: { source: 'b', prop: 'y', factor: -2, offset: 10 } } });
const linear = () => (v: number) => v;

describe('T-ANIM-59 属性链接', () => {
  it('来源可以在目标之后，跨组按来源局部时间取值，连续链接在舞台和模板乱序采样一致', async () => {
    const d = doc(linked, layer('b', { links: { y: { source: 'c', prop: 'x', factor: 0.5 } } }),
      layer('c', { parent: 'g', hidden: true, props: { x: { keys: [{ t: 0, v: 0 }, { t: 1, v: 100 }] } } }),
      layer('g', { type: 'group', composite: true, parent: 'p', remap: { keys: [{ t: 0, v: 1 }, { t: 0.5, v: 0 }] } }),
      layer('p', { type: 'group', composite: true, offset: 0.25 }));
    const run = await runAnimation(d);
    for (const [t, x] of [[0.75, 10], [0.25, -90], [0.5, -40], [0, -90], [0.75, 10]] as const) {
      run.instance.update(t);
      expect(pos(run.drawn[0]!.matrix()).x).toBeCloseTo(x);
      expect(layerFrames(resolveDoc(d), t, linear, 1080, true)[0]!.offset.x).toBeCloseTo(x);
    }
  });
  it('拒绝缺失来源、跨属性循环、非有限数、越界和任意代码，允许无环的反向引用', () => {
    const valid = (...layers: unknown[]) => AnimationDocSchema.safeParse(raw(...layers)).success;
    expect(valid(linked)).toBe(false);
    expect(valid(linked, layer('b', { links: { y: { source: 'a', prop: 'x' } } }))).toBe(false);
    expect(valid(linked, layer('b', { links: { y: { source: 'a', prop: 'z' } } }))).toBe(true);
    for (const patch of [{ factor: Infinity }, { offset: 1000001 }, { code: 'x' }, { prop: 'other' }]) {
      expect(valid(layer('a', { links: { x: { source: 'b', prop: 'x', ...patch } } }), layer('b'))).toBe(false);
    }
    const d = doc(linked, layer('b'));
    expect(canLink(d.layers, 'b', 'y', d.layers[0]!, 'x')).toBe(false);
  });
  it('链接中粘贴或删除关键帧不会修改原轨道', () => {
    const d = doc({ ...linked, props: { x: { keys: [{ t: 0, v: 7 }] } } }, layer('b'));
    expect(deleteKeys(d, [{ layer: 'a', prop: 'x', t: 0 }])).toEqual(d);
    const paste = pasteKeys(d, { kind: 'allay-keys', version: 1, keys: [{ layer: 'a', prop: 'x', dt: 0, v: 8 }] }, 0, 1);
    expect(paste).toEqual({ doc: d, refs: [] });
  });
  it('对齐链接中的位置给出专门提示，文档不变', () => {
    const d = doc(linked, layer('b'));
    expect(alignLayers(d, ['a'], 'left', 0, { width: 1920, height: 1080 }, linear)).toEqual({ error: 'linked' });
  });
  it('复制时重连内部来源，删除来源恢复原有属性', () => {
    const d = doc(linked, layer('b'));
    const copy = duplicateLayers(d, ['a', 'b'], '+')!;
    const a = copy.doc.layers.find((l) => l.id === copy.ids[0])!;
    expect(a.links?.x).toMatchObject({ source: copy.ids[1] });
    const removed = removeLayer(d, 'b')!;
    expect(removed.layers[0]!.links).toBeUndefined();
    expect(removed.layers[0]!.props.x).toBe(7);
    expect(AnimationDocSchema.safeParse(removed).success).toBe(true);
  });
});

it('T-ANIM-60 预合成一步包住选中根层，保留原父级和子孙，拒绝不同父级', () => {
  const d = doc(layer('a', { parent: 'p' }), layer('b', { parent: 'p' }), layer('p', { type: 'group' }), layer('c', { parent: 'a' }));
  const result = groupLayers(d, ['a', 'b', 'c'], 'pre', true)!;
  expect(result.doc.layers.find((l) => l.id === result.id)).toMatchObject({ parent: 'p', composite: true });
  expect(result.doc.layers.find((l) => l.id === 'c')!.parent).toBe('a');
  expect(groupLayers(d, ['b', 'c'], 'pre', true)).toBeNull();
  expect(d.layers).toHaveLength(4);
});


it('T-ANIM-63 空对象只传递变换，能点选、不能作遮罩或复制器', async () => {
  const pivot = layer('pivot', { type: 'null', props: { x: 100, rotZ: 90 } });
  const d = doc(pivot, layer('child', { parent: 'pivot', width: 100, props: { x: 200 } }));
  const run = await runAnimation(d);
  run.instance.update(0.5);
  expect(run.drawn).toHaveLength(1);
  expect(pos(run.drawn[0]!.matrix()).x).toBeCloseTo(100);
  expect(pos(run.drawn[0]!.matrix()).y).toBeCloseTo(200);
  const view = resolveDoc(d);
  expect(hitTest(layerFrames(view, 0.5, linear), view, 100, 0)).toBe('pivot');
  expect(AnimationDocSchema.safeParse(raw(pivot, layer('a', { matte: { source: 'pivot' } }))).success).toBe(false);
  expect(AnimationDocSchema.safeParse(raw({ ...pivot, repeat: { mode: 'linear' } })).success).toBe(false);
});
