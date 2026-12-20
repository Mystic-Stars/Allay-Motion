import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { expect, it } from 'vitest';
import { frameCount } from '../../packages/engine/src/frames';
import { applyPreset, defaultParams, sanitizeParams, TemplateManifestSchema, type SetupContext } from '../../packages/template-sdk/src/index';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { refDurations, refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import template from '../../packages/templates/side-entry-roster/src/index';
import { CUES, SEG, pose, portraitTone, teamX, TITLE_CENTER } from '../../packages/templates/side-entry-roster/src/layout';

const manifest = TemplateManifestSchema.parse(JSON.parse(readFileSync(
  new URL('../../packages/templates/side-entry-roster/manifest.json', import.meta.url), 'utf8',
)));
const defs = manifest.params!;
const defaults = defaultParams(defs, { locale: 'en' });
const resolve = createRequire(new URL('../../packages/engine/package.json', import.meta.url)).resolve;
const THREE = await import(new URL('./three.module.js', pathToFileURL(resolve('three'))).href) as SetupContext['THREE'];

it('T-TPL-C321-1 原片 102 的三次过中线与首尾不同队距，反向不镜像格位', () => {
  expect(teamX(1, false, 12) - teamX(0, false, 12)).toBeCloseTo(506.667, 2);
  expect(teamX(3, false, 12) - teamX(2, false, 12)).toBeCloseTo(493.333, 2);
  for (const [frame, index, center] of [[25, 0, 240.25], [46, 1, 375.45], [76, 2, 321.22], [120, 3, 506.73]] as const) {
    expect(320 + teamX(index, false, 12) + pose(frame).x).toBeCloseTo(center, 0);
    expect(pose(frame, true, 20).x).toBe(-pose(frame, false, 20).x);
    expect(pose(frame, true, 20).step).toBeCloseTo(121.333, 2);
  }
  expect(pose(235).x).toBe(0);
  expect(pose(46.2, false, 12, 46).x).toBe(pose(46).x);
});

it('T-TPL-C321-2 新人在旧头像上长大，音效帧交接，过冲与回缩分开', () => {
  expect([200, 201, 210, 211, 212, 213].map(f => pose(f).diameter)).toEqual([0, 1.1, 35.5, 48.5, 55.5, 61.7]);
  expect([211, 212, 213].map(f => pose(f).joined)).toEqual([false, true, true]);
  expect([215, 216, 217].map(f => pose(f).diameter)).toEqual([69, 70, 69]);
  expect(pose(226).diameter).toBeLessThan(pose(225).diameter);
  expect(pose(226).diameter).toBeLessThan(pose(227).diameter);
  expect(pose(245).diameter).toBe(55.5);
});

it('T-TPL-C321-3 两种语言与预设回读，328 帧包括两个端点', () => {
  for (const locale of ['zh-CN', 'en'] as const) {
    const [normal, alternate] = manifest.presets!.map(p => applyPreset(defs, p, { locale }));
    expect(normal).toMatchObject({
      ...refDurations(SEG), team: 'Team Main', prefix: 'Team', background: true, backgroundColor: '#C4C4C4',
      font: { family: 'minecraft:default' },
    });
    expect(alternate).toMatchObject({ side: 'right', gap: 20 });
    for (const p of [normal, alternate]) {
      expect(sanitizeParams(defs, JSON.parse(JSON.stringify(p)), { locale })).toEqual(p);
    }
  }
  const win = overlayWindows(60, Number(defaults.inDuration), Number(defaults.hold), Number(defaults.outDuration));
  expect(frameCount(win.duration, 60)).toBe(328);
  for (let n = 1; n <= 326; n++) expect(refFrameAt(n / 60, win, SEG)).toBeCloseTo(n, 8);
  const changed = overlayWindows(30, 0.25, 7, 0.9);
  for (const f of [...CUES, SEG.inEnd, SEG.outStart]) {
    expect(refFrameAt(timeAtRef(f, changed, SEG), changed, SEG)).toBeCloseTo(f);
  }
});

it('T-TPL-C321-4 正常装载三画幅，检查实体交接、弧形揭幕与整排下落，跳帧复原', async () => {
  for (const [width, height] of [[1920, 1080], [1080, 1920], [1080, 1080]] as const) {
    const scene = new THREE.Scene();
    const heads: InstanceType<typeof THREE.Group>[] = [];
    const cues: number[] = [];
    const titles: string[] = [];
    const instance = await template.setup({
      THREE, scene, params: defaults,
      stage: { width, height, aspect: width / height, fps: 60, pixelScale: 1 },
      setCamera: (camera: InstanceType<typeof THREE.Camera>) => { expect(camera).toBeInstanceOf(THREE.OrthographicCamera); },
      audio: { cue: (_sound: string, at: number) => cues.push(Math.round(at * 60)) },
      resources: {
        entity: (id: string, options: { skin: unknown }) => {
          expect(id).toBe('minecraft:player_head');
          expect(options.skin).toBeNull();
          const object = new THREE.Group();
          heads.push(object);
          return Promise.resolve({ object });
        },
      },
      text: {
        create: ({ text }: { text: string }) => {
          titles.push(text);
          return { object: new THREE.Group(), width: 136 };
        },
      },
    } as unknown as SetupContext);
    expect(frameCount(instance.duration, 60)).toBe(328);
    expect(instance.cutTime).toBeNull();
    expect(cues).toEqual([11, 212, 297]);
    expect(titles).toContain('Team Main');
    expect(heads).toHaveLength(21);
    const previous = heads[14]!.parent!;
    const newcomer = heads[20]!.parent!;
    const root = scene.children[0]!;
    const strip = newcomer.parent!.parent!;
    function state(n: number) {
      instance.update(n / 60);
      return [previous.visible, newcomer.visible, newcomer.scale.x, strip.position.y];
    }
    for (const n of [0, 2, 299, 327]) {
      state(n);
      expect(root.visible).toBe(false);
    }
    for (const n of [3, 23, 286, 298]) {
      state(n);
      expect(root.visible).toBe(true);
    }
    expect(state(200)).toEqual([true, false, 0, 180]);
    expect(state(211).slice(0, 2)).toEqual([true, true]);
    const joined = state(212);
    expect(joined).toEqual([false, true, 1, 180]);
    expect(state(216)[2]).toBeCloseTo(70 / 55.5);
    expect(state(295)[3]).toBeCloseTo(180 - 123 * height / (360 * root.scale.x));
    expect(state(212)).toEqual(joined);
    instance.dispose?.();
  }
  expect(pose(2).top).toBeGreaterThan(360);
  expect(pose(3).top).toBeCloseTo(358.9);
  expect(pose(8).top).toBeCloseTo(239.3);
  expect(pose(22).top + pose(22).curve).toBeGreaterThan(0);
  expect(pose(23).top + pose(23).curve).toBeLessThan(0);
  expect(pose(297).fall).toBeCloseTo(243.5);
});

it('T-TPL-C321-5 第三席新人独立调色，保留普通头像和队名的实拍锚点', () => {
  expect(defaults.portraitTone).toBe(1);
  expect(sanitizeParams(defs, { ...defaults, portraitTone: 0 }).portraitTone).toBe(0);
  expect(portraitTone(3, 2)).toBeNull();
  expect(portraitTone(3, 3)).toBeNull();
  expect(portraitTone(4, 0)).toBeNull();
  expect(portraitTone(3, 2, true)).toBe(0xf6b400);
  expect(portraitTone(0, 1)).not.toBe(portraitTone(1, 1));
  expect(TITLE_CENTER.x + 320 + pose(245).x).toBeCloseTo(320.95);
  expect(TITLE_CENTER.y).toBeCloseTo(104.35);
});
