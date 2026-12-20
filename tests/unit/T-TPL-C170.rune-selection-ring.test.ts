import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { expect, it } from 'vitest';
import type { SetupContext } from '../../packages/template-sdk/src/index';
import template from '../../packages/templates/rune-selection-ring/src/index';
import { applyPreset, sanitizeParams, TemplateManifestSchema } from '../../packages/template-sdk/src/index';
import { refDurations, refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { SEG, captionAt, cardAt, offset, route, sceneAt } from '../../packages/templates/rune-selection-ring/src/layout';

import { captionInk, captionLayout } from '../../packages/templates/rune-selection-ring/src/caption';
import { fontOf } from '../../packages/templates/_lib/src/gui-kit';

it('T-TPL-C170-9 横向加粗保留内孔，不跨行也不改动原字形', () => {
  const data = Uint8Array.of(1, 0, 0, 1, 0, 0, 0, 1, 1, 0, 0, 0);
  const letter = captionInk({ width: 4, height: 3, data });
  expect(letter).toMatchObject({ width: 5, height: 3 });
  expect([...letter.data]).toEqual([255, 255, 0, 255, 255, 0, 0, 0, 255, 255, 255, 255, 0, 0, 0]);
  expect(data[1]).toBe(0);
  expect(captionInk({ width: 0, height: 0, data: new Uint8Array() }).data).toEqual(Uint8Array.of(0));
});

const manifest = TemplateManifestSchema.parse(JSON.parse(readFileSync(new URL('../../packages/templates/rune-selection-ring/manifest.json', import.meta.url), 'utf8')));

it('T-TPL-C170-12 两组横幅按参考笔画分配字距，换字或手选字体时恢复运行时排版', () => {
  const params = applyPreset(manifest.params!, manifest.presets![0]!, { locale: 'en' });
  const font = fontOf(params.font);
  for (const name of [String(params.name3), String(params.name4)]) {
    const layout = captionLayout(name, font)!;
    expect(layout).toHaveLength(name.length);
    let right = 0;
    for (const [i, span] of layout.entries()) {
      expect(!span).toBe(name[i] === ' ');
      if (!span) continue;
      expect(span[0]).toBeGreaterThan(right);
      expect(span[1]).toBeGreaterThan(span[0]);
      right = span[1];
    }
    expect(captionLayout(name, { ...font, italic: true })).toBeNull();
    expect(captionLayout(name, { ...font, family: 'minecraft:default' })).toBeNull();
  }
  expect(captionLayout('Main Item Name', font)?.[8]).toEqual([334, 358]);
  expect(captionLayout('Card 4 Item', font)?.[5]).toEqual([316, 340]);
  expect(captionLayout('更换物品', font)).toBeNull();
});

it('T-TPL-C170-10 默认六件展品用 model，椭圆投影在卡底且不跟随展品倾斜', async () => {
  const resolve = createRequire(new URL('../../packages/engine/package.json', import.meta.url)).resolve;
  const THREE = await import(new URL('./three.module.js', pathToFileURL(resolve('three'))).href) as SetupContext['THREE'];
  const scene = new THREE.Scene();
  const views: (string | undefined)[] = [];
  const models: InstanceType<typeof THREE.Group>[] = [];
  const instance = await template.setup({
    THREE, scene, stage: { width: 640, height: 360, aspect: 16 / 9, fps: 60 },
    params: applyPreset(manifest.params!, manifest.presets![0]!, { locale: 'en' }),
    resources: { item: async () => ({ kind: 'item', single(options?: { view?: string }) {
      views.push(options?.view);
      const mesh = new THREE.Group();
      models.push(mesh);
      return mesh;
    } }) },
    text: { rasterize: () => ({ width: 4, height: 8, data: new Uint8Array(32) }) },
    audio: { cue: () => {} },
  } as unknown as SetupContext);
  try {
    expect(views).toEqual(Array(6).fill('model'));
    for (const f of [78, 195, 78]) {
      instance.update(f / 60);
      let visible = 0;
      for (const mesh of models) {
        const mount = mesh.parent!;
        expect(Math.abs(mount.rotation.y)).toBeGreaterThan(.1);
        const card = mount.parent!.parent!;
        const shadows = card.children.filter(child => child instanceof THREE.Mesh && child.geometry instanceof THREE.CircleGeometry);
        expect(shadows).toHaveLength(1);
        const shadow = shadows[0]!;
        expect(shadow.rotation.z).toBe(0);
        expect(shadow.scale.x).toBeGreaterThan(4 * shadow.scale.y);
        expect(shadow.position.y).toBeLessThan(-80);
        expect(shadow.position.y - shadow.scale.y).toBeGreaterThan(-118);
        if (card.visible && shadow instanceof THREE.Mesh && shadow.material instanceof THREE.MeshBasicMaterial) {
          expect(shadow.material.opacity).toBeGreaterThan(0);
          visible++;
        }
      }
      expect(visible).toBe(5);
    }
  } finally { instance.dispose?.(); }
});

it('T-TPL-C170-11 手选切面和替换物品各保留一份卡底投影，空槽无投影', async () => {
  const resolve = createRequire(new URL('../../packages/engine/package.json', import.meta.url)).resolve;
  const THREE = await import(new URL('./three.module.js', pathToFileURL(resolve('three'))).href) as SetupContext['THREE'];
  const scene = new THREE.Scene();
  const items: string[] = [];
  const params = applyPreset(manifest.params!, manifest.presets![0]!, { locale: 'en' });
  const instance = await template.setup({
    THREE, scene, stage: { width: 640, height: 360, aspect: 16 / 9, fps: 60 },
    params: { ...params, facets: true, slot1: '', slot2: 'minecraft:diamond' },
    resources: { item: async (id: string) => ({ single({ view }: { view: string }) {
      items.push(`${id}/${view}`); return new THREE.Group();
    } }) },
    text: { rasterize: () => ({ width: 4, height: 8, data: new Uint8Array(32) }) }, audio: { cue: () => {} },
  } as unknown as SetupContext);
  try {
    instance.update(78 / 60);
    expect(items).toEqual(['minecraft:diamond/model']);
    const cards = new Set();
    scene.traverse(o => {
      if (o instanceof THREE.Mesh && o.geometry instanceof THREE.CircleGeometry) {
        expect(o.position.y).toBe(-100);
        cards.add(o.parent);
      }
    });
    expect(cards.size).toBe(5);
  } finally { instance.dispose?.(); }
});

it('T-TPL-C170-1 第四格到第一格只移动一格', () => {
  expect(route(4, 4, 1)).toEqual({ start: 3, end: 0, step: 1 });
  expect(route(4, 3, 1).step).toBe(2);
  expect(sceneAt(273.5).iris).toBe(370);
  expect(offset(0, 4, 4)).toBe(0);
  expect(route(4, 1, 4).step).toBe(-1);
});

it('T-TPL-C170-2 减少格数会钳制选择，转盘背面隐藏', () => {
  expect(route(2, 5, 6)).toEqual({ start: 1, end: 1, step: 0 });
  expect(cardAt(3, 6).fade).toBe(0);
  expect(cardAt(0, 6)).toMatchObject({ w: 148, h: 236 });
  expect(sceneAt(117).shift).toBe(0.75);
  expect(sceneAt(156).shift).toBe(1);
  expect(sceneAt(117).x).toBe(236);
});

it('T-TPL-C170-5 首尾字分时升起，切换时两组短暂同屏', () => {
  expect(captionAt(28, false, 0, true).opacity).toBeGreaterThan(0);
  expect(captionAt(28, false, 1, true).opacity).toBe(0);
  for (const second of [true, false]) expect(captionAt(100, second, 0, true).opacity).toBeGreaterThan(0);
  expect(captionAt(117, true, 1, true).lift).toBeGreaterThan(captionAt(117, true, 0, true).lift);
  expect(captionAt(195, true, 1, true)).toMatchObject({ width: 1, lift: 0, opacity: 1 });
  expect(captionAt(195, false, 1, false).opacity).toBe(1);
});

it('T-TPL-C170-6 开场回缩、换位和退出放大按各张卡的左右边缘定位', () => {
  for (const [f, i, left, right] of [
    [26, 2, 242, 396], [39, 2, 244, 394], [78, 1, 109, 220], [78, 3, 419, 530],
    [91, 2, 242, 390], [96, 2, 229, 376], [100, 2, 206, 349], [104, 2, 179, 316], [104, 3, 344, 476],
    [117, 1, 44, 115], [117, 2, 136, 261], [117, 3, 287, 431], [117, 4, 453, 553], [117, 5, 573, 626],
    [130, 3, 264, 411], [143, 3, 252, 400], [195, 5, 553, 613],
  ] as const) {
    const scene = sceneAt(f);
    const p = cardAt(offset(i, 2 + scene.shift, 6), 6);
    const center = 319.5 + scene.pan + p.x * scene.zoom;
    expect(Math.abs(center - p.w * scene.zoom / 2 - left)).toBeLessThanOrEqual(1);
    expect(Math.abs(center + p.w * scene.zoom / 2 - right)).toBeLessThanOrEqual(1);
  }
  expect(sceneAt(117).blend).toBeLessThan(sceneAt(117).shift);
  expect(sceneAt(286).zoom).toBeGreaterThan(1);
  expect(captionAt(104, false, 0, true)).toMatchObject({ lift: -37, opacity: 0.48 });
  expect(captionAt(107, false, 0, true).opacity).toBe(0);
});

it('T-TPL-C170-7 卡片回缩时向上归位，白圈经过停顿后回到中间', () => {
  for (const [f, y] of [[12, 57], [21, 52], [33, 44], [39, 42], [54, 38], [78, 35]] as const) {
    const p = sceneAt(f);
    expect(Math.abs(153 + p.drop - p.zoom * 118 - y)).toBeLessThanOrEqual(1);
  }
  for (const [f, x, y] of [[21, 562, 307], [104, 291, 193], [169, 183, 166], [195, 277, 158], [260, 316, 178], [284, 303, 210]] as const) {
    expect(sceneAt(f)).toMatchObject({ x, y });
  }
});

it('T-TPL-C170-8 开孔先加速后减速，退场孔由内向外穿过两侧卡', () => {
  for (const [frame, radius] of [[2, 0], [8, 95], [12, 231], [16, 311], [20, 355],
    [274, 0], [280, 74], [282, 145], [284, 213], [286, 263], [294, 358], [295, 370]] as const) {
    expect(sceneAt(frame).iris).toBe(radius);
  }
  for (const [start, end] of [[2, 21], [274, 295]] as const) {
    for (let f = start; f < end; f++) expect(sceneAt(f + 0.5).iris).toBeGreaterThanOrEqual(sceneAt(f).iris);
  }
});

it('T-TPL-C170-3 中英文预设与原片分段时长', () => {
  for (const locale of ['zh-CN', 'en']) {
    const [standard, alternate] = manifest.presets!.map(p => applyPreset(manifest.params!, p, { locale }));
    expect(standard).toMatchObject({ ...refDurations(SEG), motionBlur: true });
    expect(alternate).toMatchObject({'count': 4, 'fromIndex': 4, 'toIndex': 1});
    expect(sanitizeParams(manifest.params!, alternate!, { locale })).toEqual(alternate);
  }
});

it('T-TPL-C170-4 调时后分界和声音事件仍能逆向定位', () => {
  const win = overlayWindows(30, 0.37, 4.2, 0.9);
  for (const f of [SEG.inStart, SEG.inEnd, SEG.outStart, SEG.outEnd, 11, 110, 111, 112, 282, 296]) {
    expect(refFrameAt(timeAtRef(f, win, SEG), win, SEG)).toBeCloseTo(f);
  }
});

it('T-TPL-C170-13 开孔与白圈分离，f300 过画面底部，f303 起全空', () => {
  const d = refDurations(SEG);
  const w = overlayWindows(60, d.inDuration, d.hold, d.outDuration);
  expect(Math.ceil(w.duration * 60 - 1e-6) + 1).toBe(318);
  for (const [f, x, y] of [[295, 289, 276], [297, 290.5, 297], [300, 306.5, 337], [302, 336, 368]] as const) {
    const p = sceneAt(refFrameAt(f / 60, w, SEG));
    expect(p.x).toBeCloseTo(x, 6);
    expect(p.y).toBeCloseTo(y, 6);
    expect(p.iris).toBe(370);
    expect(p.visible).toBe(true);
    expect(p.y - p.pointerScale * 13).toBeLessThan(360);
  }
  expect(sceneAt(2.49).visible).toBe(false);
  expect(sceneAt(3).visible).toBe(true);
  for (let f = 303; f < 318; f++) expect(sceneAt(f)).toMatchObject({ visible: false, pointerScale: 0 });
});
