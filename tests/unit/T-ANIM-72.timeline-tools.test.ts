import { easingFn } from '../../packages/ui/src/editor/easing';
import { describe, expect, it } from 'vitest';
import { toLocalTime, toOuterTime } from '../../apps/desktop/src/shared/animation/composition-time';
import { closeLoop, editTimeHandle, keysOf, KEY_EPSILON, sampleTrack, setKeysEase } from '../../apps/desktop/src/shared/animation/edit';
import { addMarker, moveMarker, renameMarker, setTagColor } from '../../apps/desktop/src/shared/animation/markers';
import { setPropValues } from '../../apps/desktop/src/shared/animation/params';
import { alignLayers } from '../../apps/desktop/src/shared/animation/layer-edit';
import { EditorPrefsSchema, UiSettingsPatchSchema } from '../../apps/desktop/src/shared/settings';
import { freezeAt, moveRemapKey, retimeSegment, segmentAt } from '../../apps/desktop/src/shared/animation/remap';
import { AnimationDocSchema, newAnimationDoc } from '../../apps/desktop/src/shared/animation/schema';

const doc = () => AnimationDocSchema.parse({ ...newAnimationDoc('test'), duration: 2, layers: [
  { type: 'group', id: 'g', name: 'g', composite: true, offset: 0.25 },
  { type: 'rect', id: 'r', name: 'r', parent: 'g', props: { x: 20 }, links: { z: { source: 'r', prop: 'x' } } },
] });

describe('T-ANIM-72 自动记录与过渡', () => {
  it('外层编辑保留局部零点，未变动的值和链接不创建轨道', () => {
    const d = doc();
    const view = toOuterTime(d);
    const edit = setPropValues(view, 'r', { x: 10, y: 0, z: 2, scale: 2 }, 0.75, { inside: null })!;
    const stored = toLocalTime(edit, d);
    expect(stored.layers[1]!.props).toEqual({ x: { keys: [{ t: 0, v: 20 }, { t: 0.5, v: 10 }] }, scale: { keys: [{ t: 0, v: 1 }, { t: 0.5, v: 2 }] } });
    expect(d.layers[1]!.props).toEqual({ x: 20 });
    expect(AnimationDocSchema.safeParse(stored).success).toBe(true);
  });
  it('在组内编辑从局部时间起算，关闭后已动画的属性仍然落键', () => {
    const a = setPropValues(doc(), 'r', { x: 0 }, 0, { inside: 'g' })!;
    const b = setPropValues(a, 'r', { x: 15, y: 5 }, 0.5)!;
    expect(b.layers[1]!.props).toEqual({ x: { keys: [{ t: 0, v: 0 }, { t: 0.5, v: 15 }] }, y: 5 });
    const refs = [{ layer: 'r', prop: 'x', t: 0 }] as const;
    expect(setKeysEase(b, refs, 'bounceOut')!.layers[1]!.props.x).toMatchObject({ keys: [{ ease: 'bounceOut' }, { v: 15 }] });
    b.layers[1]!.locked = true;
    expect(setKeysEase(b, refs, 'hold')).toBeNull();
  });
  it('录制时已绑定的常量只改参数默认值', () => {
    const d = doc();
    d.layers[1]!.props.x = { $param: 'pos' };
    d.params.push({ key: 'pos', type: 'number', label: { en: 'X', 'zh-CN': 'X' }, min: 0, max: 100, default: 20 });
    const next = setPropValues(d, 'r', { x: 30 }, 0.5, { inside: 'g' })!;
    expect(next.layers[1]!.props.x).toEqual({ $param: 'pos' });
    expect(next.params.at(-1)?.default).toBe(30);
  });
});

it('T-ANIM-73 颜色随标记移动和改名保留，清除后不写空字段，拒绝任意 CSS', () => {
  const { doc: d, id } = addMarker(doc(), 0.5, 'Hi');
  const layer = setTagColor(d, 'layer', 'r', 'blue')!;
  const marked = setTagColor(layer, 'marker', id, 'rose')!;
  const next = renameMarker(moveMarker(marked, id, 1)!, id, '  ')!;
  expect(next.markers).toEqual([{ id, t: 1, tagColor: 'rose' }]);
  expect(AnimationDocSchema.parse(next).layers[1]!.tagColor).toBe('blue');
  expect(setTagColor(next, 'marker', id, null)!.markers).toEqual([{ id, t: 1 }]);
  expect(AnimationDocSchema.safeParse({ ...next, markers: [{ id, t: 0, tagColor: 'url(x)' }] }).success).toBe(false);
});

