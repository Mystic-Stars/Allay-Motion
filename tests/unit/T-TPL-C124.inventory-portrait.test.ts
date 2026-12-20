import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { expect, it, vi } from 'vitest';
import { frameCount, frameTime, subframeTimes } from '../../packages/engine/src/frames';
import { computeStage, createStageCamera } from '../../packages/engine/src/stage';
import {
  applyPreset, defaultParams, TemplateManifestSchema, type ItemHandle, type PlayerPose, type SetupContext,
} from '../../packages/template-sdk/src/index';
import { refDurations, refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import template from '../../packages/templates/inventory-portrait/src/index';
import { CUES, inspect, portrait, SEG } from '../../packages/templates/inventory-portrait/src/layout';

const manifest=TemplateManifestSchema.parse(JSON.parse(readFileSync(new URL('../../packages/templates/inventory-portrait/manifest.json',import.meta.url),'utf8')));
const defaults = defaultParams(manifest.params!, { locale: 'en' });

it('T-TPL-C124-1 镜头后拉，台面近边和远边单独定位',()=>{
  expect([15,31,62,155,274,376].map(f=>inspect(f).width)).toEqual([490,398,343,296,282,356]);
  expect(inspect(233)).toMatchObject({top:26,rear:247,arm:71});
});
it('T-TPL-C124-2 双臂前举，只有单件立体展品，落点随浮动变化',()=>{
  expect([35,90,150,220].map(f=>inspect(f).arm)).toEqual([7,34,62,71]);
  expect(inspect(240).bottom).toBeLessThan(inspect(125).bottom);
  expect(inspect(340).bottom).toBeGreaterThan(inspect(240).bottom);
});
it('T-TPL-C124-3 放大展品时保持工作台和人物构图',()=>{
  const [a,b]=manifest.presets!.map(p=>applyPreset(manifest.params!,p,{locale:'en'}));
  expect(a).toEqual(defaults);
  expect(a).toMatchObject({table:'minecraft:crafting_table',held:'minecraft:netherite_sword',enchanted:true});
  expect(b).toEqual({...a,zoom:2.4});
  const {blade,...base}=inspect(233);
  const {blade:large,...rest}=inspect(233,2.4);
  expect(large/blade).toBeCloseTo(4/3);
  expect(rest).toEqual(base);
});
it('T-TPL-C124-4 初末溶解与分段重映射可逆',()=>{
  expect([0,2,3,21,368,378,379,388].map(f=>Number(inspect(f).dissolve.toFixed(6)))).toEqual([0,0,.04,1,1,.08,0,0]);
  expect([9,24,368,375].map(f=>Number(inspect(f).cave.toFixed(6)))).toEqual([0,1,.82,0]);
  const win=overlayWindows(30,.48,5,.5);
  for(const event of [...CUES,60,194,365,375,379])for(const f of [event-1,event,event+1]) {
    expect(refFrameAt(timeAtRef(f,win,SEG),win,SEG)).toBeCloseTo(f,9);
  }
});

it('T-TPL-C124-5 默认时长含首末采样，f0–f388 逐帧对时', () => {
  expect(SEG).toEqual({ inStart: 1, inEnd: 60, outStart: 365, outEnd: 387 });
  expect(manifest.defaultOutput!.fps).toBe(60);
  expect(defaults).toMatchObject({ inDuration: 60 / 60, hold: 305 / 60, outDuration: 23 / 60 });
  expect(defaults).toMatchObject(refDurations(SEG));
  const win = overlayWindows(60, Number(defaults.inDuration), Number(defaults.hold), Number(defaults.outDuration));
  expect(frameCount(win.duration, 60)).toBe(389);
  for (let f = 0; f <= 388; f++) {
    const t = frameTime(f, 60, win.duration);
    expect(timeAtRef(f, win, SEG)).toBeCloseTo(t, 12);
    expect(refFrameAt(t, win, SEG)).toBeCloseTo(f, 9);
  }
});

it('T-TPL-C124-6 首末帧及快门子帧全隐藏，回拖还原台面透视、展品与人物姿态', async () => {
  // 只替换资源句柄。用引擎相机把三维模型投回 640×360 参考坐标。
  const { resolve } = createRequire(new URL('../../packages/engine/package.json', import.meta.url));
  const THREE = await import(new URL('./three.module.js', pathToFileURL(resolve('three'))).href) as SetupContext['THREE'];
  const scene = new THREE.Scene();
  const grade = { enabled: true };
  const post = vi.fn<SetupContext['post']>(() => grade);
  const stage = computeStage({ width: 640, height: 360, fps: 60 });
  const actor = new THREE.Group(), table = new THREE.Group(), exhibit = new THREE.Group();
  const single = vi.fn<ItemHandle['single']>(() => exhibit);
  const cue = vi.fn<SetupContext['audio']['cue']>();
  let camera: SetupContext['camera'] = new THREE.Camera();
  let pose: PlayerPose = {};
  const instance = await template.setup({
    THREE, scene, stage, params: defaults, audio: { cue }, post,
    createStageCamera: ({ fov }: { fov: number }) => createStageCamera(stage, fov),
    setCamera(value: SetupContext['camera']) { camera = value; },
    resources: {
      player: async () => ({ object: actor, setPose(value: PlayerPose) { pose = value; } }),
      block: async () => ({ single: () => table }),
      item: async () => ({ single }),
    },
  } as unknown as SetupContext);
  try {
    expect(frameCount(instance.duration, 60)).toBe(389);
    expect(instance.duration).toBeCloseTo(388 / 60, 12);
    expect(instance.cutTime).toBeNull();
    expect(single).toHaveBeenCalledExactlyOnceWith({ view: 'model', glint: true });
    expect(cue.mock.calls.map(([, t]) => t * 60)).toEqual([expect.closeTo(5, 9), expect.closeTo(370, 9)]);
    expect(post).toHaveBeenCalledTimes(1);
    expect(scene.children).toHaveLength(1);
    const root = scene.children[0]!;
    const at = (f: number) => {
      instance.update(frameTime(f, 60, instance.duration));
      scene.updateMatrixWorld(true);
      camera.updateMatrixWorld(true);
      return { pose, models: [actor, table, exhibit].map(model => model.matrixWorld.toArray()) };
    };
    for (const f of [0, 388]) {
      at(194);
      const t = frameTime(f, 60, instance.duration);
      for (const sample of [t, ...subframeTimes(t, 8, 360, 60, instance.duration)]) {
        instance.update(sample);
        expect(root.visible).toBe(false);
      }
    }
    const layers = root.children.flatMap(node => {
      if (!(node instanceof THREE.Mesh) || !(node.material instanceof THREE.ShaderMaterial)) return [];
      const uniforms: Record<string, { value: unknown }> = node.material.uniforms;
      return [{ node, uniforms }];
    });
    const wall = layers.find(layer => layer.uniforms.cave)!;
    const mask = layers.find(layer => layer.uniforms.amount)!;
    // 洞壁与尘光 f375 消失，展品和台面仍保留到 f378。倒拖时两层分别恢复。
    for (let f = 388; f >= 0; f--) {
      at(f);
      const { cave, dissolve } = inspect(f);
      expect(root.visible, `f${f}`).toBe(f >= 3 && f <= 378);
      expect(wall.node.visible, `f${f}`).toBe(cave > 0);
      expect(wall.uniforms.frame!.value).toBe(f);
      expect(wall.uniforms.cave!.value).toBe(cave);
      expect(wall.uniforms.wall!.value).toBe(inspect(f).wall);
      expect(grade.enabled).toBe(root.visible);
      expect(post.mock.calls[0]![1]!.exposure!.value).toBe(inspect(f).exposure);
      expect(mask.node.visible, `f${f}`).toBe(dissolve < 1);
      expect(mask.uniforms.amount!.value).toBe(dissolve);
    }
    for (const f of [2, 3, 378, 379]) {
      for (const t of subframeTimes(f / 60, 8, 360, 60, instance.duration)) {
        instance.update(t);
        expect(root.visible).toBe(f === 3 || f === 378);
        expect(grade.enabled).toBe(root.visible);
      }
    }
    at(370.25);
    expect(wall.uniforms.frame!.value).toBeCloseTo(370.25, 9);
    expect(mask.node.visible).toBe(true);
    expect(mask.uniforms.amount!.value).toBeCloseTo(inspect(370.25).dissolve, 9);
    const project = (x: number, z: number) => table.localToWorld(new THREE.Vector3(x, .5, z)).project(camera);
    for (const [f, width, rear] of [[97, 320, 256], [194, 288, 248], [291, 283, 247], [376, 356, 267]] as const) {
      const shot = at(f);
      expect(root.visible).toBe(true);
      expect(shot.pose.parts?.rightArm?.x).toBeLessThan(0);
      expect(shot.pose.parts?.leftArm?.x).toBe(shot.pose.parts?.rightArm?.x);
      expect((project(-.5, .5).x - project(-.5, -.5).x) * 320).toBeCloseTo(width, 0);
      expect((1 - project(.5, 0).y) * 180).toBeCloseTo(rear, 0);
      const actorPose = portrait(f, 1250);
      expect(shot.pose.headPitch).toBe(actorPose.pitch);
      expect(shot.pose.parts?.leftArm?.z).toBe(-actorPose.spread);
      const pitch = actorPose.pitch * Math.PI / 180;
      const crown = new THREE.Vector3(0, 24.016 + 8 * Math.cos(pitch) + 4 * Math.sin(pitch),
        8 * Math.sin(pitch) - 4 * Math.cos(pitch)).multiplyScalar(.9375 / 16);
      expect((1 - actor.localToWorld(crown).project(camera).y) * 180).toBeCloseTo(inspect(f).top, 6);
      const center = exhibit.getWorldPosition(new THREE.Vector3()).project(camera);
      expect((center.x + 1) * 320).toBeCloseTo(318, 0);
      expect((1 - center.y) * 180).toBeLessThan(rear);
      at(388);
      expect(at(f)).toEqual(shot);
    }
  } finally {
    instance.dispose?.();
  }
});

it('T-TPL-C124-7 先显亮面和右侧洞壁，退场先去洞壁后去主体', () => {
  expect(defaults.lighting).toBe(1);
  expect([2, 3, 8, 15, 19, 370, 374, 378, 379].map(f => +inspect(f).exposure.toFixed(3)))
    .toEqual([0, .22, .70, .96, 1, 1, .74, .23, 0]);
  expect([9, 12, 15, 18, 30, 365, 370, 372, 375].map(f => +inspect(f).wall.toFixed(3)))
    .toEqual([0, .285, .585, .79, 1, .95, .635, .43, 0]);
  for (let i = 1; i <= 388; i++) {
    const { exposure, wall } = inspect(i);
    expect(exposure).toBeGreaterThanOrEqual(0);
    expect(exposure).toBeLessThanOrEqual(1);
    expect(wall).toBeGreaterThanOrEqual(0);
    expect(wall).toBeLessThanOrEqual(1);
    if (i <= 30) expect(wall).toBeGreaterThanOrEqual(inspect(i - 1).wall);
    if (i >= 365) expect(wall).toBeLessThanOrEqual(inspect(i - 1).wall);
  }
});
