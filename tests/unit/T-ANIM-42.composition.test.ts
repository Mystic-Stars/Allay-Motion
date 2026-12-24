import { describe, expect, it } from 'vitest';
import { compositionPath, insideClock, outerForInside, toLocalTime, toOuterTime } from '../../apps/desktop/src/shared/animation/composition-time';
import { snapTime, timelineSnapPoints } from '../../apps/desktop/src/shared/animation/edit';
import { alignLayers, splitLayers, trimLayers } from '../../apps/desktop/src/shared/animation/layer-edit';
import { duplicateLayers, removeLayer, setLayerInterval } from '../../apps/desktop/src/shared/animation/layers';
import { resolveDoc } from '../../apps/desktop/src/shared/animation/resolve';
import { MAX_LAYERS, MAX_LIVE_COMPOSITIONS, AnimationDocSchema, newAnimationDoc, parseAnimation, serializeAnimation, type AnimationDoc } from '../../apps/desktop/src/shared/animation/schema';
import { corners, hitTest, layerFrames } from '../../apps/desktop/src/shared/animation/stage-geometry';
import { pos, runAnimation } from './helpers/anim-runtime';

const linear = () => (x: number) => x;
const portrait = { width: 720, height: 1280 };
const rect = (id: string, fields: Record<string, unknown> = {}) => ({ id, name: id, type: 'rect', width: 100, height: 50, props: {}, ...fields });
const doc = (...layers: unknown[]) => AnimationDocSchema.parse({ ...newAnimationDoc('Test'), layers });
function edited(result: ReturnType<typeof splitLayers>): AnimationDoc {
  if ('error' in result) throw new Error(result.error);
  return AnimationDocSchema.parse(result.doc);
}

describe('T-ANIM-42 新建合成与旧工程兼容', () => {
  it('旧调用保持两秒示例，空白转场取中点，短示例随时长伸缩', () => {
    const old = newAnimationDoc('Test');
    expect(old).toMatchObject({ duration: 2, category: 'overlay', cutTime: null });
    expect(old.layers[0]?.props.rotY).toMatchObject({ keys: [{ t: 0 }, { t: 1.2 }] });
    const blank = newAnimationDoc('Blank', 'Block', { blank: true, duration: 3, category: 'transition' });
    expect(blank).toMatchObject({ duration: 3, cutTime: 1.5, layers: [] });
    const short = newAnimationDoc('Test', 'Block', { duration: 0.1 });
    expect(short.layers[0]?.props.opacity).toMatchObject({ keys: [{ t: 0.08 }, { t: 0.1 }] });
    expect(parseAnimation(serializeAnimation(short))).toMatchObject({ ok: true, doc: short });
  });
});