describe('T-ANIM-74 重映射段', () => {
  const track = { keys: [{ t: 0, v: 0.5, ease: 'hold' as const }, { t: 1, v: 1, ease: 'quadIn' as const }, { t: 2, v: 2 }] };
  it('端点选右段，末端选左段，局部时间容差与普通键一致', () => {
    expect([-1, 0, 0.4, 0.999, 1, 2, 3].map((t) => segmentAt(track, t))).toEqual([-1, 0, 0, 1, 1, 1, -1]);
  });
  it('变速、倒放和冻结只改本段起始缓动与终点值，乱序采样一致', () => {
    for (const speed of [-0.5, 0, 0.25, 2]) {
      const next = retimeSegment(track, 0, speed)!;
      expect(next.keys[1]!.ease).toBe('quadIn');
      for (const t of [0.7, 0, 0.3, 0.7]) expect(sampleTrack(next, 0, t, () => (x) => x)).toBeCloseTo(0.5 + t * speed);
    }
    for (const v of [-1, 301, NaN, Infinity]) expect(retimeSegment(track, 0, v)).toBeNull();
    expect(track.keys[0]!.ease).toBe('hold');
  });
  it('移动键限制在父轴和相邻键之间，保留原缓动和局部值', () => {
    expect(moveRemapKey(track, 1, 3, 0, 3)!.keys[1]).toEqual({ ...track.keys[1], t: 2 - KEY_EPSILON });
    expect(moveRemapKey(track, 1, -1, 0.25, 2)!.keys[1]!.t).toBe(0.25);
    expect(moveRemapKey(track, 1, 0.5, 0, 2)!.keys[1]!.t).toBe(0.5);
    expect(moveRemapKey(track, 1, 0.5, 2, 1)).toBeNull();
  });
});

describe('T-ANIM-75 时间曲线与平滑循环', () => {
  const track = { keys: [{ t: 0, v: 0, ease: 'cubicInOut' as const }, { t: 1, v: 100, ease: 'cubicInOut' as const }, { t: 3, v: 50 }] };
  it('不同段长、反向值域的左右手柄按实际斜率联动，断开只改本段', () => {
    const out = [0.5, 0.5, 0.35, 1] as const;
    const linked = keysOf(editTimeHandle(track, track.keys, 1, 0, out, true)!);
    expect(linked[0]!.ease).toEqual([0.65, 0, 0.35, 1.1625]);
    expect(linked[1]!.ease).toEqual(out);
    const incoming = [0.65, 0, 0.5, 1.125] as const;
    expect(keysOf(editTimeHandle(track, track.keys, 0, 1, incoming, true)!)[1]!.ease).toEqual([0.65, 0.65, 0.35, 1]);
    expect(keysOf(editTimeHandle(track, track.keys, 1, 0, out, false)!)[0]!.ease).toBe('cubicInOut');
  });
  it('竖直切线限制在合法范围内，保持段不转换', () => {
    const vertical = [0, 1, 0.35, 1] as const;
    expect(keysOf(editTimeHandle(track, track.keys, 1, 0, vertical, true)!)[0]!.ease).toEqual([0.65, 0, 1, 3]);
    const hold = { keys: [{ t: 0, v: 0, ease: 'hold' as const }, ...track.keys.slice(1)] };
    expect(keysOf(editTimeHandle(hold, hold.keys, 1, 0, vertical, true)!)[0]!.ease).toBe('hold');
  });
  it('在末尾回到首值并平滑首尾，保留绑定，不覆盖已占用的末键或超出容量', () => {
    const input = { keys: [{ t: 0, v: { $param: 'pos' } }, { t: 0.5, v: 100 }] };
    const closed = closeLoop(input, 1);
    expect(closed).toEqual({ keys: [{ ...input.keys[0], ease: [1 / 3, 0, 2 / 3, 2 / 3] }, { ...input.keys[1], ease: [1 / 3, 1 / 3, 2 / 3, 1] }, { t: 1, v: { $param: 'pos' } }] });
    expect(closeLoop(input, 0.5)).toBeNull();
    expect(closeLoop({ keys: Array.from({ length: 256 }, (_, t) => ({ t: t / 256, v: t })) }, 2)).toBeNull();
    expect(input.keys).toHaveLength(2);
  });
});

it('T-ANIM-76 录制与对齐在入点保留原值，外层偏移不会重复计算', () => {
  const d = doc();
  d.layers[1]!.from = 0.5;
  const outer = toOuterTime(d);
  const edited = setPropValues(outer, 'r', { x: 70 }, 1.25, { inside: null })!;
  expect(toLocalTime(edited, d).layers[1]!.props.x).toEqual({ keys: [{ t: 0.5, v: 20 }, { t: 1, v: 70 }] });
  const aligned = alignLayers(outer, ['r'], 'centerX', 1.25, { width: 200, height: 200 }, () => (x) => x, { raw: d, outer: 1.25 }, { inside: null });
  expect(aligned).toMatchObject({ doc: { layers: [{}, { props: { x: { keys: [{ t: 0.75, v: 20 }, { t: 1.25, v: 0 }] } } }] } });
});

