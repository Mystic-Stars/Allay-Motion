import { describe, expect, it } from 'vitest';
import { cameraKeyAt, moveCameraKey, removeCameraKey, setCameraPose } from '../../apps/desktop/src/shared/animation/camera-edit';
import { cameraPoseAt } from '../../apps/desktop/src/shared/animation/camera-math';
import { animationTemplateCode, draftTemplateCode } from '../../apps/desktop/src/shared/animation/compile';
import { alignLayers } from '../../apps/desktop/src/shared/animation/layer-edit';
import { removeLayer } from '../../apps/desktop/src/shared/animation/layers';
import { resolveDoc } from '../../apps/desktop/src/shared/animation/resolve';
import { AnimationDocSchema, CameraSchema, DOC_PARAM, MAX_KEYS, newAnimationDoc, type Perspective } from '../../apps/desktop/src/shared/animation/schema';
import { corners, hitTest, layerFrames, localPoint, parentPoint, projectLocal, projectParent, targetOrigin } from '../../apps/desktop/src/shared/animation/stage-geometry';
import { pos, runAnimation, THREE } from './helpers/anim-runtime';

const ease = () => (u: number) => u;
const keys = [{ t: 0, x: 0, fov: 30 }, { t: 1, x: 100, fov: 45, roll: 360 }, { t: 4, x: 100, fov: 60, roll: 720 }];
const rect = { type: 'rect', id: 'r', name: 'R', width: 200, height: 100, props: { x: 210, y: -50, z: 100 } };
const lens = (patch: object = {}) => ({ type: 'perspective', fov: 30, motion: { keys, ...patch } });
const doc = (camera: unknown, layers: unknown[] = [rect]) => AnimationDocSchema.parse({ ...newAnimationDoc('Camera', 'Test'), duration: 4, camera, layers });
const perspective = (patch: object = {}) => CameraSchema.parse(lens(patch)) as Perspective;

describe('T-ANIM-79 相机轨校验和编辑', () => {
  it('拒绝越界、空轨、乱序、重复、超量、无效跟踪和额外字段', () => {
    for (const patch of [{ keys: [] }, { keys: keys.slice().reverse() }, { keys: [keys[0], keys[0]] },
      { keys: [{ t: 0, fov: 121 }] }, { keys: [{ t: 301, fov: 5 }] }, { shake: 201 }, { target: 'none' }, { curve: 'code' }, { extra: true },
      { keys: Array.from({ length: MAX_KEYS + 1 }, (_, i) => ({ t: i / 10, fov: 45 })) }]) expect(() => doc(lens(patch))).toThrow();
    expect(() => doc(lens({ target: 'r' }), [{ type: 'adjust', id: 'r', name: 'A', props: {} }])).toThrow();
    const invalid = AnimationDocSchema.safeParse({ ...doc(lens()), camera: { type: 'ortho', saved: lens({ target: 'missing' }) } });
    expect(invalid.error?.issues[0]?.path).toEqual(['camera', 'saved', 'motion', 'target']);
  });

  it('删除目标也清理暂存在正交模式下的镜头引用', () => {
    const camera = lens({ target: 'r' });
    for (const item of [camera, { type: 'ortho', saved: camera }]) {
      const next = removeLayer(doc(item), 'r')!;
      expect(AnimationDocSchema.safeParse(next).success).toBe(true);
      expect(JSON.stringify(next.camera)).not.toContain('target');
    }
  });

  it('增删改时刻不改变原轨，达到上限仍可替换已有键', () => {
    const base = perspective();
    const added = setCameraPose(base, 0.5, { y: 33 });
    expect(added.motion!.keys[1]).toMatchObject({ t: 0.5, x: 50, y: 33, roll: 180 });
    expect(moveCameraKey(added, 1, 10, 4, 24).motion!.keys[1]!.t).toBe(23 / 24);
    expect(removeCameraKey(added, 1)).toEqual(base);
    const full = perspective({ keys: Array.from({ length: MAX_KEYS }, (_, i) => ({ t: i / 10, fov: 45 })) });
    expect(setCameraPose(full, 0.05)).toBe(full);
    expect(cameraKeyAt(full.motion!, 0.10001)).toBe(1);
    expect(setCameraPose(full, 0.10001, { fov: 12 }).motion!.keys[1]).toMatchObject({ t: 0.1, fov: 12 });
  });

  it('向两端越界时退到可用整帧，没有空间时保留原键，区间内保留精确标记', () => {
    const make = (times: number[]) => perspective({ keys: times.map((t) => ({ t, fov: 30 })) });
    const lens = make([0.01, 0.5, 0.99]);
    for (const fps of [24, 25, 30, 50, 60]) {
      expect(moveCameraKey(lens, 1, -1, 1, fps).motion!.keys[1]!.t).toBe(1 / fps);
      expect(moveCameraKey(lens, 1, 1, 1, fps).motion!.keys[1]!.t).toBe((fps - 1) / fps);
      expect(moveCameraKey(lens, 1, 0.602, 1, fps).motion!.keys[1]!.t).toBe(0.602);
    }
    const crowded = make([0.5, 0.51, 0.52]);
    expect(moveCameraKey(crowded, 1, 0.6, 1, 24)).toBe(crowded);
    expect(moveCameraKey(crowded, 1, 0.49, 1, 24)).toBe(crowded);
  });

  it('预览和正式模板的运行时正文不残留模块导入或导出', () => {
    for (const code of [draftTemplateCode(), animationTemplateCode(doc(lens()))]) {
      const body = code.slice(code.indexOf('\n\n'), code.lastIndexOf('export default {'));
      expect(body).toContain('function cameraPoseAt(');
      expect(body).toContain('function cameraViewAt(');
      expect(body).toContain('async function createAnimation(');
      // 模板 JSDoc 里有 import 类型引用，运行时语句中不能留下模块依赖。
      expect(body.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, '')).not.toMatch(/\b(?:import|export)\b/);
    }
  });

  it('非均匀间隔的切线不同，多圈旋转不折返，首尾保持', () => {
    for (const [curve, atHalf] of [['linear', 50], ['smooth', 56.25], ['hermite', 59.375]] as const) {
      const m = perspective({ curve }).motion!;
      expect(cameraPoseAt(m, 0.5, {}).x).toBeCloseTo(atHalf);
      expect(cameraPoseAt(m, -1, {}).x).toBe(0);
      expect(cameraPoseAt(m, 1, {}).roll).toBe(360);
      expect(cameraPoseAt(m, 8, {}).roll).toBe(720);
    }
  });
});

