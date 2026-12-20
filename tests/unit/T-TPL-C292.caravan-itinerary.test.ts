import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import type { SetupContext } from '../../packages/template-sdk/src/index';
import template from '../../packages/templates/caravan-itinerary/src/index';
import { defaultParams, parseManifest, sanitizeParams } from '../../packages/template-sdk/src/index';
import { refDurations, refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { paperVisible, SEG, pose, paperPan, CUES, member } from '../../packages/templates/caravan-itinerary/src/layout';

const parsed = parseManifest(JSON.parse(readFileSync(new URL('../../packages/templates/caravan-itinerary/manifest.json', import.meta.url), 'utf8')));
if (!parsed.ok) throw new Error(JSON.stringify(parsed));
const manifest = parsed.manifest;
const defs = manifest.params!;

describe('T-TPL-C292 商队行程卷', () => {
  it('默认用本机玩家头，独立替图只覆盖指定位置，缺皮肤时仍可乱序取帧', async () => {
    const resolve = createRequire(new URL('../../packages/engine/package.json', import.meta.url)).resolve;
    const THREE = await import(new URL('./three.module.js', pathToFileURL(resolve('three'))).href) as SetupContext['THREE'];
    for (const mode of ['default', 'custom', 'legacy', 'missing']) {
      const scene = new THREE.Scene();
      const heads: InstanceType<typeof THREE.Group>[] = [];
      const photo = new THREE.Texture();
      const params = { ...defaultParams(defs, { locale: 'en' }), map: 'map', avatar3: mode === 'custom' ? 'photo' : '' };
      const ctx = {
        THREE, scene, params, stage: { width: 640, height: 360, fps: 60 }, audio: { cue() {} },
        resources: {
          texture: async (id: string) => id === 'map' || id === 'photo' ? photo : null,
          entity: async (id: string, opts: { optional: boolean; skin: string | null }) => {
            expect(id).toBe('minecraft:player_head');
            expect(opts.optional).toBe(true);
            if (mode === 'missing' || (mode === 'legacy' && opts.skin === null)) return null;
            expect(opts.skin).toBe(mode === 'legacy' ? 'minecraft:entity/steve' : null);
            const object = new THREE.Group();
            object.add(new THREE.Mesh());
            heads.push(object);
            return { object };
          },
        },
      } as unknown as SetupContext;
      const instance = await template.setup(ctx);
      expect(heads).toHaveLength(mode === 'missing' ? 0 : 4 - Number(mode === 'custom'));
      expect(scene.children.filter(node => node instanceof THREE.Mesh && node.material.colorWrite === false))
        .toHaveLength(mode === 'missing' ? 0 : 1);
      for (const head of heads) {
        expect(head.scale.x).toBe(48 * 2);
        expect(head.position.y).toBe(-48 / 2);
        expect(head.children[0]).toMatchObject({ material: { transparent: true, depthWrite: true } });
      }
      const sample = (t: number) => {
        instance.update(t);
        scene.updateMatrixWorld(true);
        return heads.map(h => h.matrixWorld.toArray());
      };
      const held = sample(2.5);
      sample(0);
      expect(sample(2.5)).toEqual(held);
      instance.dispose?.();
      photo.dispose();
    }
  });
  it('T-TPL-C292-3 双语默认参数、时间段与第二套预设均合法', () => {
    expect(manifest.category).toBe('overlay');
    for (const locale of ['zh-CN', 'en'] as const) {
      const p = defaultParams(defs, { locale });
      expect(p).toMatchObject(refDurations(SEG));
      expect(p.members).toBe(4);
      for (const key of ['seal', 'station1', 'station2', 'station3']) expect(p).not.toHaveProperty(key);
      for (const preset of manifest.presets!) {
        const values = { ...p, ...preset.params };
        expect(sanitizeParams(defs, values)).toEqual(values);
      }
    }
    expect(manifest.presets![1]!.params).toEqual({'members': 2, 'scroll': 48});
  });
  it('T-TPL-C292-4 默认时间轴的事件和前后帧可按原片帧号逆向定位', () => {
    const d = refDurations(SEG);
    const win = overlayWindows(60, d.inDuration, d.hold, d.outDuration);
    for (const event of [...CUES, 33, 45, 135, 156, 204, 219].reverse()) {
      for (const frame of [event + 1, event - 1, event]) {
        const index = frame + 1 - SEG.inStart;
        expect(timeAtRef(frame, win, SEG) * 60).toBeCloseTo(index);
        expect(refFrameAt(index / 60, win, SEG)).toBeCloseTo(frame);
      }
    }
  });
  it('改变时长后仍按原片节拍换算', () => {
    const win = overlayWindows(30, 0.35, 2, 0.25);
    for (const frame of [SEG.inStart, SEG.inEnd, (SEG.inEnd + SEG.outStart) / 2, SEG.outStart, SEG.outEnd]) {
      expect(refFrameAt(timeAtRef(frame, win, SEG), win, SEG)).toBeCloseTo(frame);
    }
  });
  it('T-TPL-C292-1 两侧卷口逐帧展开并裁去收卷中的头像', () => {
    expect(CUES).toEqual([20, 123, 201]);
    expect(pose(23).half).toBe(0);
    expect(pose(33)).toMatchObject({ half: 34, y: 7, ink: .12 });
    expect(pose(39).half).toBe(122.5);
    expect(pose(70).half).toBe(202);
    expect(pose(204)).toMatchObject({ half: 42.5, y: 21 });
    expect(pose(219).half).toBe(0);
    for (let i = 0; i < 4; i++) {
      const shown = Math.abs(member(204, i).x) < pose(204).half + 24;
      expect(shown).toBe(i >= 2);
    }
  });
  it('T-TPL-C292-2 第四席从北边进入，五人轨迹不碰撞', () => {
    expect(member(121, 3).y + 24).toBeLessThan(-123);
    expect(member(156, 3)).toMatchObject({ x: -20.5, y: -96.5 });
    expect(member(156, 2)).toMatchObject({ x: -21.5, y: 13 });
    for (let f = 35; f <= 214; f++) {
      const heads = Array.from({ length: 5 }, (_, i) => member(f, i));
      for (const [i, a] of heads.entries()) for (const b of heads.slice(i + 1)) {
        expect(Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y))).toBeGreaterThan(54);
      }
    }
  });
  it('T-TPL-C292-5 两次收卷的整个曝光内，替图相对纸面保持锚定，第四席继续右移', () => {
    const anchor = paperPan(172, 90, true);
    expect(pose(189)).toMatchObject({ half: 181, y: 0 });
    expect(pose(199)).toMatchObject({ half: 121.5, y: 8 });
    for (const frame of [189, 199]) {
      for (let i = 0; i < 8; i++) {
        const f = frame + (i - 3.5) / 16;
        expect(paperPan(f, 90, true)).toEqual(anchor);
        expect(member(f, 3).x).toBeGreaterThan(member(172, 3).x + 10);
      }
    }
  });
  it('程序地图双轴取景不越界，替图收卷后不再漂移', () => {
    expect(paperPan(123, 90, false)).toEqual({ x: -81, y: -92.5 });
    expect(paperPan(156, 90, false)).toEqual({ x: 138, y: 152.5 });
    for (const scroll of [40, 48, 90, 150]) for (let f = 3; f <= 223; f++) {
      const pan = paperPan(f, scroll, false);
      expect(Math.abs(pan.x) + pose(f).half).toBeLessThanOrEqual(577);
      expect(Math.abs(pan.y) + 123).toBeLessThanOrEqual(540);
      const image = paperPan(f, scroll, true);
      expect(Math.abs(image.x) + pose(f).half).toBeLessThanOrEqual((404 + 5 * scroll) / 2);
      if (f >= 170) expect(image).toEqual({ x: 2.5 * scroll, y: 0 });
    }
  });
});

it('T-TPL-C292-6 送纸不提前，末帧下沿的卷头单独保留一帧', () => {
  const p = defaultParams(defs, { locale: 'zh-CN' });
  const win = overlayWindows(60, Number(p.inDuration), Number(p.hold), Number(p.outDuration));
  expect(Math.round(win.duration * 60) + 1).toBe(225);
  for (const frame of [0, 3, 4, ...CUES, 204, 222, 223, 224]) {
    const f = refFrameAt(frame / 60, win, SEG);
    expect(f).toBeCloseTo(frame);
    expect(paperVisible(f)).toBe(frame >= 4 && frame <= 223);
  }
  expect(pose(223).y + 35).toBe(349);
  expect(paperPan(138, 90, false)).toEqual({ x: 31, y: 33.5 });
});
