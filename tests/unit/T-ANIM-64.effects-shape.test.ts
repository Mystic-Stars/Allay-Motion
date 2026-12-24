// AE 缺口“部分”项的第二批（docs/animation-editor.md 6.18）：调色与投影效果的参数（运行时 → setEffects，合成器钳值、
// 额外缓冲与读取边界）、自由贝塞尔形状（schema、外框与点选、拆段与角点平滑、运行时网格和描边绘制）、拾取父级的候选。
import { describe, expect, it } from 'vitest';
import { canParent, parentOptions } from '../../apps/desktop/src/renderer/features/animation/parenting';
import { compositionPath, insideClock } from '../../apps/desktop/src/shared/animation/composition-time';
import { keyIndexAt, KEY_EPSILON } from '../../apps/desktop/src/shared/animation/edit';
import { moveHandle, pathPolyline, shapeHalf, splitSegment, toggleSmooth } from '../../apps/desktop/src/shared/animation/path';
import { resolveDoc } from '../../apps/desktop/src/shared/animation/resolve';
import { AnimationDocSchema, newAnimationDoc } from '../../apps/desktop/src/shared/animation/schema';
import { hitTest, layerFrames } from '../../apps/desktop/src/shared/animation/stage-geometry';
import { runAnimation, type THREE } from './helpers/anim-runtime';

const raw = (...layers: unknown[]) => ({ ...newAnimationDoc('Fx'), duration: 1, layers });
const doc = (...layers: unknown[]) => AnimationDocSchema.parse(raw(...layers));
const linear = () => (v: number) => v;
type Obj = InstanceType<typeof THREE.Object3D>;
const effectsOf = (o: Obj | undefined) => o?.userData.effects as Record<string, number>;

describe('T-ANIM-64 调色与投影', () => {
  it('整组合成按关键帧给出调色和投影参数；调整层按可见区间里的不透明度缩放强度', async () => {
    const d = doc(
      { id: 'g', name: 'g', type: 'group', composite: true, tintColor: '#FF8000', shadowStyle: { color: '#102030', distance: 10, angle: 90, radius: 4 }, props: { brightness: { keys: [{ t: 0, v: 0 }, { t: 1, v: 0.5 }] }, hue: 30, saturation: -1, tint: 0.25, shadow: 0.8, contrast: 0.2 } },
      { id: 'r', name: 'r', type: 'rect', parent: 'g', props: {} },
      { id: 'a', name: 'a', type: 'adjust', props: { opacity: 0.5, brightness: 0.4, shadow: 1 } },
    );
    const run = await runAnimation(d);
    run.instance.update(0.5);
    const holders: Obj[] = [];
    run.scene.traverse((o) => {
      if (o.userData.effects) holders.push(o);
    });
    const [adjust, group] = [holders.find((o) => effectsOf(o).brightness === 0.2), holders.find((o) => effectsOf(o).tint === 0.25)];
    expect(effectsOf(group)).toMatchObject({ brightness: 0.25, contrast: 0.2, hue: 30, saturation: -1, tint: 0.25, tintColor: 0xff8000, shadow: 0.8, shadowColor: 0x102030, shadowRadius: 4 });
    // 光从 90°（上方）来，投影落在正下方
    expect(effectsOf(group).shadowX).toBeCloseTo(0);
    expect(effectsOf(group).shadowY).toBeCloseTo(-10);
    expect(effectsOf(adjust)).toMatchObject({ brightness: 0.2, shadow: 0.5, tintColor: 0xffffff, shadowColor: 0, shadowRadius: 12 });
    expect(effectsOf(adjust).shadowX).toBeCloseTo(16 * Math.SQRT1_2);
    expect(effectsOf(adjust).shadowY).toBeCloseTo(-16 * Math.SQRT1_2);
  });
  it('效果属性和字段只给整组合成和调整层，取值越界拒绝', () => {
    const valid = (...layers: unknown[]) => AnimationDocSchema.safeParse(raw(...layers)).success;
    expect(valid({ id: 'a', name: 'a', type: 'adjust', props: { hue: 180, saturation: -1 }, shadowStyle: { distance: 1000 } })).toBe(true);
    expect(valid({ id: 'a', name: 'a', type: 'adjust', shadowStyle: { distance: 1001 } })).toBe(false);
    expect(valid({ id: 'a', name: 'a', type: 'adjust', tintColor: 'red' })).toBe(false);
    expect(valid({ id: 'r', name: 'r', type: 'rect', tintColor: '#FFFFFF' })).toBe(false);
  });
});

