// T-ANIM-165 镜头的慢速手持漂移：位置和角度缓慢游走，只由时间和种子决定；没开漂移的镜头和以前逐位相同
import { describe, expect, it } from 'vitest';
import { removeCameraKey, setCameraPose } from '../../apps/desktop/src/shared/animation/camera-edit';
import { cameraPoseAt, cameraViewAt, type CameraView } from '../../apps/desktop/src/shared/animation/camera-math';
import { draftTemplateCode } from '../../apps/desktop/src/shared/animation/compile';
import { resolveDoc } from '../../apps/desktop/src/shared/animation/resolve';
import { AnimationDocSchema, CameraSchema, DOC_PARAM, newAnimationDoc, type CameraMotion, type Perspective } from '../../apps/desktop/src/shared/animation/schema';
import { runAnimation } from './helpers/anim-runtime';

const lens = (motion: object = {}) => CameraSchema.parse({ type: 'perspective', fov: 50, motion: { keys: [{ t: 0, fov: 50 }], ...motion } }) as Perspective & { motion: CameraMotion };
const view = (camera: Perspective & { motion: CameraMotion }, t: number): CameraView => cameraViewAt(camera, t, 1080, 0, 0, 0, {});
const drift = { amount: 10, angle: 1, speed: 0.3, seed: 7 };
const POSE = ['x', 'y', 'z', 'pitch', 'yaw', 'roll'] as const;
const pose = (c: { x: number; y: number; z: number; pitch: number; yaw: number; roll: number }) => POSE.map((k) => c[k]);