describe('T-ANIM-43 图层可见区间与拆分', () => {
  it('多选裁切只改未锁定层，越过另一端整次拒绝', () => {
    const d = doc(rect('a'), rect('b', { to: 0.8 }), rect('c', { locked: true }));
    const ids = ['a', 'b', 'c'];
    const next = edited(trimLayers(d, ids, 'from', 1 / 30));
    expect(next.layers.map((l) => l.from)).toEqual([1 / 30, 1 / 30, undefined]);
    expect(trimLayers(next, ids, 'to', 1 / 30)).toEqual({ error: 'interval' });
    expect(trimLayers(d, ids, 'from', 0.9)).toEqual({ error: 'interval' });
    expect(d.layers[0]?.from).toBeUndefined();
  });

  it('拖动端点后保留精确帧时刻，序列化后入点帧可见、出点帧隐藏', () => {
    for (const fps of [24, 25, 30, 50, 60]) {
      const d = setLayerInterval(doc(rect('a')), 'a', 2 / fps, 5 / fps, 2)!;
      expect(setLayerInterval(d, 'a', 5 / fps, undefined, 2)).toBeNull();
      expect(setLayerInterval(d, 'a', null, 0, 2)).toBeNull();
      expect(setLayerInterval(d, 'a', 2, null, 2)).toBeNull();
      const parsed = parseAnimation(serializeAnimation(d));
      if (!parsed.ok) throw new Error('invalid interval');
      const resolved = resolveDoc(parsed.doc);
      expect([1, 2, 4, 5].map((i) => layerFrames(resolved, i / fps, linear)[0]!.visible)).toEqual([false, true, true, false]);
    }
  });

  it('父子同时入选只拆一次，交错层次、可见性、轨道和父级在切点前后连续', () => {
    const d = doc(rect('child', { parent: 'group', from: 0.1, props: { x: { keys: [{ t: 0, v: -10 }, { t: 2, v: 30 }] } } }), rect('other'), { type: 'group', name: 'Group', id: 'group', props: { y: 20 }, to: 1.9 });
    const cut = 7 / 30;
    const next = edited(splitLayers(d, ['child', 'group'], cut, ' II'));
    expect(next.layers.map((l) => l.id)).toEqual(['child', 'child-1', 'other', 'group', 'group-1']);
    expect(next.layers[1]).toMatchObject({ parent: 'group-1', props: d.layers[0]!.props, from: 0.1 });
    expect(next.layers[4]).toMatchObject({ from: cut, to: 1.9 });
    const drawn = (input: AnimationDoc, time: number) => layerFrames(resolveDoc(input), time, linear).filter((f) => f.visible).map((f) => f.world);
    for (const t of [cut, 0, 1.9, cut - 0.001, cut + 0.001, 1.6]) expect(drawn(next, t)).toEqual(drawn(d, t));
    expect(d.layers[2]?.to).toBe(1.9);
  });

  it('不生成零长度片段，不打乱逐字随机次序，不超过上限', () => {
    const d = doc(rect('a', { from: 0.2, to: 1 }));
    for (const t of [0.2, 1, 2]) expect(splitLayers(d, ['a'], t, '')).toEqual({ error: 'interval' });
    const chars = doc({ id: 'a', name: 'A', type: 'text', text: 'ABC', props: {}, chars: {} });
    expect(splitLayers(chars, ['a'], 1, '')).toEqual({ error: 'copies' });
    const full = doc(...Array.from({ length: MAX_LAYERS }, (_, i) => rect(`a-${i}`)));
    expect(splitLayers(full, ['a-0'], 1, '')).toEqual({ error: 'limit' });
  });
});

describe('T-ANIM-44 图层对齐与曲线吸附', () => {
  it('按旋转后的边界对齐，父级变换逆算到局部属性，当前时刻自动落关键帧', () => {
    const d = doc(rect('a', { props: { x: -250 } }), rect('b', { parent: 'p', props: { y: { keys: [{ t: 0, v: 0 }, { t: 2, v: 10 }] } } }), { id: 'p', type: 'group', name: 'p', props: { rotZ: 90, scale: 2 } });
    const next = edited(alignLayers(d, ['a', 'b'], 'left', 1, portrait, linear));
    expect(next.layers[1]?.props.y).toMatchObject({ keys: [{ t: 0, v: 0 }, { t: 1, v: 125 }, { t: 2, v: 10 }] });
    expect(next.layers[1]?.props.x).toBeUndefined();
    for (const f of layerFrames(resolveDoc(next), 1, linear).slice(0, 2)) expect(Math.min(...corners(f).map((c) => c.x))).toBeCloseTo(-300);
    expect(edited(alignLayers(d, ['a'], 'top', 1, portrait, linear)).layers[0]?.props.y).toBe(935);
  });

  it('不解除绑定，不改未选中的共享参数', () => {
    const d = AnimationDocSchema.parse({ ...doc(), layers: [rect('a', { props: { x: { $param: 'offset' } } })], params: [{ key: 'offset', label: 'Offset', type: 'number', min: -1000, max: 1000, default: 0 }] });
    expect(alignLayers(d, ['a'], 'left', 1, portrait, linear)).toEqual({ error: 'bound' });
    expect(d.params[0]?.default).toBe(0);
  });

  it('两个视图吸附到可见边界、标记和工作区，排除自身与超出时长的点', () => {
    const d = doc(rect('a', { from: 0.2, to: 1.8, props: { x: { keys: [{ t: 0.7, v: 5 }, { t: 3, v: 9 }] } } }));
    d.markers = [{ id: 'm', t: 0.5 }];
    d.workArea = { from: 0.4, to: 1.4 };
    const pts = timelineSnapPoints(resolveDoc(d), 1, [{ layer: 'a', prop: 'x', t: 0.7 }]);
    expect(pts.sort((a, b) => a - b)).toEqual([0, 0.2, 0.4, 0.5, 1, 1.4, 1.8, 2]);
    expect(snapTime(1.805, pts, 0.01)).toBe(1.8);
    expect(timelineSnapPoints(resolveDoc(d), 1, [], { id: 'a', side: 'from' })).not.toContain(0.2);
  });
});

