// C117 参考片 124。按输出帧时间直接取姿态，并投影盒子八角核对实测外框。
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { frameCount } from '../../packages/engine/src/frames';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { appearAt, FOCAL, OPEN, poseAt, retreatAt } from '../../packages/templates/cornerstone-turn/src/layout';
import template from '../../packages/templates/cornerstone-turn/src/index';
import { applyPreset, defaultParams, parseManifest, sanitizeParams, type EntityOptions, type SetupContext } from '../../packages/template-sdk/src/index';

const manifest = (() => {
  const r = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/cornerstone-turn/manifest.json'), 'utf8')));
  if (!r.ok) throw new Error(`manifest invalid: ${JSON.stringify(r)}`);
  return r.manifest;
})();
const defs = manifest.params ?? [];
const defaults = defaultParams(defs, { locale: 'en' });
const win = overlayWindows(60, Number(defaults.inDuration), Number(defaults.hold), Number(defaults.outDuration));
const pose = (n: number) => poseAt(n / 60, win);
const requireEngine = createRequire(new URL('../../packages/engine/package.json', import.meta.url));
const THREE: SetupContext['THREE'] = await import(pathToFileURL(join(dirname(requireEngine.resolve('three')), 'three.module.js')).href);

describe('T-TPL-C117 棱角试块', () => {
  it('manifest 合法：默认参数能装载，叠加层；颜色是潜影盒的 17 种', () => {
    expect(manifest.id).toBe('allay.builtin.cornerstone-turn');
    for (const locale of ['zh-CN', 'en'] as const) {
      const d = defaultParams(defs, { locale });
      expect(sanitizeParams(defs, d)).toEqual(d);
    }
    const color = defs.find((d) => d.key === 'color');
    expect(color?.type === 'enum' ? color.options.length : 0).toBe(17);
  });

  it('T-TPL-C117-1 以透视投影核对上升、最大轮廓、正面及退场，帧端点在内共 258 帧', () => {
    expect(frameCount(win.duration, 60)).toBe(258);
    expect(defaults.block).toBe('minecraft:dirt');
    expect(defaults.peek).toBe(OPEN);
    expect([28, 29, 244, 245].map(n => pose(n).visible)).toEqual([false, true, true, false]);
    for (const [n, reference] of [
      [47, [250, 163, 390, 357]], [78, [232, 74, 402, 303]],
      [128, [256, 90, 388, 280]], [186, [248, 94, 396, 280]], [215, [244, 127, 400, 317]],
    ] as const) {
      const p = pose(n);
      const rotation = new THREE.Euler(p.pitch * Math.PI / 180, p.yaw * Math.PI / 180, p.roll * Math.PI / 180, 'ZXY');
      const x: number[] = [];
      const y: number[] = [];
      for (let i = 0; i < 8; i++) {
        const v = new THREE.Vector3((i & 1) - 0.5, (((i >> 1) & 1) - 0.5) * (1 + OPEN / 2), (i >> 2) - 0.5);
        v.multiplyScalar(p.width).applyEuler(rotation);
        x.push(320 + (p.x + v.x) / (1 - v.z / FOCAL));
        y.push(180 + (p.y - v.y) / (1 - v.z / FOCAL));
      }
      const edges = [Math.min(...x), Math.min(...y), Math.max(...x), Math.max(...y)];
      edges.forEach((edge, i) => expect(Math.abs(edge - reference[i]!)).toBeLessThanOrEqual(1));
    }
    expect(pose(116).yaw).toBeLessThan(90);
    expect(pose(117).yaw).toBeGreaterThan(90);
    expect(pose(235).pitch).toBeCloseTo(9.09, 2);
    expect(pose(235).yaw).toBeCloseTo(126.77, 2);
  });

  it('T-TPL-C117-2 盒盖和底座对齐，中间使用可替换的立体方块，三画幅均从下方入画', async () => {
    for (const [width, height] of [[1920, 1080], [1080, 1920], [1080, 1080]] as const) {
      const scene = new THREE.Scene();
      const shell = new THREE.Group();
      const filling = new THREE.Group();
      // 合成的两面：第一面是迎光的局部 +Z，第二面沿 X。两面不能一起提亮。
      const cube = new THREE.BufferGeometry();
      cube.setAttribute('position', new THREE.Float32BufferAttribute([
        0,0,1, 1,0,1, 1,1,1, 0,1,1, 0,0,0, 0,0,1, 0,1,1, 0,1,0,
      ], 3));
      cube.setAttribute('color', new THREE.Float32BufferAttribute(Array(24).fill(.5), 3));
      cube.setIndex([0,1,2,0,2,3,4,5,6,4,6,7]);
      cube.addGroup(0, 6, 0);
      cube.addGroup(6, 6, 0);
      filling.add(new THREE.Mesh(cube, new THREE.MeshBasicMaterial()));
      const keyLight = new THREE.Vector3();
      const tint = new THREE.Vector3(1,1,1);
      shell.add(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.ShaderMaterial({
        uniforms: { light0: { value: keyLight }, tint: { value: tint } },
      })));
      const cues: number[] = [];
      const instance = await template.setup({
        THREE, scene, params: defaults, stage: { width, height, fps: 60 },
        createStageCamera: ({ fov }: Parameters<SetupContext['createStageCamera']>[0]) =>
          new THREE.PerspectiveCamera(fov, width / height),
        setCamera(camera: InstanceType<typeof THREE.PerspectiveCamera>) {
          expect(height / (2 * Math.tan(camera.fov * Math.PI / 360))).toBeCloseTo(3 * FOCAL, 5);
        },
        post: () => ({ enabled: true }),
        audio: { cue: (_: string, t: number) => cues.push(t * 60) },
        resources: {
          entity(id: string, opts: EntityOptions) {
            expect(id).toBe('minecraft:shulker_box');
            expect(opts.pose?.controls?.open).toBe(OPEN);
            expect(opts.pose?.parts?.lid?.y).toBeCloseTo(-270 * OPEN);
            return { object: shell };
          },
          block(id: string) {
            expect(id).toBe('minecraft:dirt');
            return { single: () => filling };
          },
        },
      } as unknown as SetupContext);
      expect(cues.map(Math.round)).toEqual([46, 235]);
      expect(filling.parent).toBe(shell.parent);
      expect(filling.rotation.y).toBeCloseTo(Math.PI / 2);
      expect(filling.scale.x).toBeCloseTo(.85);
      const lighting = cube.getAttribute('color');
      for (let i = 0; i < 8; i++) {
        expect(lighting.getX(i)).toBeCloseTo(i < 4 ? .81 : .5, 6);
        expect(lighting.getZ(i)).toBeCloseTo(i < 4 ? .865 : .5, 6);
      }
      expect(tint.toArray()).toEqual([1.165, .801, 1.31]);
      expect(shell.position.y).toBeCloseTo(-0.6875);
      const group = scene.children[0]!;
      instance.update(29 / 60);
      expect(group.position.y).toBeLessThan(-height / 2);
      instance.update(78 / 60);
      expect(group.scale.x).toBeCloseTo(118.43 * 3, 3);
      expect(group.rotation.order).toBe('ZXY');
      const lightAt78 = keyLight.clone();
      for (const f of [117, 180, 235, 78]) {
        instance.update(f / 60);
        const local = keyLight.clone().applyQuaternion(group.quaternion.clone().invert());
        expect(local.distanceTo(new THREE.Vector3(-.719, .65, 1))).toBeLessThan(1e-9);
      }
      expect(keyLight.distanceTo(lightAt78)).toBeLessThan(1e-9);
      instance.update(245 / 60);
      expect(group.visible).toBe(false);
      instance.dispose?.();
      expect(scene.children).toHaveLength(0);
    }
  });

  it('T-TPL-C117-3 原色和染色共 17 种，合盖预设开度为零', () => {
    const presets = manifest.presets ?? [];
    expect(presets.map(x => x.key)).toEqual(['standard', 'closed']);
    const keys = new Set(defs.map(x => x.key));
    for (const x of presets) for (const k of Object.keys(x.params)) expect(keys.has(k)).toBe(true);
    expect(applyPreset(defs, presets[1]!, { locale: 'en' }).peek).toBe(0);
    expect(appearAt(win)).toBeCloseTo(46 / 60, 9);
    expect(retreatAt(win)).toBeCloseTo(235 / 60, 9);
  });

  it('T-TPL-C117-4 事件前后乱序可复现，极端时长的首末快门透明', () => {
    const frames = [28, 29, 30, 77, 78, 79, 243, 244, 245];
    const first = frames.map(pose);
    pose(141);
    expect(frames.map(pose)).toEqual(first);
    for (const fps of [24, 30, 60]) {
      for (const [i, h, o] of [[0.2, 0.2, 0.2], [4, 12, 4]] as const) {
        const w = overlayWindows(fps, i, h, o);
        for (const t of [0, 0.5 / fps, w.duration - 0.5 / fps, w.duration]) expect(poseAt(t, w).visible).toBe(false);
      }
    }
  });
});
