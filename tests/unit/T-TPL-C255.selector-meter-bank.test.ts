import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { expect, it } from 'vitest';
import type { SetupContext } from '../../packages/template-sdk/src/index';
import template from '../../packages/templates/selector-meter-bank/src/index';
import { applyPreset, sanitizeParams, TemplateManifestSchema } from '../../packages/template-sdk/src/index';
import { refDurations, refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { SEG, aperture, badgeAt, cardStep, carousel, descriptionAt, dial, gauge, order, panelAt, pointerInset, positionAt } from '../../packages/templates/selector-meter-bank/src/layout';

const manifest = TemplateManifestSchema.parse(JSON.parse(readFileSync(new URL('../../packages/templates/selector-meter-bank/manifest.json', import.meta.url), 'utf8')));

it('T-TPL-C255-1 穿格前后和倒拖分别取对应数值', () => {
  expect([78, 79, 80, 79, 78].map(f => gauge(f, 2, [7, 27, 90]).value)).toEqual([90, 27, 27, 27, 90]);
  for (const center of [78, 79, 80, 78]) {
    for (const dt of [-0.25, 0, 0.25]) {
      const p = gauge(center + dt, 2, [7, 27, 90], center);
      expect(p.early).toBe(1);
      expect(p.value).toBe(center < 79 ? 90 : 27);
    }
  }
  expect(gauge(87, 2, [7, 27, 90]).length).toBeCloseTo(172 * 0.585);
  for (const [f, left] of [[55, 87.5], [78, 183.5], [99, 232], [143, 143.5], [198, 116]] as const) {
    const { center, width } = carousel(f);
    expect(center - width / 2).toBeCloseTo(left);
  }
  expect(dial(198, 3).active).toBe(3);
  for (const select of [1, 2, 3]) {
    const cycle = [...order(select), ...order(select)];
    for (const f of [55, 78, 80, 99, 198, 55]) {
      const nearest = cycle.filter((_, i) => Math.abs(cardStep(f, select, i)) < 0.5);
      expect(nearest).toEqual([dial(f, select).active]);
    }
  }
});

it('T-TPL-C255-6 揭幕只裁高度，两侧在橙卡展开前先让位', () => {
  expect([0, 1, 2].map(i => aperture(10, i))).toEqual([99, 37, 8]);
  expect([1, 4, 7].map((f, i) => aperture(f - 1, i))).toEqual([0, 0, 0]);
  expect([10, 55, 143, 158].map(pointerInset)).toEqual([24, 0, 27, 35]);
  expect(positionAt(55, 1, carousel(55).center)).toBe(320);
  for (const [f, leftEdge, rightEdge] of [[132, 117, 523], [143, 43, 602], [156, 9, 638]] as const) {
    expect(positionAt(f, -1, carousel(f).center) + 69).toBe(leftEdge);
    expect(positionAt(f, 1, carousel(f).center) - 70).toBe(rightEdge);
  }
  expect(descriptionAt(132, 0).x).toBe(360);
  expect(descriptionAt(132, 1).progress).toBe(0);
  expect(descriptionAt(143, 0)).toMatchObject({ x: 307, tracking: 9 });
  expect(descriptionAt(143, 1).x).toBe(323);
  expect(descriptionAt(198, 1)).toMatchObject({ x: 323, tracking: 0, progress: 1 });
  expect(dial(254, 2).drop).toBe(329);
});

it('T-TPL-C255-7 中卡编号领先一帧，展开后符文列随卡面增高', () => {
  for (const focus of [0, 1]) {
    const start = 37 - focus;
    expect(badgeAt(start - 1, focus, 0).scale).toBe(0);
    expect(badgeAt(start, focus, 0).scale).toBeCloseTo(0.1);
    for (let f = start; f <= 52; f++) {
      expect(badgeAt(f, focus, 0).drop).toBeLessThanOrEqual(badgeAt(f - 1, focus, 0).drop);
    }
    expect(badgeAt(52, focus, 0)).toMatchObject({ drop: 0, scale: 1 });
  }
  expect(badgeAt(198, 1, 1)).toMatchObject({ runeHeight: 108, runeInset: 12 });
  expect(badgeAt(34, 0, 0)).toMatchObject({ scale: 0, runeHeight: 72 });
});

it('T-TPL-C255-2 刻尺共零点并按同一比例换算', () => {
  expect(gauge(198, 3, [7, 27, 100])).toMatchObject({ x: 0, length: 172 });
  expect(gauge(79, 2, [7, 27, 100]).x).toBe(0);
});

it('T-TPL-C255-3 中英文预设与原片分段时长', () => {
  for (const locale of ['zh-CN', 'en']) {
    const [standard, alternate] = manifest.presets!.map(p => applyPreset(manifest.params!, p, { locale }));
    expect(standard).toMatchObject({ ...refDurations(SEG), motionBlur: true });
    expect(alternate).toMatchObject({'select': 3, 'statA3': 15, 'statB3': 92});
    expect(sanitizeParams(manifest.params!, alternate!, { locale })).toEqual(alternate);
  }
});

it('T-TPL-C255-4 调时后分界和声音事件仍能逆向定位', () => {
  const win = overlayWindows(30, 0.37, 4.2, 0.9);
  for (const f of [SEG.inStart, SEG.inEnd, SEG.outStart, SEG.outEnd, 5, 67, 78, 79, 80, 134, 156, 198]) {
    expect(refFrameAt(timeAtRef(f, win, SEG), win, SEG)).toBeCloseTo(f);
  }
});

it('T-TPL-C255-5 实际换格时两个读数可见，倒拖可恢复，未改参数时不加尺', async () => {
  const resolve = createRequire(new URL('../../packages/engine/package.json', import.meta.url)).resolve;
  const moduleUrl = new URL('./three.module.js', pathToFileURL(resolve('three')));
  const THREE = (await import(moduleUrl.href)) as SetupContext['THREE'];
  const base = applyPreset(manifest.params!, manifest.presets![0]!, { locale: 'en' });
  for (const select of [0, 1, 2, 3]) {
    const scene = new THREE.Scene();
    const params = select ? { ...base, select, labelA: 'A', labelB: 'B', statA1: 10, statA2: 20, statA3: 30,
      statB1: 15, statB2: 25, statB3: 35 } : base;
    const instance = await template.setup({
      THREE, scene, stage: { width: 1920, height: 1080, aspect: 16 / 9, fps: 60 }, params,
      audio: { cue: () => {} }, resources: { item: async () => null, texture: async () => null },
      text: { create: ({ text }: { text: string }) => {
        const object = new THREE.Group();
        object.name = text;
        return { object, width: 24, height: 8, setOpacity: (a: number) => { object.visible = a > 0; } };
      } },
    } as unknown as SetupContext);
    for (const f of [78, 78.75, 79, 80, 95, 198, 78]) {
      instance.update(f / 60);
      const labels: string[] = [];
      scene.updateMatrixWorld(true);
      scene.traverseVisible(node => {
        if (/^[AB] [0-9]+$/.test(node.name) && node.matrixWorld.determinant() !== 0) labels.push(node.name);
      });
      const active = Math.round(f) < 79 ? select % 3 + 1 : select;
      expect(labels.sort()).toEqual(select ? [`A ${10 * active}`, `B ${10 * active + 5}`] : []);
    }
    instance.dispose?.();
  }
});

it('T-TPL-C255-8 过格加速时跟随橙卡实测中轴，开合基线和片尾同步', () => {
  expect([68, 69, 70, 71, 72, 73, 74].map(f => carousel(f).center))
    .toEqual([171, 177.5, 185.5, 196.5, 207, 219.5, 229.5]);
  expect(aperture(7, 1)).toBe(8);
  expect(panelAt(55, false, 0).y).toBe(174.5);
  expect(panelAt(55, true, 0).y).toBe(177);
  expect(panelAt(55, false, 0, 0).y).toBe(177);
  expect(panelAt(198, true, 1)).toEqual({ y: 175, dx: 1, height: 0 });
  for (const [f, y] of [[239, 61.5], [246, 130.5], [250, 214.5], [253, 320.5], [254, 347.5]] as const) {
    expect(panelAt(f, true, 1).y + dial(f, 2).drop - 319 / 2).toBeCloseTo(y);
  }
});