describe('T-ANIM-65 自由贝塞尔形状', () => {
  const tri = { id: 's', name: 's', type: 'shape', points: [{ x: 0, y: 100 }, { x: 100, y: -100 }, { x: -100, y: -100 }], props: {} };
  it('schema：至少两个点、最多 64 个，缺省闭合；手柄算进外框', () => {
    const valid = (patch: object) => AnimationDocSchema.safeParse(raw({ ...tri, ...patch })).success;
    expect(doc(tri).layers[0]).toMatchObject({ closed: true, color: '#3CB7F4' });
    expect(valid({ points: [{ x: 0, y: 0 }] })).toBe(false);
    expect(valid({ points: Array.from({ length: 65 }, (_, i) => ({ x: i, y: 0 })) })).toBe(false);
    expect(valid({ width: 10 })).toBe(false);
    expect(shapeHalf([{ x: 10, y: -5, out: { x: 30, y: 60 } }, { x: -2, y: 1 }])).toEqual({ hw: 40, hh: 55 });
  });
  it('外框和点选：闭合时按轮廓，三角外的角落点不中；开放时按外框', () => {
    const d = doc(tri, { id: 'bg', name: 'bg', type: 'rect', width: 50, height: 50, props: { x: 90, y: 90 } });
    const reorder = { ...d, layers: [d.layers[1]!, d.layers[0]!] };
    const view = resolveDoc(reorder);
    const frames = layerFrames(view, 0, linear);
    expect(frames.find((f) => f.id === 's')).toMatchObject({ halfW: 100, halfH: 100 });
    expect(hitTest(frames, view, 0, 0)).toBe('s');
    expect(hitTest(frames, view, 90, 90)).toBe('bg');
    const open = resolveDoc({ ...reorder, layers: [reorder.layers[0]!, { ...reorder.layers[1]!, closed: false } as never] });
    expect(hitTest(layerFrames(open, 0, linear), open, 90, 90)).toBe('s');
  });
  it('拆段不改形状，角点 ↔ 平滑点来回切换回到原样', () => {
    const curved = { points: [{ x: -100, y: 0, out: { x: 50, y: 80 } }, { x: 100, y: 0, in: { x: -40, y: 90 } }], closed: false };
    const split = { points: splitSegment(curved, 0), closed: false };
    expect(split.points).toHaveLength(3);
    const before = pathPolyline(curved, 64);
    const after = pathPolyline(split, 32);
    expect(after[32]!.x).toBeCloseTo(before[32]!.x, 1);
    expect(after[32]!.y).toBeCloseTo(before[32]!.y, 1);
    expect(after.at(-1)).toEqual(before.at(-1));
    const smooth = toggleSmooth({ points: tri.points, closed: true }, 0);
    expect(smooth[0]!.in).toEqual({ x: expect.any(Number), y: 0 });
    expect(smooth[0]!.out!.x).toBe(-smooth[0]!.in!.x);
    expect(toggleSmooth({ points: smooth, closed: true }, 0)).toEqual(tri.points);
  });
  it('运行时：闭合填充 + 描边两层网格，开放无描边不画；描边绘制按比例缩短条带', async () => {
    const run = await runAnimation(doc({ ...tri, stroke: { color: '#FFFFFF', width: 10 }, props: { draw: { keys: [{ t: 0, v: 0 }, { t: 1, v: 1 }] } } }));
    const meshes = run.drawn.filter((x) => x.kind === 'mesh');
    expect(meshes).toHaveLength(2);
    const strip = (): InstanceType<typeof THREE.BufferGeometry> => {
      let g: InstanceType<typeof THREE.BufferGeometry> | null = null;
      run.scene.traverse((o) => {
        const m = o as InstanceType<typeof THREE.Mesh>;
        if (m.isMesh && m.renderOrder % 1 === 0.5) g = m.geometry;
      });
      return g!;
    };
    run.instance.update(0.5);
    const half = strip().drawRange.count;
    run.instance.update(1);
    const full = strip().drawRange.count;
    expect(half).toBeGreaterThan(0);
    expect(half).toBeLessThan(full);
    run.instance.update(0.5);
    expect(strip().drawRange.count).toBe(half);
    const open = await runAnimation(doc({ ...tri, closed: false }));
    expect(open.drawn.filter((x) => x.kind === 'mesh')).toHaveLength(0);
  });
});