describe('T-ANIM-165 慢速手持漂移', () => {
  it('原来的快抖一位不变，漂移和它可以叠加', () => {
    // 加漂移之前的代码算出来的数
    const old = lens({ curve: 'hermite', shake: 20, target: 'a', keys: [{ t: 0, pitch: 1, yaw: 2, roll: 3, fov: 50 }, { t: 1, x: 100, y: 5, z: -30, pitch: 4, yaw: 9, orbit: 40, fov: 40, aim: 0.5 }, { t: 3, x: 10, y: 50, z: 30, pitch: 4, yaw: 9, orbit: 10, fov: 60 }] });
    expect(old.motion).not.toHaveProperty('drift');
    expect(pose(cameraViewAt(old, 0.25, 1080, 50, 60, 70, {}))).toEqual([266.39288584418335, -17.63299962715168, 1130.332963165227, 0.08279749250246324, 0.256307021626257, 0.03763366199612773]);
    expect(pose(cameraViewAt(old, 1.7, 1080, 50, 60, 70, {}))).toEqual([705.5674897144727, 10.917671968357219, 931.1099845302621, 0.09942241565430664, 0.7982082858397639, -0.005161811262773229]);
    // 幅度都是 0 时也不动画面
    expect(view(lens({ shake: 6, drift: { amount: 0, angle: 0 } }), 0.4)).toEqual(view(lens({ shake: 6 }), 0.4));
  });

  it('位置和角度都动，不超过幅度，慢而连续；同一个种子怎么取都一样，换种子就换一条路', () => {
    const camera = lens({ drift });
    const still = view(lens(), 0);
    const times = Array.from({ length: 60 * 60 }, (_, i) => i / 60);
    const run = times.map((t) => pose(view(camera, t)).map((v, k) => v - still[POSE[k]!]));
    const limit = [10, 10, 6, Math.PI / 180, Math.PI / 180, Math.PI / 360];
    for (const [k, max] of limit.entries()) {
      const track = run.map((r) => r[k]!);
      const peak = Math.max(...track.map(Math.abs));
      expect(peak, POSE[k]).toBeLessThanOrEqual(max);
      expect(peak, POSE[k]).toBeGreaterThan(max * 0.4);
      // 0.3 赫兹：一帧最多走幅度的一小部分，方向每秒换不到两次
      expect(Math.max(...track.slice(1).map((v, i) => Math.abs(v - track[i]!))), POSE[k]).toBeLessThan(max * 0.06);
      const turns = track.filter((v, i) => i > 1 && (v - track[i - 1]!) * (track[i - 1]! - track[i - 2]!) < 0).length;
      expect(turns / 60, POSE[k]).toBeGreaterThan(0.2);
      expect(turns / 60, POSE[k]).toBeLessThan(2);
    }
    const again = lens({ drift });
    for (const i of [2000, 3, 555, 3599]) expect(pose(view(again, times[i]!)).map((v, k) => v - still[POSE[k]!])).toEqual(run[i]);
    expect(view(lens({ drift: { ...drift, seed: 8 } }), 1)).not.toEqual(view(camera, 1));
    // 快一倍就是把时间走快一倍
    expect(view(lens({ drift: { ...drift, speed: 0.6 } }), 2).x).toBeCloseTo(view(camera, 4).x, 9);
  });

  it('起止之外不动，淡入淡出从零平滑起落', () => {
    const camera = lens({ drift: { ...drift, from: 1, to: 9, fadeIn: 2, fadeOut: 2 } });
    const full = lens({ drift });
    const still = view(lens(), 0);
    for (const t of [0, 1, 9, 12]) expect(view(camera, t)).toEqual(still);
    for (const t of [3, 5, 7]) expect(view(camera, t)).toEqual(view(full, t));
    expect(view(camera, 2).yaw).toBeCloseTo(view(full, 2).yaw / 2, 12);
    expect(view(camera, 8).yaw).toBeCloseTo(view(full, 8).yaw / 2, 12);
    // 刚开始、快结束的那一帧几乎不动，看不出跳
    for (const t of [1 + 1 / 60, 9 - 1 / 60]) expect(Math.abs(view(camera, t).x - still.x)).toBeLessThan(0.01);
    expect(() => lens({ drift: { fadeOut: 1 } })).toThrow(/needs to/);
    expect(() => lens({ drift: { from: 3, to: 2 } })).toThrow(/later than from/);
  });

  it('强度打在镜头关键帧上，没写的键是满的；没有漂移时强度不起作用', () => {
    let camera = lens({ drift });
    camera = setCameraPose(camera, 0, { drift: 0 }) as typeof camera;
    camera = setCameraPose(camera, 4, { drift: 1 }) as typeof camera;
    expect(camera.motion.keys.map((k) => k.drift)).toEqual([0, 1]);
    expect(cameraPoseAt(camera.motion, 1, {}).drift).toBe(0.25);
    expect(view(camera, 2).yaw).toBeCloseTo(view(lens({ drift }), 2).yaw / 2, 12);
    expect(view(camera, 4).yaw).toBe(view(lens({ drift }), 4).yaw);
    expect(cameraPoseAt(lens({ keys: [{ t: 0, fov: 50 }, { t: 2, fov: 50, drift: 0 }] }).motion, 1, {}).drift).toBe(0.5);
    // 复用同一个结果对象时不留上一个镜头的强度
    expect(cameraPoseAt(lens().motion, 0, { drift: 0.5 })).not.toHaveProperty('drift');
    const { drift: _, ...off } = camera.motion;
    expect(pose(view({ ...camera, motion: off }, 2))).toEqual(pose(view(lens(), 2)));
    expect(removeCameraKey(lens({ drift }), 0)).toEqual({ type: 'perspective', fov: 50 });
  });

  it('转过身以后仍沿镜头自己的左右漂', () => {
    const still = view(lens(), 0);
    const side = view(lens({ keys: [{ t: 0, fov: 50, yaw: 90 }], drift: { ...drift, angle: 0 } }), 1.3);
    expect(side.z - still.z).toBeCloseTo(-view(lens({ drift: { ...drift, angle: 0 } }), 1.3).x, 9);
  });

  it('正式模板、预览模板、场景自己的镜头和编辑器算的一样，时长参数一起伸缩起止', async () => {
    const camera = lens({ drift: { ...drift, from: 0.5, to: 4, fadeIn: 1, fadeOut: 1 } });
    const layers = [
      { id: 's', name: 's', type: 'group', composite: true, scene3d: true, camera, props: {} },
      { id: 'b', name: 'b', type: 'block', block: 'minecraft:stone', parent: 's', props: {} },
    ];
    const d = AnimationDocSchema.parse({ ...newAnimationDoc('Drift', 'Test'), duration: { $param: 'length' }, params: [{ key: 'length', label: '时长', type: 'duration', default: 4, min: 1, max: 8 }], camera, layers });
    const stretched = resolveDoc(d, { length: 8 }).camera as Perspective;
    expect(stretched.motion!.drift).toMatchObject({ from: 1, to: 8, fadeIn: 2, fadeOut: 2, speed: 0.3 });
    for (const r of [await runAnimation(d, { length: 8 }), await runAnimation(d, { length: 8, [DOC_PARAM]: JSON.stringify(d) }, draftTemplateCode())]) {
      for (const t of [6.5, 1.5, 3]) {
        r.instance.update(t);
        const want = view(stretched as typeof camera, t);
        expect(r.cameras).toHaveLength(2);
        for (const cam of r.cameras) {
          expect(cam.position.toArray()).toEqual([want.x, want.y, want.z]);
          expect([cam.rotation.x, cam.rotation.y, cam.rotation.z]).toEqual([want.pitch, want.yaw, want.roll]);
        }
      }
    }
  });
});