it('T-ANIM-48 遮罩支持形状和图片，序列化与拆分保留参数，拒绝无效尺寸与不支持的层', () => {
  const mask = { shape: 'ellipse', invert: true, x: 5, feather: 35 };
  const d = doc(rect('a', { mask }), { type: 'image', name: 'Image', id: 'i', image: '', props: {}, mask });
  expect(parseAnimation(serializeAnimation(d))).toMatchObject({ ok: true, doc: d });
  const next = edited(splitLayers(d, ['a', 'i'], 1, ' II'));
  for (const l of next.layers) expect(l).toMatchObject({ mask: { ...mask, width: 80, height: 80, y: 0 } });
  expect(() => doc(rect('a', { mask: { ...mask, width: 0 } }))).toThrow();
  expect(() => doc({ type: 'group', id: 'g', name: 'Group', props: {}, mask })).toThrow();
});

it('T-ANIM-48 舞台点击穿透遮罩，偏移与反转按图层局部坐标计算', () => {
  for (const invert of [false, true]) {
    const d = resolveDoc(doc(rect('base'), rect('masked', { mask: { shape: 'ellipse', width: 40, height: 60, x: 20, invert }, props: { rotZ: 90 } })));
    const f = layerFrames(d, 0, linear);
    expect(hitTest(f, d, 0, 20)).toBe(invert ? 'base' : 'masked');
    expect(hitTest(f, d, 0, -20)).toBe(invert ? 'masked' : 'base');
  }
});


