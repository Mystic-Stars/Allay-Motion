import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import type { SetupContext } from '../../packages/template-sdk/src/index';
import template from '../../packages/templates/inspection-carousel/src/index';
import { expect, it } from 'vitest';
import { applyPreset, sanitizeParams, TemplateManifestSchema } from '../../packages/template-sdk/src/index';
import { refDurations, refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { SEG, cardAt, frameStyle, glyphAt, irisAt, labelAt, opening, sceneryScale, slideAt } from '../../packages/templates/inspection-carousel/src/layout';

const manifest = TemplateManifestSchema.parse(JSON.parse(readFileSync(new URL('../../packages/templates/inspection-carousel/manifest.json', import.meta.url), 'utf8')));

it('T-TPL-C202-8 两件武器的反光贴在模型正面，中卡使用脚底居中的四件装备', async () => {
  const resolve = createRequire(new URL('../../packages/engine/package.json', import.meta.url)).resolve;
  const THREE = await import(new URL('./three.module.js', pathToFileURL(resolve('three'))).href) as SetupContext['THREE'];
  const object = new THREE.Group();
  const suits: unknown[] = [];
  const suitX: { value: number }[] = [];
  const models = new Map<string, InstanceType<typeof THREE.Mesh>>();
  const params = applyPreset(manifest.params!, manifest.presets![0]!, { locale: 'en' });
  const instance = await template.setup({
    THREE, scene: new THREE.Scene(), params, stage: { width: 640, height: 360, aspect: 16 / 9, fps: 60 },
    post: (_source: string, uniforms: { suitX: { value: number } }) => { suitX.push(uniforms.suitX); return { enabled: true }; },
    resources: {
      texture: async () => new THREE.Texture(),
      player: async (skin: unknown, options: unknown) => { expect(skin).toBeNull(); suits.push(options); return { object }; },
      item: async (id: string) => ({ single({ view }: { view: string }) {
        expect(view).toBe('model');
        const mesh = new THREE.Mesh(new THREE.PlaneGeometry(), new THREE.MeshBasicMaterial({ map: new THREE.Texture() }));
        models.set(id, mesh);
        return mesh;
      } }),
    },
    text: { rasterize: () => ({ width: 4, height: 8, data: new Uint8Array(32) }) }, audio: { cue: () => {} },
  } as unknown as SetupContext);
  try {
    expect(suits).toMatchObject([{ hideBody: true, armor: { head: 'diamond', chest: 'diamond', legs: 'diamond', feet: 'diamond' } }]);
    expect([...models.keys()].sort()).toEqual(['minecraft:bow', 'minecraft:iron_sword']);
    for (const mesh of models.values()) {
      const icon = mesh.parent!;
      expect(Math.abs(icon.rotation.y)).toBeGreaterThan(.2);
      expect(icon.children.find(o => o !== mesh)?.position.z).toBeCloseTo(mesh.scale.x / 32 + .05);
      const card = icon.parent!.parent!;
      expect(card.children.some(o => o.position.y < -58 && o.position.y > -75)).toBe(true);
    }
    expect(object.position.y + object.scale.y * .9375).toBeCloseTo(0, -1);
    expect(object.scale.y).toBeGreaterThan(45);
    for (const f of [160, 306, 160]) {
      instance.update(f / 60);
      expect(object.parent!.position.x).toBeCloseTo(cardAt(f, 1, 3, 3).x);
      expect(suitX).toHaveLength(1);
      expect(suitX[0]!.value).toBeCloseTo(object.parent!.position.x);
    }
  } finally { instance.dispose?.(); }
});

it('T-TPL-C202-1 首末项及缩减数量后的止动位置', () => {
  expect(slideAt(300, 1, 5)).toBe(0);
  expect(slideAt(300, 5, 2)).toBe(1);
  expect(slideAt(300, 5, 5)).toBe(4);
});

it('T-TPL-C202-2 中心卡大于两侧，切换结束位置不漂移', () => {
  const center = cardAt(306, 2, 3, 3);
  expect(center).toMatchObject({ x: 0, focus: 1, scale: 1.46 });
  expect(cardAt(306, 1, 3, 3).scale).toBeLessThan(center.scale);
  expect(cardAt(306, 0, 3, 3).scale).toBe(1);
  for (const frame of [126, 127, 128, 202, 221, 306]) {
    expect([0, 1, 2].filter(i => cardAt(frame, i, 3, 3).selected)).toHaveLength(1);
  }
  for (const [f, target] of [[126, 357], [136, 436], [202, 367], [221, 460], [306, 472]] as const) {
    const pose = cardAt(f, f < 170 ? 0 : 1, 3, 3);
    expect(Math.abs(320 + pose.x - target)).toBeLessThanOrEqual(1);
  }
  expect(cardAt(126, 1, 3, 3).focus).toBeGreaterThan(0);
  expect(cardAt(378, 2, 3, 3).scale).toBeCloseTo(0.89);
  expect(opening(17)).toBe(237);
  expect(opening(356.9)).toBeGreaterThan(618);
  expect(opening(357)).toBe(0);
  expect(opening(390)).toBe(239);
  expect(opening(405.75)).toBeGreaterThan(362);
  expect(opening(406)).toBe(0);
});

it('T-TPL-C202-3 中英文预设与原片分段时长', () => {
  for (const locale of ['zh-CN', 'en']) {
    const [standard, alternate] = manifest.presets!.map(p => applyPreset(manifest.params!, p, { locale }));
    expect(standard).toMatchObject({ ...refDurations(SEG), motionBlur: true, slot2: 'minecraft:diamond_chestplate', slot3: 'minecraft:iron_sword' });
    expect(alternate).toMatchObject({'count': 2, 'stopAt': 2});
    expect(sanitizeParams(manifest.params!, alternate!, { locale })).toEqual(alternate);
  }
});

it('T-TPL-C202-5 镜头只推进树冠和台阶，换位时卡名跟随各自外框交叠', () => {
  expect(sceneryScale(306)).toBe(1);
  for (const [y, displacement] of [[45, 6], [288, -5]] as const) {
    expect(Math.abs((sceneryScale(51) - 1) * (y - 180) - displacement)).toBeLessThanOrEqual(1);
  }
  const visible = (frame: number) => [0, 1, 2].filter(i => {
    const p = cardAt(frame, i, 3, 3);
    return labelAt(p.x, p.focus, frame) > 0;
  });
  expect(visible(22)).toEqual([0]);
  expect(visible(51)).toEqual([0]);
  expect(visible(126)).toEqual([0, 1]);
  expect(visible(202)).toEqual([1, 2]);
  expect(visible(306)).toEqual([2]);
});

it('T-TPL-C202-6 初次露字时尾部仍低于首字，数字最后回到同一行', () => {
  expect(glyphAt(22, 0).opacity).toBeGreaterThan(0);
  expect(glyphAt(22, 1).opacity).toBe(0);
  for (const [frame, delta] of [[29, 29], [34, 13], [38, 7], [44, 2], [51, 0]] as const) {
    expect(Math.abs(glyphAt(frame, 1).drop - glyphAt(frame, 0).drop - delta)).toBeLessThanOrEqual(1);
  }
  expect(glyphAt(34, 0.6).drop).toBeGreaterThan(glyphAt(34, 0.4).drop);
  expect(glyphAt(126, 1)).toEqual({ drop: 0, opacity: 1 });
});

it('T-TPL-C202-7 换位时两行分别按各自的位置衰减和提亮', () => {
  const alpha = (f: number, i: number) => {
    const p = cardAt(f, i, 3, 3);
    return labelAt(p.x, p.focus, f);
  };
  expect(alpha(126, 0)).toBeCloseTo(0.29);
  expect(alpha(126, 1)).toBeCloseTo(0.51);
  for (const [i, start, end] of [[0, 100, 160], [1, 171, 240]] as const) {
    for (let f = start + 1; f <= end; f++) {
      expect(alpha(f, i)).toBeLessThanOrEqual(alpha(f - 1, i));
      expect(alpha(f, i + 1)).toBeGreaterThanOrEqual(alpha(f - 1, i + 1));
    }
  }
});

it('T-TPL-C202-4 调时后分界和声音事件仍能逆向定位', () => {
  const win = overlayWindows(30, 0.37, 4.2, 0.9);
  for (const f of [SEG.inStart, SEG.inEnd, SEG.outStart, SEG.outEnd, 22, 126, 202, 384]) {
    expect(refFrameAt(timeAtRef(f, win, SEG), win, SEG)).toBeCloseTo(f);
  }
});

it('T-TPL-C202-9 开场中心和底边一起对齐，末两帧只留角落，侧卡透出台阶', () => {
  for (const [f, top, left] of [[13, 352, 275], [17, 290, 173], [20, 222, 92]] as const) {
    const r = irisAt(f);
    expect(480 - r).toBe(top);
    expect(Math.abs(320 - Math.sqrt(r * r - 120 * 120) - left)).toBeLessThan(1);
  }
  expect(irisAt(12)).toBe(0);
  expect(irisAt(29)).toBe(497);
  expect(irisAt(406)).toBeGreaterThan(irisAt(405));
  expect(irisAt(407)).toBeLessThan(Math.hypot(320, 180));
  expect(irisAt(407.5)).toBeGreaterThan(Math.hypot(320, 180));
  expect(frameStyle(0).face).toBeLessThan(frameStyle(1).face);
  expect(frameStyle(0).edge).toBeCloseTo(.53);
});