it('T-ANIM-77 旧偏好默认为秒，帧数偏好只接受布尔值', () => {
  expect(EditorPrefsSchema.parse({}).showFrames).toBe(false);
  expect(EditorPrefsSchema.parse({ showFrames: true }).showFrames).toBe(true);
  expect(UiSettingsPatchSchema.safeParse({ editor: { showFrames: 1 } }).success).toBe(false);
});

it('T-ANIM-77 多选标签一次修改，成员无效则全部拒绝', () => {
  const d = doc();
  const next = setTagColor(d, 'layer', 'r', 'amber', ['r', 'g'])!;
  expect(next.layers.map((l) => l.tagColor)).toEqual(['amber', 'amber']);
  expect(setTagColor(next, 'layer', 'r', 'amber', ['g'])).toBe(next);
  expect(setTagColor(d, 'layer', 'r', 'amber', ['bad'])).toBeNull();
  expect(d.layers[1]!.tagColor).toBeUndefined();
});

it('T-ANIM-78 段中定格保留当前位置、终点右侧缓动和容量限制', () => {
  const track = { keys: [{ t: 0, v: 2 }, { t: 1, v: 0, ease: 'quadIn' as const }, { t: 2, v: 2 }] };
  const ease = () => (x: number) => x;
  const frozen = freezeAt(track, 0.5, ease)!;
  expect(frozen.keys).toEqual([{ t: 0, v: 2 }, { t: 0.5, v: 1 }, { t: 1, v: 1, ease: 'quadIn' }, { t: 2, v: 2 }]);
  expect([1, 0.25, 0.75, 0.5, 0.75].map((t) => sampleTrack(frozen, 0, t, ease))).toEqual([1, 1.5, 1, 1, 1]);
  expect(freezeAt(track, 0.001, ease)!.keys).toHaveLength(3);
  expect(freezeAt(track, 2, ease)).toBeNull();
  expect(freezeAt({ keys: Array.from({ length: 256 }, (_, i) => ({ t: i / 20, v: 0 })) }, 0.025, ease)).toBeNull();
});

it('T-ANIM-78 平滑循环只改接缝两侧，不抹掉自定义手柄或弹跳', () => {
  const loop = closeLoop({ keys: [{ t: 0, v: 1, ease: [0.23, 0.8, 0.71, 1.2] }, { t: 1, v: 2, ease: [0.1, -0.8, 0.9, 0.4] }, { t: 2, v: 1 }] }, 2);
  expect(keysOf(loop!).map((k) => k.ease)).toEqual([[0.23, 0, 0.71, 1.2], [0.1, -0.8, 0.9, 1], undefined]);
  expect(closeLoop({ keys: [{ t: 0, v: 1, ease: 'bounceOut' }, { t: 1, v: 2 }] }, 2)).toBeNull();
});

it('T-ANIM-76 分布时固定首尾层，自动记录中间图层的坐标', () => {
  const d = AnimationDocSchema.parse({ ...newAnimationDoc('test'), duration: 2, layers: [0, 20, 100].map((x, i) => ({
    type: 'rect', id: `r-${i}`, name: `r-${i}`, props: { x },
  })) });
  const result = alignLayers(d, ['r-1', 'r-2', 'r-0'], 'distributeX', 1, { width: 200, height: 200 }, () => (x) => x, undefined, { inside: null });
  expect(result).toMatchObject({ doc: { layers: [{ props: { x: 0 } }, { props: { x: { keys: [{ t: 0, v: 20 }, { t: 1, v: 50 }] } } }, { props: { x: 100 } }] } });
});

it('T-ANIM-78 三次贝塞尔段中定格保留此前的非线性运动', () => {
  const track = { keys: [{ t: 0, v: 0, ease: [0.25, 0.02, 0.4, 0.93] as [number, number, number, number] }, { t: 1, v: 2 }] };
  const ease = (v: Parameters<typeof easingFn>[0] | undefined) => easingFn(v ?? 'linear');
  const frozen = freezeAt(track, 0.63, ease)!;
  for (const t of [0.7, 0.32, 0.63, 0.12, 1]) {
    expect(sampleTrack(frozen, 0, t, ease)).toBeCloseTo(sampleTrack(track, 0, Math.min(t, 0.63), ease), 6);
  }
});
