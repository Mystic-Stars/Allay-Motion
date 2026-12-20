import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import type { SetupContext } from '../../packages/template-sdk/src/index';
import { frameCount } from '../../packages/engine/src/frames';
import template from '../../packages/templates/podium-rollcall/src/index';
import { expect, it } from 'vitest';
import { applyPreset, TemplateManifestSchema } from '../../packages/template-sdk/src/index';
import { refDurations, refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { corners, CUES, member, SEG, shot, titleLetter } from '../../packages/templates/podium-rollcall/src/layout';

const manifest = TemplateManifestSchema.parse(JSON.parse(readFileSync(
  new URL('../../packages/templates/podium-rollcall/manifest.json', import.meta.url), 'utf8',
)));
const [standard, alternate] = manifest.presets!.map(p => applyPreset(manifest.params!, p, { locale: 'en' }));

it('T-TPL-C111-1 五个头部随镜头推近和回拉，抬高中心不移动两翼', () => {
  const members = Array.from({ length: 5 }, (_, i) => member(110, i));
  expect(members.map(m => m.x)).toEqual([109, 211, 313, 426, 520]);
  expect(members.map(m => m.top)).toEqual([140, 117, 94, 115, 148]);
  expect(members[2]).toMatchObject({ height: 317, z: 166 });
  expect([5, 25, 40, 110, 160, 180, 197].map(f => member(f, 2).top)).toEqual([122, 105, 99, 94, 96, 104.4, 126]);
  for (const i of [0, 4]) expect(member(110, i, 78)).toEqual(members[i]);
  expect(member(110, 2, 78).top).toBe(71);
  expect(member(110, 1, 78).top).toBe(105.5);
});

it('T-TPL-C111-2 字幕、显色和烟幕各自跟随原片帧号', () => {
  expect([1, 2, 3, 4].map(f => shot(f).opacity)).toEqual([.238, .493, .743, 1]);
  expect([29, 50, 55, 60, 110, 160, 181].map(f => Math.round(shot(f).color * 1000))).toEqual([0, 290, 615, 846, 1000, 606, 0]);
  expect(titleLetter(10, 0)).toEqual({ scale: 1.07, y: 77 });
  expect(titleLetter(30, 6).scale).toBe(0);
  expect(titleLetter(31, 6).scale).toBeGreaterThan(0);
  expect(titleLetter(40, 6).scale).toBe(1.07);
  expect(corners(25).border).toBeCloseTo(.47);
  expect([49, 55, 60, 70, 110, 150, 160, 164].map(f => shot(f).barTop)).toEqual([358, 344, 329, 316, 306, 317, 345, 358]);
  expect([200, 201, 202].map(f => Math.round(shot(f).light * 100))).toEqual([42, 2, 0]);
  const before = shot(192);
  expect(shot(193).smoke).toBe(before.smoke);
  expect(shot(223).smoke).toBeGreaterThan(.98);
  expect(shot(192)).toEqual(before);
});

it('T-TPL-C111-3 高低分明只改 rise，五个皮肤和姓名独立可换', () => {
  expect(standard).toMatchObject({ rise: 55, count: '5/5', teamNo: '???', sparks: true, title: 'VICTORY' });
  for (let i = 1; i <= 5; i++) {
    expect(standard![`skin${i}`]).toEqual({ source: 'default', model: 'wide' });
    expect(standard![`name${i}`]).toEqual(expect.any(String));
  }
  expect(alternate).toEqual({ ...standard, rise: 78 });
  expect(CUES).toEqual([7, 39, 72, 190]);
});

it('T-TPL-C111-4 首尾均计帧，调时后事件前后仍可回取', () => {
  const durations = refDurations(SEG);
  expect(standard).toMatchObject(durations);
  const { inDuration, hold, outDuration } = durations;
  const normal = overlayWindows(60, inDuration, hold, outDuration);
  expect(frameCount(normal.duration, 60)).toBe(225);
  for (const f of [1, ...CUES, SEG.outEnd]) expect(refFrameAt(f / 60, normal, SEG)).toBeCloseTo(f, 8);
  const adjusted = overlayWindows(30, 1.2, 3.6, .5);
  for (const event of [...CUES, 49, 55, 110, 160, 201]) {
    for (const f of [event - 1, event, event + 1]) {
      expect(refFrameAt(timeAtRef(f, adjusted, SEG), adjusted, SEG)).toBeCloseTo(f, 8);
    }
  }
});

it('T-TPL-C111-5 三画幅从公开入口回取同帧，模型和提示音与原片对时', async () => {
  const resolve = createRequire(new URL('../../packages/engine/package.json', import.meta.url)).resolve;
  const THREE = await import(pathToFileURL(resolve('three')).href) as SetupContext['THREE'];
  for (const [width, height] of [[1920, 1080], [1080, 1920], [1080, 1080]] as const) {
    const scene = new THREE.Scene();
    const models: InstanceType<typeof THREE.Group>[] = [];
    const cues: number[] = [];
    const post = { enabled: true };
    const instance = await template.setup({
      THREE, scene, params: standard, stage: { width, height, fps: 60, aspect: width / height, pixelScale: 1 },
      resources: {
        player(skin: unknown) {
          expect(skin).toBeNull();
          const object = new THREE.Group();
          models.push(object);
          return { object, setPose() {} };
        },
      },
      post: () => post,
      clip: () => ({ enabled: true, setRect() {} }),
      random: () => ({ range: (a: number, b: number) => (a + b) / 2 }),
      audio: { cue: (_id: string, t: number) => cues.push(Math.round(t * 60)) },
      text: {
        create: () => ({ object: new THREE.Group(), width: 20, height: 8, setOpacity() {} }),
        rasterize: () => ({ width: 2, height: 2, data: new Uint8Array([1, 0, 1, 1]) }),
      },
    } as unknown as SetupContext);
    expect(cues).toEqual(CUES);
    expect(frameCount(instance.duration, 60)).toBe(225);
    const root = scene.children[0]!;
    instance.update(0);
    expect(root.visible).toBe(false);
    expect(models).toHaveLength(5);
    for (const f of [54, 55, 56, 110, 160, 201, 55]) {
      instance.update(f / 60);
      expect(root.visible).toBe(true);
      const center = models[2]!;
      const at = member(f, 2);
      expect(center.position.x).toBeCloseTo(at.x - 320, 8);
      expect(center.position.y).toBeCloseTo(180 - at.base, 8);
      expect(center.scale.y * 1.875).toBeCloseTo(at.height, 8);
      for (const [i, model] of models.entries()) {
        const pose = member(f, i);
        expect(model.scale.x / model.scale.y).toBeCloseTo(pose.width, 10);
        expect(model.position.z).toBe(pose.z);
      }
    }
    instance.update(instance.duration);
    expect(root.visible).toBe(false);
    expect(post.enabled).toBe(false);
    instance.dispose?.();
  }
});

it('T-TPL-C111-6 两翼向内收肩，右二侧头，片尾重复帧不推进烟边', () => {
  const lineup = Array.from({ length: 5 }, (_, i) => member(110, i));
  expect(lineup.map(m => m.bodyYaw)).toEqual([-19, -9, 0, 13, 21]);
  expect(lineup.map(m => m.width)).toEqual([.87, .94, 1, .91, .89]);
  expect(lineup[3]!.yaw).toBeLessThan(-17);
  expect(standard!.stageLights).toBe(true);
  for (const f of [192, 196, 199, 204]) {
    expect(shot(f).mistAge).toBe(shot(f + 1).mistAge);
    expect(shot(f - 1).mistAge).toBeLessThan(shot(f).mistAge);
  }
  expect(shot(191).camera).toBe(12);
  expect(titleLetter(shot(199).camera, 0).scale).toBe(0);
});