describe('T-ANIM-51 整组合成和轨道遮罩', () => {
  const group = { type: 'group', id: 'g', name: 'G', props: {}, composite: true };
  const target = rect('a', { matte: { source: 'b' } });
  it('拒绝遮罩环、缺失源、跨合成引用与过多全画布缓冲', () => {
    expect(() => doc(target)).toThrow();
    expect(() => doc(target, rect('b', { matte: { source: 'a' } }))).toThrow();
    expect(() => doc(target, rect('b', { parent: 'g' }), group)).toThrow();
    expect(() => doc(...Array.from({ length: MAX_LIVE_COMPOSITIONS + 1 }, (_, i) => ({ ...group, id: `g-${i}` })))).toThrow();
    const d = doc(group, { ...target, parent: 'g' }, rect('b', { parent: 'g' }));
    expect(parseAnimation(serializeAnimation(d))).toMatchObject({ ok: true, doc: d });
  });
  it('点选穿过轨道遮罩，锁定、反转、源的可见区间和部分透明都参与计算', () => {
    const pick = (mode: 'alpha' | 'alphaInverted', opacity: number, t: number, x = 0, primary?: string) => {
      const d = resolveDoc(doc(rect('base'), rect('a', { matte: { source: 'b', mode } }),
        rect('b', { width: 40, height: 100, to: 1, props: { opacity }, matte: { source: 'c' } }),
        rect('c', { locked: true, mask: { shape: 'ellipse', width: 20 } })));
      return hitTest(layerFrames(d, t, linear), d, x, 0, primary);
    };
    expect(pick('alpha', 1, 0)).toBe('a');
    expect(pick('alpha', 1, 0, 15)).toBe('base');
    expect(pick('alpha', 1, 1)).toBe('base');
    expect(pick('alphaInverted', 1, 0)).toBe('base');
    expect(pick('alphaInverted', 0.5, 0)).toBe('a');
    expect(pick('alphaInverted', 1, 1)).toBe('a');
    expect(pick('alpha', 1, 0, 0, 'b')).toBe('b');
    expect(pick('alpha', 1, 0, 0, 'c')).toBe('a');
  });
  it('压平后的子层以组的顺序点选，普通组仍用子层自身的顺序', () => {
    for (const composite of [false, true]) {
      const d = resolveDoc(doc({ ...group, composite }, rect('front'), rect('child', { parent: 'g' })));
      expect(hitTest(layerFrames(d, 0, linear), d, 0, 0)).toBe(composite ? 'front' : 'child');
    }
  });
  it('删除源时解除遮罩，复制与拆分同时改写对应的源引用', () => {
    const d = doc(target, rect('b'));
    expect(removeLayer(d, 'b')?.layers[0]?.matte).toBeUndefined();
    const copy = duplicateLayers(d, ['a', 'b'], ' II')!;
    expect(copy.doc.layers.find((l) => l.id === copy.ids[0])?.matte?.source).toBe(copy.ids[1]);
    expect(splitLayers(d, ['b'], 1, ' II')).toEqual({ error: 'matteSource' });
    const split = edited(splitLayers(d, ['a', 'b'], 1, ' II'));
    expect(split.layers[1]?.matte?.source).toBe(split.layers[3]?.id);
    expect(split.layers[0]?.matte?.source).toBe('b');
  });
});

describe('T-ANIM-53 整组合成的独立时间轴', () => {
  const shifted = (offset: number) => doc(
    { type: 'group', id: 'g', name: 'G', props: {}, composite: true, offset },
    rect('c', { parent: 'g', from: 0.2, props: { x: { keys: [{ t: 0, v: 0 }, { t: 1, v: 100 }] } } }),
  );
  it('子层按“外层时刻 − offset”取关键帧与出入点，倒放和跳帧结果相同', async () => {
    const run = await runAnimation(shifted(0.5));
    const mesh = run.drawn.find((d) => d.kind === 'mesh')!;
    const sample = (t: number) => {
      run.instance.update(t);
      return [Math.round(pos(mesh.matrix()).x * 1000) / 1000, mesh.visible()];
    };
    const forward = [0.6, 0.7, 1, 1.5].map(sample);
    expect(forward).toEqual([[10, false], [20, true], [50, true], [100, true]]);
    expect([1.5, 1, 0.7, 0.6].map(sample)).toEqual([...forward].reverse());
  });
  it('编辑器在外层时刻上工作：拆分、改 offset、关掉整组合成和保存往返', () => {
    const raw = shifted(0.5);
    const view = toOuterTime(raw);
    expect(toOuterTime(raw)).toBe(view);
    expect(view.layers[1]).toMatchObject({ from: 0.7, props: { x: { keys: [{ t: 0.5 }, { t: 1.5 }] } } });
    expect(toLocalTime(view, raw)).toEqual(raw);
    // 在外层 1 s 处拆分子层：存储的切点是局部 0.5 s
    const split = AnimationDocSchema.parse(toLocalTime(edited(splitLayers(view, ['c'], 1, ' II')), raw));
    expect(split.layers.slice(1).map((l) => [l.from, l.to])).toEqual([[0.2, 0.5], [0.5, undefined]]);
    expect(parseAnimation(serializeAnimation(split))).toMatchObject({ ok: true, doc: split });
    // 改 offset：子层的局部时刻不变，整体随组平移
    const moved = structuredClone(view);
    if (moved.layers[0]!.type === 'group') moved.layers[0]!.offset = 0.8;
    expect(toLocalTime(moved, raw).layers[1]).toEqual(raw.layers[1]);
    // 关掉整组合成：子层留在外层原来的时刻
    const flat = structuredClone(view);
    if (flat.layers[0]!.type === 'group') {
      delete flat.layers[0]!.composite;
      delete flat.layers[0]!.offset;
    }
    expect(toLocalTime(flat, raw).layers[1]).toMatchObject({ from: 0.7, props: { x: { keys: [{ t: 0.5 }, { t: 1.5 }] } } });
    expect(() => doc({ type: 'group', id: 'g', name: 'G', props: {}, offset: 1 })).toThrow();
  });
});

