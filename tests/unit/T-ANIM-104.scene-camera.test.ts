// T-ANIM-104 三维场景自己的镜头：不跟全片的镜头走，时刻和场景自己的关键帧一致
import { describe, expect, it } from 'vitest';
import { lensAt, setCameraFollow, setCameraPose } from '../../apps/desktop/src/shared/animation/camera-edit';
import { toLocalTime, toOuterTime } from '../../apps/desktop/src/shared/animation/composition-time';
import { alignLayers } from '../../apps/desktop/src/shared/animation/layer-edit';
import { duplicateLayers, removeLayer } from '../../apps/desktop/src/shared/animation/layers';
import { resolveDoc } from '../../apps/desktop/src/shared/animation/resolve';
import { cameraTargets } from '../../apps/desktop/src/shared/animation/scene3d';
import { AnimationDocSchema, newAnimationDoc } from '../../apps/desktop/src/shared/animation/schema';
import { shiftLayers } from '../../apps/desktop/src/shared/animation/shift-layers';
import { corners, layerFrames } from '../../apps/desktop/src/shared/animation/stage-geometry';

const ease = () => (u: number) => u;
const motion = { shake: 20, target: 'stone', keys: [{ t: 0, x: 100, fov: 40 }, { t: 4, x: 600, y: 200, z: -300, yaw: 20, roll: 15, orbit: 40, fov: 65 }] };
const camera = { type: 'perspective', fov: 40, motion };
const stone = { id: 'stone', name: 'stone', type: 'block', block: 'minecraft:stone', size: 200, parent: 'scene', props: { x: { keys: [{ t: 0, v: 0 }, { t: 4, v: 300 }] }, z: 80 } };
const scene = (fields: object = {}) => ({ id: 'scene', name: 'scene', type: 'group', composite: true, scene3d: true, props: { y: 40 }, ...fields });
const title = { id: 'title', name: 'title', type: 'rect', width: 300, height: 80, props: { x: 200, y: -300, z: 50 } };
const raw = (cam: unknown, layers: unknown[], rest: object = {}) => ({ ...newAnimationDoc('T'), duration: 4, camera: cam, layers, ...rest });
const doc = (...a: Parameters<typeof raw>) => AnimationDocSchema.parse(raw(...a));
const close = (a: { x: number; y: number }[], b: { x: number; y: number }[]) => a.forEach((p, k) => {
  expect(p.x).toBeCloseTo(b[k]!.x, 5);
  expect(p.y).toBeCloseTo(b[k]!.y, 5);
});

describe('T-ANIM-104 三维场景自己的镜头', () => {
  it('只用于三维场景，跟踪目标要存在', () => {
    expect(() => doc({ type: 'ortho' }, [scene({ camera }), stone])).not.toThrow();
    expect(() => doc({ type: 'ortho' }, [scene({ scene3d: undefined, camera }), title])).toThrow(/3D scene/);
    expect(() => doc({ type: 'ortho' }, [scene({ camera: { ...camera, motion: { ...motion, target: 'none' } } }), stone])).toThrow(/camera target/);
  });

  it('选框：场景里按自己的镜头，场景外照旧；同样的镜头放在全片上时场景里一致', () => {
    const at = (d: ReturnType<typeof doc>, t: number) => layerFrames(resolveDoc(d), t, ease, 1080, true);
    for (const t of [0, 1.3, 4]) {
      const own = at(doc({ type: 'ortho' }, [scene({ camera }), stone, title]), t);
      close(corners(own[1]!), corners(at(doc(camera, [scene(), stone, title]), t)[1]!));
      close(corners(own[2]!), corners(at(doc({ type: 'ortho' }, [scene(), stone, title]), t)[2]!));
      // 全片的镜头怎么动都不影响有自己镜头的场景
      close(corners(at(doc({ type: 'perspective', fov: 90, motion: { keys: [{ t: 0, x: 900, fov: 90 }] } }, [scene({ camera }), stone, title]), t)[1]!), corners(own[1]!));
    }
  });

  it('时刻：跟着场景的平移、整条拖动和时长参数走，编辑前后取回原值', () => {
    const outer = { id: 'box', name: 'box', type: 'group', composite: true, offset: 0.7, props: {} };
    const d = doc({ type: 'ortho' }, [outer, scene({ parent: 'box', camera }), stone]);
    const view = toOuterTime(d, null);
    expect(lensAt(view, 'scene')!.motion!.keys.map((k) => k.t)).toEqual([0.7, 4.7]);
    expect(toLocalTime(view, d, null)).toEqual(d);
    const top = doc({ type: 'ortho' }, [scene({ camera }), stone]);
    const moved = shiftLayers(top, ['scene'], 0.5, { inside: null, duration: 4, frame: 1 / 60, contents: true })!;
    expect(lensAt(moved, 'scene')!.motion!.keys.map((k) => k.t)).toEqual([0.5, 4.5]);
    const scaled = doc({ type: 'ortho' }, [scene({ camera }), stone], { duration: { $param: 'len' }, params: [{ key: 'len', type: 'duration', label: 'Len', default: 4, min: 1, max: 20 }] });
    const group = resolveDoc(scaled, { len: 8 }).layers[0]!;
    expect(group.type === 'group' && group.camera!.motion!.keys.map((k) => k.t)).toEqual([0, 8]);
  });

  it('引用跟着复制和删除走，跟踪着的图层不能对齐', () => {
    const d = doc({ type: 'ortho' }, [scene({ camera }), stone]);
    expect(cameraTargets(d)).toEqual(['stone']);
    const copy = duplicateLayers(d, ['scene'], ' 2')!;
    expect(lensAt(copy.doc, copy.ids[0]!)!.motion!.target).toBe(copy.doc.layers.find((l) => l.parent === copy.ids[0])!.id);
    expect(lensAt(removeLayer(d, 'stone')!, 'scene')!.motion!.target).toBeUndefined();
    expect(alignLayers(d, ['stone'], 'left', 0, { width: 1920, height: 1080 }, ease)).toEqual({ error: 'cameraTarget' });
  });

  it('打开跟随时按目标那一刻的位置换算；没有镜头轨时加关键帧保持原来的视角', () => {
    const own = lensAt(doc({ type: 'ortho' }, [scene({ camera }), stone]), 'scene')!;
    const d = { ...doc({ type: 'ortho' }, [scene({ camera }), stone]), camera: own };
    expect(setCameraFollow(d, true, ease)!.motion!.keys.map((k) => k.x)).toEqual([100, 300]);
    expect(setCameraFollow(d, true, ease, (t) => t / 2)!.motion!.keys.map((k) => k.x)).toEqual([100, 450]);
    expect(setCameraPose({ type: 'perspective', fov: 35 }, 1).motion!.keys[0]).toMatchObject({ t: 1, fov: 35 });
  });
});
