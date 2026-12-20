import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import type { SetupContext } from '../../packages/template-sdk/src/index';
import template from '../../packages/templates/party-trails/src/index';
import { defaultParams, parseManifest, sanitizeParams } from '../../packages/template-sdk/src/index';
import { refDurations, refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { paperVisible, SEG, pose, trailPoint, framing } from '../../packages/templates/party-trails/src/layout';
import { createRng } from '../../packages/engine/src/random';
import { rimPixels } from '../../packages/templates/party-trails/src/paper';
import { valleyPixels } from '../../packages/templates/party-trails/src/valley';

const parsed = parseManifest(JSON.parse(readFileSync(new URL('../../packages/templates/party-trails/manifest.json', import.meta.url), 'utf8')));
if (!parsed.ok) throw new Error(JSON.stringify(parsed));
const manifest = parsed.manifest;
const defs = manifest.params!;

describe('T-TPL-C291 多人行迹图', () => {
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
      expect(heads).toHaveLength(mode === 'missing' ? 0 : 9 - Number(mode === 'custom'));
      // 默认显示的第十槽不取玩家皮肤。
      expect(params).toMatchObject({ showCompanion: true });
      for (const head of heads) {
        expect(head.scale.x).toBe(8 * 2);
        expect(head.position.y).toBe(-8 / 2);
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
  it('T-TPL-C291-3 双语默认参数、时间段与第二套预设均合法', () => {
    expect(manifest.category).toBe('overlay');
    for (const locale of ['zh-CN', 'en'] as const) {
      const p = defaultParams(defs, { locale });
      expect(p).toMatchObject(refDurations(SEG));
      expect(p).toMatchObject({ count: 9, delay: 0, showCompanion: true, companion: '' });
      for (let i = 1; i <= 9; i++) expect(p['avatar' + i]).toBe('');
      expect(p).not.toHaveProperty('name1');
      for (const preset of manifest.presets!) {
        const values = { ...p, ...preset.params };
        expect(sanitizeParams(defs, values)).toEqual(values);
      }
    }
    expect(manifest.presets![1]!.params).toEqual({ count: 2, delay: 0, showCompanion: false });
  });
  it('T-TPL-C291-4 默认时间轴的事件和前后帧可按原片帧号逆向定位', () => {
    const d = refDurations(SEG);
    const win = overlayWindows(60, d.inDuration, d.hold, d.outDuration);
    for (const event of [95, 128, 160, 177, 205].reverse()) {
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
  it('T-TPL-C291-1 取景向右下方加速，替图和程序图均不越界', () => {
    expect(pose(5).y).toBe(338);
    expect(pose(50).pan).toBe(10);
    expect(pose(128)).toMatchObject({ pan: 602, north: 232 });
    expect(pose(185)).toMatchObject({ pan: 948, north: 365 });
    for (let f = 5; f <= 260; f++) {
      expect(Math.abs(pose(f).pan - 480) + 261).toBeLessThan(800);
      expect(Math.abs(pose(f).north - 195) + 168).toBeLessThan(375);
      expect(Math.abs(pose(f).imagePan) + 261).toBeLessThanOrEqual(482);
    }
  });
  it('T-TPL-C291-5 纸边半格缺口、内沿和高速退场的上缘分别定位', () => {
    const rim = rimPixels();
    for (const [side, pos, outside, inside] of [[0,120,10,19],[0,132,4,14],[1,243,10,20],
      [2,98,11,19],[2,104,5,25],[3,190,6,20],[3,197,0,20]] as const) {
      const at = (side * 522 + pos - (side < 2 ? 59 : 13)) * 4;
      expect(rim[at]).toBe(outside);
      expect(rim[at + 2]).toBe(inside);
    }
    for (const [f, edge] of [[257,230],[258,276]] as const) {
      expect(Math.abs(13 + pose(f - 5 / 32).y - edge)).toBeLessThan(1.5);
    }
  });
  it('T-TPL-C291-6 主队和灰色队标分开转向，倒放时保留各自相位', () => {
    for (const i of [9, 5]) {
      expect(trailPoint(128, i, 0, 0).angle).toBeCloseTo(.07, 12);
      expect(trailPoint(120, i, 0, 0).angle).toBeCloseTo(-.07, 12);
    }
    expect(trailPoint(130, 0, 0, 0).angle).toBeCloseTo(-.11, 12);
    expect(trailPoint(120, 0, 0, 0).angle).toBeCloseTo(.07, 12);
  });
  it('T-TPL-C291-7 西北石坡、中部积雪和岛城东湾保持分区', () => {
    const pixels = valleyPixels(createRng(0, 'stone'));
    const median = (x: number, y: number) => [0, 1, 2].map(channel => {
      const colors: number[] = [];
      for (let v = y - 11; v <= y + 11; v++) for (let u = x - 11; u <= x + 11; u++) {
        colors.push(pixels[4 * ((749 - v) * 1600 + u) + channel]!);
      }
      return colors.sort((a, b) => a - b)[264]!;
    });
    expect(Math.max(...median(105, 257))).toBeLessThan(130);
    expect(Math.min(...median(918, 293))).toBeGreaterThan(180);
    for (const rgb of [median(1300, 646), median(1450, 522)]) {
      rgb.forEach((value, i) => expect(Math.abs(value - [48, 67, 122][i]!)).toBeLessThanOrEqual(3));
    }
  });
  it('T-TPL-C291-1 纸窗缩放后每格只移动一个纹素，用户图保持水平取景', () => {
    const fit = Math.max(522 / 1600, 335 / 750);
    for (const f of [185, 35, 128, 205, 114]) {
      const a = pose(f);
      const camera = framing(a, true);
      for (const edge of [-1, 0, 1]) {
        const x = 800 + (edge * 261 / camera.zoom + camera.x) / fit;
        const y = 375 + (edge * 167 / camera.zoom + camera.y) / fit;
        expect(x).toBeCloseTo(320 + a.pan + edge * 261);
        expect(y).toBeCloseTo(180 + a.north + edge * 167);
        expect(x).toBeGreaterThanOrEqual(0);
        expect(x).toBeLessThan(1600);
        expect(y).toBeGreaterThanOrEqual(0);
        expect(y).toBeLessThan(750);
      }
      const image = framing(a, false);
      expect(image.y).toBe(0);
      expect(Math.abs(image.x) + 261 / image.zoom).toBeLessThanOrEqual(261);
    }
  });
  it('T-TPL-C291-2 九个头像和灰色图标分别沿原片轨迹行进', () => {
    const centers = [[365,67],[499,101],[199,134],[332,133],[409,156],[416,200],[342,213],[533,201],[200,299],[365,167]];
    centers.forEach(([x, y], i) => {
      const pt = trailPoint(185, i, 0, 0);
      expect(Math.abs(pt.x + 320 - x!)).toBeLessThanOrEqual(1);
      expect(Math.abs(pt.y + 180 - y!)).toBeLessThanOrEqual(1);
      for (const delay of [0, .14, .25]) for (const dx of [-24, 0, 24]) {
        expect(trailPoint(230, i, delay, dx).x).toBeCloseTo(trailPoint(230, i, 0, 0).x + dx);
        for (const f of [229, 155, 124, 114, 70, 20]) {
          const p = trailPoint(f, i, delay, dx);
          expect(Math.abs(p.x) + 17).toBeLessThan(257);
          expect(Math.abs(p.y) + 17).toBeLessThan(153);
        }
      }
    });
  });
});

it('T-TPL-C291-8 从第 5 帧露纸到第 260 帧退纸，镜头和三个声峰同帧', () => {
  const p = defaultParams(defs, { locale: 'en' });
  const win = overlayWindows(60, Number(p.inDuration), Number(p.hold), Number(p.outDuration));
  expect(Math.round(win.duration * 60) + 1).toBe(265);
  for (const frame of [0, 4, 5, 22, 114, 123, 128, 260, 261, 264]) {
    const f = refFrameAt(frame / 60, win, SEG);
    expect(f).toBeCloseTo(frame);
    expect(paperVisible(f)).toBe(frame >= 5 && frame <= 260);
  }
  expect(pose(123)).toMatchObject({ pan: 498, north: 192 });
  expect(pose(200)).toMatchObject({ pan: 956, north: 365 });
});