describe('T-ANIM-80 相机投影、插值与子合成', () => {
  it('带时长参数的正式模板和预览模板都等比缩放镜头时刻', async () => {
    const d = AnimationDocSchema.parse({ ...doc(lens()), duration: { $param: 'length' }, params: [{ key: 'length', label: '时长', type: 'duration', default: 4, min: 1, max: 8 }] });
    const cam = resolveDoc(d, { length: 8 }).camera as Perspective;
    expect(cam.motion!.keys.map((k) => k.t)).toEqual([0, 2, 8]);
    for (const r of [await runAnimation(d, { length: 8 }), await runAnimation(d, { length: 8, [DOC_PARAM]: JSON.stringify(d) }, draftTemplateCode())]) {
      r.instance.update(1);
      expect(r.cameras[0]!.position.x).toBe(50);
      expect(r.cameras[0]!.fov).toBe(37.5);
    }
  });

  it('父级倾斜、相机滚转、环绕及晃动时，中心、四角与 Three 投影一致，逆变换还原局部点', async () => {
    const d = doc(lens({ shake: 6, curve: 'hermite', keys: [keys[0], { ...keys[1], orbit: 17, pitch: -7, yaw: 3, y: 120, z: -50 }] }), [
      { type: 'group', id: 'g', name: 'G', props: { rotX: 7, rotY: 32, rotZ: 20, z: 80, scale: 1.1 } },
      { ...rect, parent: 'g', props: { ...rect.props, rotX: 20, rotY: -18, rotZ: 36 } },
    ]);
    const r = await runAnimation(d);
    const cam = r.cameras[0]!;
    let first: number[] | undefined;
    for (const time of [0.75, 0, 1, 0.1, 0.75]) {
      r.instance.update(time);
      cam.updateMatrixWorld();
      const resolved = resolveDoc(d);
      const frames = layerFrames(resolved, time, ease, 1080, true);
      const f = frames[1]!;
      const matrix = r.drawn[0]!.matrix();
      const expected = pos(matrix).project(cam);
      expect(f.screen.e).toBeCloseTo(expected.x * 960, 5);
      expect(f.screen.f).toBeCloseTo(expected.y * 540, 5);
      expect(hitTest(frames, resolved, f.screen.e, f.screen.f)).toBe('r');
      for (const [i, [x, y]] of ([[ -100, 50 ], [100, 50], [100, -50], [-100, -50]] as const).entries()) {
        const actual = corners(f)[i]!;
        const p = new THREE.Vector3(x, y, 0).applyMatrix4(matrix).project(cam);
        expect(actual.x).toBeCloseTo(p.x * 960, 4);
        expect(actual.y).toBeCloseTo(p.y * 540, 4);
        expect(localPoint(f, actual.x, actual.y)!.x).toBeCloseTo(x, 5);
        expect(localPoint(f, actual.x, actual.y)!.y).toBeCloseTo(y, 5);
      }
      const m = projectParent(f, 80, 40);
      expect(parentPoint(f, m.x, m.y)!.y).toBeCloseTo(40, 6);
      if (time === 0.75) {
        if (first) expect(cam.matrixWorld.elements).toEqual(first);
        first = [...cam.matrixWorld.elements];
      }
    }
  });

  it('跟踪使用本帧的父级变换、重映射、链接与运动路径，每一层合成只投影一次', async () => {
    const d = doc(lens({ target: 'r', keys: [{ t: 0, fov: 50, orbit: 25, roll: 45 }] }), [
      { type: 'group', id: 'g', name: 'G', composite: true, props: { rotY: 30, x: 40 }, remap: { keys: [{ t: 0, v: 1 }, { t: 1, v: 0 }] } },
      { type: 'group', id: 'h', name: 'H', composite: true, parent: 'g', props: { y: 60 } },
      { ...rect, parent: 'h', links: { y: { source: 'h', prop: 'y', factor: 2 } }, props: { progress: { keys: [{ t: 0, v: 0 }, { t: 1, v: 1 }] } }, path: { points: [{ x: 0, y: 0, out: { x: 80, y: 0 } }, { x: 240, y: 0, in: { x: -80, y: 0 } }] } },
    ]);
    const r = await runAnimation(d);
    const cam = r.cameras[0]!;
    expect(r.cameras).toHaveLength(3);
    expect(r.cameras.every((c) => c === cam)).toBe(true);
    const paths: Parameters<typeof targetOrigin>[3] = new Map();
    const resolved = resolveDoc(d);
    for (const time of [1, 0.25, 0, 0.25]) {
      r.instance.update(time);
      cam.updateMatrixWorld();
      const f = layerFrames(resolved, time, ease, 1080, true)[2]!;
      expect(targetOrigin(resolved, time, ease, paths)).toEqual(f.origin);
      expect(paths.size).toBe(1);
      expect(f.origin!.x).toBeCloseTo(40 + 240 * (1 - time) * Math.cos(Math.PI / 6), 4);
      expect(f.origin!.y).toBeCloseTo(180, 4);
      const center = new THREE.Vector3(f.origin!.x, f.origin!.y, f.origin!.z).project(cam);
      expect(center.x).toBeCloseTo(0, 6);
      expect(center.y).toBeCloseTo(0, 6);
      const plane = r.scene.children[0]!;
      plane.updateMatrix();
      const corner = new THREE.Vector3(960, 540, 0).applyMatrix4(plane.matrix).project(cam);
      expect(corner.x).toBeCloseTo(1, 6);
      expect(corner.y).toBeCloseTo(1, 6);
    }
  });

  it('倾斜镜头按投影后边界对齐，移动跟踪目标会使相机转向时拒绝写入', () => {
    const view = { keys: [{ t: 0, fov: 40, orbit: 26, roll: 25 }] };
    const stage = { width: 1920, height: 1080 };
    const result = alignLayers(doc(lens(view)), ['r'], 'right', 0, stage, ease);
    if ('error' in result) throw new Error(result.error);
    const frame = layerFrames(resolveDoc(result.doc), 0, ease)[0]!;
    expect(Math.max(...corners(frame).map((p) => p.x))).toBeCloseTo(960, 2);
    expect(alignLayers(doc(lens({ ...view, target: 'r' })), ['r'], 'left', 0, stage, ease)).toEqual({ error: 'cameraTarget' });
  });

  it('镜头背后的图层不误选，不产生非有限坐标', () => {
    const d = doc(lens({ keys: [{ t: 0, fov: 30, yaw: 180 }] }));
    const frames = layerFrames(resolveDoc(d), 0, ease);
    expect(frames[0]!.visible).toBe(false);
    expect(localPoint(frames[0]!, 0, 0)).toBeNull();
    expect(Number.isFinite(projectLocal(frames[0]!, 5, 10).x)).toBe(true);
  });
});