it('T-ANIM-66 拾取父级：排除自己、子孙和调整层，整组合成内只能选组里的图层', () => {
  const d = doc(
    { id: 'p', name: 'p', type: 'group', composite: true, props: {} },
    { id: 'c', name: 'c', type: 'rect', parent: 'p', props: {} },
    { id: 'k', name: 'k', type: 'rect', parent: 'c', props: {} },
    { id: 'o', name: 'o', type: 'rect', props: {} },
    { id: 'a', name: 'a', type: 'adjust', props: {} },
  );
  expect(canParent(d, 'c', 'c', null)).toBe(false);
  expect(canParent(d, 'c', 'k', null)).toBe(false);
  expect(canParent(d, 'c', 'a', null)).toBe(false);
  expect(canParent(d, 'c', 'o', null)).toBe(true);
  expect(canParent(d, 'k', 'p', 'p')).toBe(true);
  expect(canParent(d, 'k', 'o', 'p')).toBe(false);
  expect(canParent(undefined, 'k', 'o', null)).toBe(false);
  // 下拉框一次列出的，和拾取时逐个判断的一致：自己和子孙不在里面，不会成环
  expect(parentOptions(d, 'c', null).map((l) => l.id)).not.toContain('k');
  for (const layer of d.layers) for (const inside of [null, 'p']) {
    expect(parentOptions(d, layer.id, inside).map((l) => l.id)).toEqual(d.layers.filter((l) => canParent(d, layer.id, l.id, inside)).map((l) => l.id));
  }
});

it('T-ANIM-56 嵌套重映射的局部时间落在容差内时仍定位到原键', () => {
  const d = doc(
    { id: 'a', name: 'A', type: 'group', composite: true, props: {}, offset: 0.25 },
    { id: 'b', name: 'B', type: 'group', composite: true, props: {}, parent: 'a', remap: { keys: [{ t: 0, v: 0 }, { t: 1, v: 0.502 }] } },
    { id: 'c', name: 'C', type: 'group', composite: true, props: {}, parent: 'b', remap: { keys: [{ t: 0.25, v: 1 }] } },
  );
  const time = insideClock(compositionPath(d, 'b'), 0.75, linear);
  const remap = compositionPath(d, 'c').at(-1)!.remap;
  expect(time).toBeCloseTo(0.251, 8);
  expect(keyIndexAt(remap, time)).toBe(0);
  expect(keyIndexAt(remap, time + KEY_EPSILON)).toBe(-1);
});

it('T-ANIM-65 平滑点两侧共线且另一侧保长，Alt 和折角只动单侧', () => {
  const point = { x: 0, y: 0, in: { x: -3, y: -4 }, out: { x: 6, y: 8 } };
  const h = { x: 8, y: -6 };
  expect(moveHandle(point, 'out', h, false).in).toEqual({ x: -4, y: 3 });
  expect(moveHandle(point, 'in', h, false).out).toEqual({ x: -8, y: 6 });
  const detached = moveHandle(point, 'out', h, true);
  expect(detached.in).toEqual(point.in);
  expect(moveHandle(detached, 'in', h, false).out).toEqual(h);
  expect(moveHandle(point, 'out', { x: 0, y: 0 }, false).in).toEqual(point.in);
  expect(moveHandle({ x: 0, y: 0 }, 'in', h, false).out).toBeUndefined();
  expect(moveHandle({ ...point, out: { x: 6.01, y: 8 } }, 'out', h, false).in).toEqual({ x: -4, y: 3 });
});
