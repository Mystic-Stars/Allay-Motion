import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import type { SetupContext } from '../../packages/template-sdk/src/index';
import template from '../../packages/templates/supply-basin-map/src/index';
import { defaultParams, parseManifest, sanitizeParams } from '../../packages/template-sdk/src/index';
import { refDurations, refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { frameCount } from '../../packages/engine/src/frames';
import { coastOffset } from '../../packages/templates/supply-basin-map/src/terrain';
import { portraitSkin } from '../../packages/templates/supply-basin-map/src/portrait';
import { CENTERS, SEG, pose, firstFrame, portraitPose } from '../../packages/templates/supply-basin-map/src/layout';

const parsed = parseManifest(JSON.parse(readFileSync(new URL('../../packages/templates/supply-basin-map/manifest.json', import.meta.url), 'utf8')));
if (!parsed.ok) throw new Error(JSON.stringify(parsed));
const manifest = parsed.manifest;
const defs = manifest.params!;

describe('T-TPL-C240 岛城头像环', () => {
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
      expect(heads).toHaveLength(mode === 'missing' ? 0 : 14 - Number(mode === 'custom'));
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
  it('T-TPL-C240-3 双语默认参数、时间段与第二套预设均合法', () => {
    expect(manifest.category).toBe('overlay');
    for (const locale of ['zh-CN', 'en'] as const) {
      const p = defaultParams(defs, { locale });
      expect(p).toMatchObject(refDurations(SEG));
      expect(p.depots).toBe(14);
      for (let i = 1; i <= 14; i++) expect(p[`avatar${i}`]).toBe('');
      for (const preset of manifest.presets!) {
        const values = { ...p, ...preset.params };
        expect(sanitizeParams(defs, values)).toEqual(values);
      }
    }
    expect(manifest.presets![1]!.params).toEqual({'depots': 2, 'radius': 66});
  });
  it('第 26 到 91 帧每五帧一人，入场后保留各自位置', () => {
    expect(CENTERS).toHaveLength(14);
    CENTERS.forEach(([x,y], i) => {
      const first = 26 + i * 5;
      expect(firstFrame(i)).toBe(first);
      expect(portraitPose(first - 1, i, 14, 96, 1).side).toBe(0);
      expect(portraitPose(first, i, 14, 96, 1).side).toBeCloseTo(6.4);
      expect(portraitPose(first, i, 14, 96, 1).angle).toBeCloseTo(Math.PI / 4);
      for (const f of [245, 210, 196, 258]) {
        const point = portraitPose(f, i, 14, 96, 1);
        expect(point.x).toBeCloseTo(x - 320);
        expect(point.y).toBeCloseTo(y - 180);
        expect(point.side).toBeCloseTo(32);
        expect(point.angle).toBe(0);
      }
    });
  });
  it('头像入场时岛城由近至远，东西岸间距收至约 233 像素', () => {
    for(const [frame,diameter] of [[38,275],[58,269],[79,255],[93,245],[105,241],[146,233],[245,233]] as const){
      expect(Math.abs(230*pose(frame).zoom-diameter)).toBeLessThan(2);
    }
    for(let f=38;f<=245;f++)expect(pose(f).zoom).toBeLessThanOrEqual(pose(f-1).zoom);
  });
  it('T-TPL-C240-4 默认时间轴的事件和前后帧可按原片帧号逆向定位', () => {
    const d = refDurations(SEG);
    const win = overlayWindows(60, d.inDuration, d.hold, d.outDuration);
    for (const event of [26, 31, 36, 41, 46, 51, 56, 61, 66, 71, 76, 81, 86, 91].reverse()) {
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
  it('按参考帧逐段定位，逆向跳帧不改变关键位置',()=>{
    expect(pose(4).y).toBe(342);
    expect(pose(245).y).toBe(0);
    expect(pose(259).y).toBe(85);
  });
  it('T-TPL-C240-1 自定义密度和半径下，静止头像不碰撞、不越纸边', () => {
    for (const count of [2, 3, 7, 13, 14]) for (const r of [44, 66, 96, 124]) {
      const icons = Array.from({ length: count }, (_, i) => portraitPose(210, i, count, r, 1));
      for (const [i, a] of icons.entries()) {
        expect(Math.abs(a.y) + a.side / 2).toBeLessThan(151);
        for (const b of icons.slice(i + 1)) {
          expect(Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y))).toBeGreaterThanOrEqual(a.side);
        }
      }
    }
  });

  it('T-TPL-C240-5 默认 292 帧含完整进出场、最后纸边和尾部空场', () => {
    const p = defaultParams(defs, { locale: 'en' });
    const win = overlayWindows(60, Number(p.inDuration), Number(p.hold), Number(p.outDuration));
    expect(frameCount(win.duration, 60)).toBe(292);
    const at = (n: number) => pose(refFrameAt(n / 60, win, SEG));
    for (const n of [3, 4, 10, 26, 54, 91, 245, 259, 266, 267, 290]) {
      expect(timeAtRef(n, win, SEG) * 60).toBeCloseTo(n, 8);
    }
    expect([0, 2, 3, 4, 265, 266, 267, 291].map(n => at(n).visible)).toEqual([false, false, true, true, true, true, false, false]);
    expect([4, 10, 54, 245, 259, 266].map(n => Math.round(at(n).y))).toEqual([342, 254, 0, 0, 85, 340]);
    for (let n = 267; n < 292; n++) expect(at(n).visible).toBe(false);
  });

  it('T-TPL-C240-6 只校正远岸，皮肤可缺省或关闭', async () => {
    expect(coastOffset(0, 0)).toEqual({ dx: 0, dy: 0 });
    expect(coastOffset(-220, -120).dx).toBe(5);
    expect(coastOffset(200, -100).dx).toBe(-6);
    const ctx = {
      params: { variedSkins: true },
      resources: { texture: async (id: string) => id.endsWith('/alex') ? {} : null },
    } as unknown as SetupContext;
    expect(await portraitSkin(ctx, 0)).toBe('minecraft:entity/player/slim/alex');
    expect(await portraitSkin(ctx, 1)).toBeNull();
    expect(await portraitSkin({ ...ctx, params: { variedSkins: false } }, 0)).toBeNull();
  });
});
