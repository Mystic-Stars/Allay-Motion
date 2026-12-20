import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import type { SetupContext } from '../../packages/template-sdk/src/index';
import template from '../../packages/templates/completion-stamp/src/index';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { applyPreset, sanitizeParams, TemplateManifestSchema } from '../../packages/template-sdk/src/index';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { timeAtRef, refFrameAt } from '../../packages/templates/_lib/src/ref-track';
import { CUES, SEG, pose, titleScale, armorPose } from '../../packages/templates/completion-stamp/src/layout';
import { blockTag, blockTitle, category } from '../../packages/templates/completion-stamp/src/title';
import { createGui } from '../../packages/templates/_lib/src/gui-kit';
const manifest = TemplateManifestSchema.parse(JSON.parse(readFileSync(new URL('../../packages/templates/completion-stamp/manifest.json', import.meta.url), 'utf8')));
it('T-TPL-C283-1 回执停靠在左上沿', () => {
  expect(pose(31).text).toBeCloseTo(.58);
  expect(pose(46).text).toBe(1);
  expect(pose(70).x).toBe(17);
  expect(pose(90).icon).toBe(1);
  expect(pose(394).x).toBeLessThan(-240);
});
it('T-TPL-C283-2 勾签过冲再回弹', () => {
  expect(pose(98).check).toBe(0);
  expect(pose(107).check).toBeGreaterThan(1);
  expect(pose(116).check).toBeLessThan(1);
});
it('T-TPL-C283-6 回执右沿和勾签下沿分别按逐帧测量移动，退场标题先缩回', () => {
  expect([13, 20, 31, 40, 70, 375, 385, 390, 391].map(f => Math.round(pose(f).x + 239))).toEqual([6, 117, 195, 225, 256, 212, 136, 44, 18]);
  expect([99, 100, 101, 102, 107, 116, 122, 123].map(f => Math.round(pose(f).check * 52 + 13))).toEqual([18, 27, 41, 58, 83, 59, 64, 65]);
  expect(pose(38).baseline).toBe(104);
  expect(pose(50).baseline).toBe(80);
  expect(pose(65).baseline).toBe(73);
  expect(pose(385).text).toBe(0);
  expect(pose(385).detail).toBe(1);
});

it('T-TPL-C283-7 逐字以右沿为进度，最后一个字晚于前七字收稳', () => {
  const scale = (f: number, i: number) => titleScale(pose(f).titleEdge, i);
  for (const [f, i, y] of [
    [28, 4, 58], [29, 4, 56], [30, 4, 54], [31, 0, 45], [31, 3, 49], [31, 5, 57],
    [40, 7, 55], [50, 7, 48], [370, 7, 52], [375, 7, 59], [378, 4, 53], [379, 4, 56],
    [380, 4, 58], [381, 2, 53], [382, 1, 52]
  ] as const) {
    expect(Math.abs(61.72 - 16.2 * scale(f, i) - (y + .5)), `帧 ${f}，第 ${i + 1} 字`).toBeLessThan(1);
  }
  expect(scale(31, 7)).toBe(0);
  expect(scale(46, 7)).toBeLessThan(.75);
  expect(scale(60, 6)).toBe(1);
  expect(scale(60, 7)).toBeLessThan(1);
  for (let i = 0; i < 8; i++) {
    expect(scale(70, i)).toBe(1);
    expect(scale(350, i)).toBe(1);
    for (let f = 351; f <= 393; f++) expect(scale(f, i)).toBeLessThanOrEqual(scale(f - 1, i));
  }
});

it('T-TPL-C283-8 类别短签的窄 I 和标题 T 的竖笔保留各自宽度', async () => {
  const resolve = createRequire(new URL('../../packages/engine/package.json', import.meta.url)).resolve;
  const THREE = (await import(pathToFileURL(resolve('three')).href)) as SetupContext['THREE'];
  const gui = createGui({ THREE, scene: new THREE.Scene() } as SetupContext, 1);
  const t = blockTitle(gui, 'T', '#EE52ED');
  const i = blockTag(gui, 'I', 6);
  for (const [glyph, width] of [[t, 4.29], [i, 1.94]] as const) {
    if (!(glyph.object instanceof THREE.Mesh)) throw new Error('缺少字形网格');
    const attr = glyph.object.geometry.getAttribute('position')!;
    expect(Math.abs(attr.getX(6) - attr.getX(4))).toBeCloseTo(width, 2);
    glyph.dispose();
  }
  expect(category[8][0] + category[8][1]).toBeCloseTo(135.12);
});

