// T-ANIM-103 不受镜头影响：运镜时留在画面原位，和镜头不动时一样
import { describe, expect, it } from 'vitest';
import { resolveDoc } from '../../apps/desktop/src/shared/animation/resolve';
import { removeLayer } from '../../apps/desktop/src/shared/animation/layers';
import { pinnedLayers } from '../../apps/desktop/src/shared/animation/scene3d';
import { AnimationDocSchema, newAnimationDoc } from '../../apps/desktop/src/shared/animation/schema';
import { corners, layerFrames, localPoint } from '../../apps/desktop/src/shared/animation/stage-geometry';
import { runAnimation, THREE, type Run } from './helpers/anim-runtime';

const ease = () => (u: number) => u;
const motion = { target: 'aim', shake: 40, keys: [{ t: 0, x: 0, fov: 40 }, { t: 4, x: 600, y: 200, z: -300, yaw: 20, roll: 15, orbit: 40, fov: 65 }] };
const doc = (layers: unknown[], moving = true) => AnimationDocSchema.parse({ ...newAnimationDoc('T'), duration: 4, camera: { type: 'perspective', fov: 40, ...(moving && { motion }) }, layers });
const rect = (id: string, fields: object = {}) => ({ id, name: id, type: 'rect', width: 200, height: 100, props: { x: 210, y: -50, z: 100, rotZ: 20 }, ...fields });
const aim = { id: 'aim', name: 'aim', type: 'null', props: { x: { keys: [{ t: 0, v: 0 }, { t: 4, v: 300 }] } } };
const group = (id: string, fields: object = {}) => ({ id, name: id, type: 'group', props: { y: { keys: [{ t: 0, v: 0 }, { t: 4, v: 120 }] }, scale: 1.5 }, ...fields });
const layers = [aim, rect('caption', { pinned: true }), rect('free'), group('bar', { pinned: true }), rect('in-bar', { parent: 'bar' })];

/** 画出来的那一个矩形投到画面上的四个点（−1 到 1） */
function onScreen(run: Run, i: number, camera: InstanceType<typeof THREE.Camera>) {
  camera.updateMatrixWorld();
  return [[-0.5, -0.5], [0.5, 0.5], [0.5, -0.5]].flatMap(([x, y]) => new THREE.Vector3(x!, y!, 0).applyMatrix4(run.drawn[i]!.matrix()).project(camera).toArray().slice(0, 2));
}

describe('T-ANIM-103 不受镜头影响', () => {
  it('画出来的位置和镜头不动时相同，没打开的照常跟着镜头变；跳着放结果一样', async () => {
    const [moving, still] = [await runAnimation(resolveDoc(doc(layers)) as never), await runAnimation(resolveDoc(doc(layers, false)) as never)];
    const n = still.drawn.length;
    expect(n).toBe(3);
    for (const t of [3, 0.7, 4, 0]) {
      moving.instance.update(t);
      still.instance.update(t);
      const at = (run: Run, i: number) => onScreen(run, i, run.cameras[0]!);
      for (const i of [0, 2]) at(moving, i).forEach((v, k) => expect(v, `t = ${t}`).toBeCloseTo(at(still, i)[k]!, 5));
      if (t > 1) expect(Math.abs(at(moving, 1)[0]! - at(still, 1)[0]!)).toBeGreaterThan(0.02);
    }
  });

  it('单独占一份合成的用不动的镜头，三维场景整个固定；合成里单独固定的那一层自己抵消', async () => {
    const run = await runAnimation(resolveDoc(doc([
      aim, group('comp', { composite: true }), rect('inner', { parent: 'comp', pinned: true }),
      { ...group('scene', { composite: true, scene3d: true, pinned: true }) }, { id: 'stone', name: 'stone', type: 'block', block: 'minecraft:stone', parent: 'scene', props: {} },
      rect('overlay', { blend: 'overlay', pinned: true }),
    ])) as never);
    // 只有没固定的那份合成换成会动的镜头（替身把每次 setCamera 都记下来：第一次是舞台的）
    expect(run.cameras).toHaveLength(2);
    expect(run.compositions).toHaveLength(3);
  });

  it('选框和拖动按不动的镜头算', () => {
    const at = (moving: boolean) => layerFrames(resolveDoc(doc(layers, moving)), 3, ease, 1080, true);
    const [a, b] = [at(true), at(false)];
    for (const i of [1, 4]) {
      corners(a[i]!).forEach((p, k) => {
        expect(p.x).toBeCloseTo(corners(b[i]!)[k]!.x, 6);
        expect(p.y).toBeCloseTo(corners(b[i]!)[k]!.y, 6);
      });
      const p = corners(b[i]!)[0]!;
      const [la, lb] = [localPoint(a[i]!, p.x, p.y)!, localPoint(b[i]!, p.x, p.y)!];
      expect(la.x).toBeCloseTo(lb.x, 5);
      expect(la.y).toBeCloseTo(lb.y, 5);
    }
    expect(Math.abs(corners(a[2]!)[0]!.x - corners(b[2]!)[0]!.x)).toBeGreaterThan(20);
  });

  it('组里的一起生效，解组后仍固定；三维场景里的跟着场景走', () => {
    expect([...pinnedLayers(doc(layers))]).toEqual(['caption', 'bar', 'in-bar']);
    expect(removeLayer(doc(layers), 'bar')!.layers.find((l) => l.id === 'in-bar')!.pinned).toBe(true);
    const stone = { id: 'stone', name: 'stone', type: 'block', block: 'minecraft:stone', parent: 'scene', pinned: true, props: {} };
    const scene = (fields: object) => pinnedLayers(doc([aim, group('scene', { composite: true, scene3d: true, ...fields }), stone]));
    expect([...scene({})]).toEqual([]);
    expect([...scene({ pinned: true })]).toEqual(['scene', 'stone']);
  });
});
