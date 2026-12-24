// T-ANIM-113：换一个角度看三维场景（docs/code-editing-and-mcp-plan.md 10）——镜头装得下内容、方向对、只动临时文档。
import { describe, expect, it } from 'vitest';
import { easeEval } from '../../apps/desktop/src/renderer/features/animation/easeEval';
import { cameraPlane } from '../../apps/desktop/src/shared/animation/camera-plane';
import { cameraViewAt } from '../../apps/desktop/src/shared/animation/camera-math';
import { resolveDoc } from '../../apps/desktop/src/shared/animation/resolve';
import { AnimationDocSchema, newAnimationDoc } from '../../apps/desktop/src/shared/animation/schema';
import { layerCorners } from '../../apps/desktop/src/shared/animation/stage-geometry';
import { viewedFrom, viewScene, type SceneView } from '../../apps/desktop/src/shared/animation/view-from';

const OUT = { width: 1920, height: 1080 };
const make = (layers: unknown[]) => AnimationDocSchema.parse({ ...newAnimationDoc('v'), duration: 2, layers });
const scene = (id: string, extra: object = {}) => ({ id, name: id, type: 'group', composite: true, scene3d: true, props: {}, ...extra });
const cube = (id: string, props: object, extra: object = {}) => ({ id, name: id, type: 'block', block: 'minecraft:stone', size: 200, parent: 's', props, ...extra });
const ZERO = { x: 0, y: 0, z: 0 };

/** 一点在画面上的位置（设计单位）和离镜头多远 */
function project(doc: ReturnType<typeof viewedFrom>, p: typeof ZERO) {
  const s = doc.layers.find((l) => l.id === 's')!;
  if (s.type !== 'group' || !s.camera) throw new Error('no camera');
  const view = cameraViewAt({ ...s.camera, motion: s.camera.motion! }, 1, 1080, 0, 0, 0, {});
  const at = cameraPlane(view, { origin: p, right: ZERO, up: ZERO, back: ZERO });
  return { ...at.project(0, 0), depth: at.depth, near: view.near };
}
const look = (doc: ReturnType<typeof make>, view: SceneView, times = [0], measured = {}) => viewedFrom(doc, resolveDoc(doc), 's', view, times, OUT, easeEval, measured);

describe('T-ANIM-113 换角度看三维场景', () => {
  const doc = make([
    scene('s', { look: { fog: { near: 10, far: 100 }, bloom: {} } }),
    cube('near', { x: 300, z: 800 }), cube('far', { x: -200, y: 100, z: -900 }, { repeat: { mode: 'grid', cols: 3, rows: 1, spacing: { x: 400, y: 0 } } }),
    { id: 'town', name: 'town', type: 'structure', structure: 'minecraft:x', size: 100, parent: 's', props: { x: 1000 } },
    { id: 'title', name: 'title', type: 'text', text: 'A', solo: true, props: {} },
  ]);
  const measured = { town: { min: [-5, 0, -5], max: [5, 8, 5] } };

  it('任何角度都把所有外框装进画面，也不浪费：至少一个方向贴近边', () => {
    const before = JSON.stringify(doc);
    const corners = layerCorners(resolveDoc(doc), 0, easeEval, new Set(doc.layers.map((l) => l.id).filter((id) => id !== 'title')), measured);
    expect(corners.length).toBe(8 + 64 + 8);
    for (const from of ['front', 'back', 'left', 'right', 'top', 'bottom', { yaw: 37, pitch: 25 }, { yaw: -140, pitch: -70 }] as const) {
      const seen = corners.map((p) => project(look(doc, { from }, [0], measured), p));
      const [w, h] = [Math.max(...seen.map((p) => Math.abs(p.x))) / 960, Math.max(...seen.map((p) => Math.abs(p.y))) / 540];
      expect(Math.max(w, h), JSON.stringify(from)).toBeLessThan(0.95);
      expect(Math.max(w, h), JSON.stringify(from)).toBeGreaterThan(0.6);
      for (const p of seen) expect(p.depth).toBeGreaterThan(p.near);
    }
    expect(JSON.stringify(doc)).toBe(before);
  });

  it('方向：正面近的在前，背面反过来，右边看近的在左，俯视近的在下', () => {
    const [near, far] = [{ x: 300, y: 0, z: 800 }, { x: -200, y: 100, z: -900 }];
    const both = (from: SceneView['from']) => [project(look(doc, { from }), near), project(look(doc, { from }), far)] as const;
    let [a, b] = both('front');
    expect([a.depth < b.depth, a.x > b.x]).toEqual([true, true]);
    [a, b] = both('back');
    expect([a.depth > b.depth, a.x < b.x]).toEqual([true, true]);
    [a, b] = both('right');
    expect([a.depth < b.depth, a.x < b.x]).toEqual([true, true]);
    [a, b] = both('left');
    expect([a.depth > b.depth, a.x > b.x]).toEqual([true, true]);
    [a, b] = both('top');
    expect([a.depth > b.depth, a.y < b.y, a.x > b.x]).toEqual([true, true, true]);
    [a, b] = both('bottom');
    expect([a.depth < b.depth, a.y > b.y]).toEqual([true, true]);
  });

  it('对准一个图层时它在正中，放大后更大；几个时刻都装得下', () => {
    const [one, two] = [1, 2].map((zoom) => look(doc, { from: 'right', target: 'near', zoom }));
    expect(project(one!, { x: 300, y: 0, z: 800 }).x).toBeCloseTo(0, 6);
    // 离镜头最近的那一面正好贴着留的空，放大也按它算
    const top = (d: typeof one) => project(d!, { x: 400, y: 100, z: 800 }).y;
    expect([top(one), top(two)]).toEqual([expect.closeTo(540 / 1.1, 6), expect.closeTo(1080 / 1.1, 6)]);
    const moving = make([scene('s'), cube('c', { x: { keys: [{ t: 0, v: 0 }, { t: 1, v: 3000 }] } })]);
    for (const x of [0, 3000]) expect(Math.abs(project(look(moving, { from: 'top' }, [0, 1]), { x, y: 0, z: 0 }).x)).toBeLessThan(960);
  });

  it('场景外的东西、雾和独显不进画面；说不清是哪个场景时为 null', () => {
    const layers = look(doc, { from: 'top' }).layers;
    const title = layers.find((l) => l.id === 'title')!;
    expect([title.hidden, title.solo]).toEqual([true, undefined]);
    expect(layers.find((l) => l.id === 'near')!.hidden).toBeUndefined();
    expect(layers.find((l) => l.id === 's')).toMatchObject({ look: { bloom: {} } });
    expect(JSON.stringify(layers[0])).not.toContain('fog');
    expect([viewScene(doc), viewScene(doc, 'near'), viewScene(doc, 's'), viewScene(doc, 'title'), viewScene(doc, 'x')]).toEqual(['s', 's', 's', null, null]);
    expect(viewScene(make([scene('s'), scene('s2')]))).toBeNull();
  });
});