it('T-TPL-C283-3 双语预设可往返，默认总帧数和参考片一致', () => {
  for (const locale of ['zh-CN', 'en']) {
    const values = manifest.presets!.map(p => applyPreset(manifest.params!, p, {
      locale
    }));
    expect(values[0]).toMatchObject({ portrait: '', title: 'COMPLETE' });
    expect(values[0]).not.toEqual(values[1]);
    for (const p of values) {
      expect(sanitizeParams(manifest.params!, JSON.parse(JSON.stringify(p)), {
        locale
      })).toEqual(p);
      expect(Math.round((Number(p.inDuration) + Number(p.hold) + Number(p.outDuration)) * 60) + 1).toBe(399);
    }
  }
});
it('T-TPL-C283-4 拉长停留后音画仍同步，倒序跳帧得到相同姿态', () => {
  const win = overlayWindows(30, .7, 8, .4);
  const frames = CUES.flatMap(f => [f - 1, f, f + 1]);
  for (const f of frames) expect(refFrameAt(timeAtRef(f, win, SEG), win, SEG)).toBeCloseTo(f);
  expect(frames.map(f => pose(f))).toEqual([...frames].reverse().map(f => pose(f)).reverse());
});

it('T-TPL-C283-5 默认显示分离的头盔与胸甲，用户横图竖图等比替换，回取保持原尺寸', async () => {
  const resolve = createRequire(new URL('../../packages/engine/package.json', import.meta.url)).resolve;
  const THREE = (await import(pathToFileURL(resolve('three')).href)) as SetupContext['THREE'];
  const defaults = applyPreset(manifest.params!, manifest.presets![0]!, { locale: 'en' });
  for (const mode of ['', 'missing', 'image', 'tall']) {
    const scene = new THREE.Scene();
    const texture = mode === 'tall' ? new THREE.DataTexture(new Uint8Array(16), 1, 4) : new THREE.DataTexture(new Uint8Array(8), 2, 1);
    const ids: string[] = [];
    const sizes: number[][] = [];
    const portrait = new THREE.Group();
    const instance = await template.setup({
      THREE, scene, stage: { width: 640, height: 360, fps: 60 }, audio: { cue() {} },
      params: mode ? { ...defaults, portrait: mode } : defaults,
      resources: { texture: async (id: string, options: { optional: boolean }) => {
        expect(options.optional).toBe(true);
        ids.push(id);
        return id === 'missing' ? null : texture;
      } },
      sprite: { create(image: unknown) {
        expect(image).toBe(texture);
        return { object: portrait, setSize(w: number, h: number) { sizes.push([w, h]); } };
      } },
      text: {
        create: () => ({ object: new THREE.Group(), width: 16, setOpacity() {} }),
        rasterize: () => ({ width: 2, height: 1, data: new Uint8Array([0, 1]) })
      }
    } as unknown as SetupContext);
    const armor = 'minecraft:entity/equipment/humanoid/leather';
    expect(ids).toEqual(mode === 'missing' ? [mode, armor] : [mode || armor]);
    const shells: number[] = [];
    scene.traverse(o => {
      if (o instanceof THREE.Mesh && o.material instanceof THREE.MeshLambertMaterial) {
        expect(o.material.map).toBe(texture);
        shells.push(o.parent!.position.y);
      }
    });
    expect(shells).toEqual(sizes.length ? [] : [18, -13]);
    expect(sizes).toEqual(mode === 'image' ? [[50, 25]] : mode === 'tall' ? [[18.75, 75]] : []);
    if (sizes.length) {
      for (const f of [90, 20, 90]) {
        instance.update(f / 60);
        expect(portrait.visible).toBe(f === 90);
        expect(portrait.scale.x).toBe(portrait.scale.y);
        if (f === 90) {
          expect(portrait.position.toArray()).toEqual([36, -47, 3]);
          expect(portrait.scale.x).toBe(1);
        }
      }
    } else expect(portrait.parent).toBeNull();
    instance.dispose?.();
    texture.dispose();
  }
});

it('T-TPL-C283-9 外壳第 30 帧起显，停稳后与回执一同退出', () => {
  expect(armorPose(29).scale).toBe(0);
  expect(armorPose(30).scale).toBeGreaterThan(0);
  expect(armorPose(40)).toMatchObject({ x: 40, y: 68, turn: .28 });
  expect(armorPose(90)).toEqual({ x: 36.5, y: 43, scale: 1, turn: 0 });
  expect(armorPose(380)).toEqual(armorPose(90));
  const win = overlayWindows(60, 122 / 60, 228 / 60, 48 / 60);
  expect(SEG.outEnd).toBe(397);
  for (const f of [350, 360, 379, 390, 398]) expect(refFrameAt(f / 60, win, SEG)).toBeCloseTo(f, 6);
});