describe('T-ANIM-54/55/56 子合成的编辑时钟、裁切和重映射', () => {
  const group = { type: 'group', id: 'g', name: 'G', props: {}, composite: true };
  const child = rect('c', { parent: 'g', props: { x: { keys: [{ t: 0, v: 0 }, { t: 1, v: 100 }] } } });
  const remap = { keys: [{ t: 0, v: 0.75 }, { t: 0.5, v: 0.75 }, { t: 1, v: 0.25 }] };

  it('进入后按局部时刻改键，切换偏移和重映射不改子键', () => {
    const raw = doc({ ...group, offset: 0.25 }, child);
    const path = compositionPath(raw, 'g');
    expect(insideClock(path, 0.75, linear)).toBe(0.5);
    expect(outerForInside(path, 0.5, 2, 24, linear, 0)).toBe(0.75);
    const local = structuredClone(toOuterTime(raw, 'g'));
    local.layers[1]!.props.x = { keys: [{ t: 0.5, v: 50 }] };
    expect(toLocalTime(local, raw, 'g').layers[1]!.props.x).toEqual(local.layers[1]!.props.x);
    const edited = structuredClone(toOuterTime(raw));
    edited.layers[0] = AnimationDocSchema.parse(doc({ ...group, remap })).layers[0]!;
    expect(toLocalTime(edited, raw).layers[1]).toEqual(raw.layers[1]);
  });

  it('组内时长使用半开区间，嵌套时冻结与倒放在舞台和运行时逐帧相同', async () => {
    const raw = doc({ ...group, id: 'outer', offset: 0.25, length: 1 }, { ...group, parent: 'outer', remap }, child);
    const path = compositionPath(raw, 'g');
    expect(outerForInside(path, 0.75, 2, 24, linear, 0.5)).toBe(0.5);
    expect(outerForInside(path, 0.5, 2, 24, linear, 0)).toBe(1);
    const run = await runAnimation(raw);
    const mesh = run.drawn.find((d) => d.kind === 'mesh')!;
    for (const [t, x, visible] of [[1.25, 25, false], [1, 50, true], [0.25, 75, true], [0, 75, false], [0.5, 75, true], [1, 50, true]] as const) {
      run.instance.update(t);
      const stage = layerFrames(resolveDoc(raw), t, linear, 1080, true)[2]!;
      expect([stage.offset.x, stage.visible]).toEqual([x, visible]);
      expect([pos(mesh.matrix()).x, mesh.visible()]).toEqual([x, visible]);
    }
    expect(toLocalTime(toOuterTime(raw), raw)).toEqual(raw);
  });

  it('拒绝非法时长、非合成的时间轨、重叠键与同时启用偏移和重映射', () => {
    for (const fields of [{ length: 0 }, { length: 301 }, { composite: false, length: 1 }, { composite: false, remap }, { offset: 0.5, remap }, { remap: { keys: [{ t: 0, v: 0 }, { t: 0, v: 1 }] } }]) {
      expect(() => doc({ ...group, ...fields })).toThrow();
    }
  });
});
