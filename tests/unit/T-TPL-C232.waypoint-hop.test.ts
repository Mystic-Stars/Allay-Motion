import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import type { SetupContext } from '../../packages/template-sdk/src/index';
import template from '../../packages/templates/waypoint-hop/src/index';
import { defaultParams, parseManifest, sanitizeParams } from '../../packages/template-sdk/src/index';
import { refDurations, refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { waypoint, SEG, pose, CUES, paperY } from '../../packages/templates/waypoint-hop/src/layout';
import { borderPixels } from '../../packages/templates/waypoint-hop/src/border';
import { terrainPixels } from '../../packages/templates/waypoint-hop/src/lakes';
import { frameCount } from '../../packages/engine/src/frames';
import { createRng } from '../../packages/engine/src/random';

const parsed = parseManifest(JSON.parse(readFileSync(new URL('../../packages/templates/waypoint-hop/manifest.json', import.meta.url), 'utf8')));
if (!parsed.ok) throw new Error(JSON.stringify(parsed));
const manifest = parsed.manifest;
const defs = manifest.params!;

describe('T-TPL-C232 航点跳标', () => {
  it('默认用本机玩家头，独立替图只覆盖指定位置，缺皮肤时仍可乱序取帧', async () => {
    const resolve = createRequire(new URL('../../packages/engine/package.json', import.meta.url)).resolve;
    const THREE = await import(new URL('./three.module.js', pathToFileURL(resolve('three'))).href) as SetupContext['THREE'];
    for (const mode of ['default', 'custom', 'legacy', 'missing']) {
      const scene = new THREE.Scene();
      const heads: InstanceType<typeof THREE.Group>[] = [];
      const photo = new THREE.Texture();
      const params = { ...defaultParams(defs, { locale: 'en' }), map: 'map', avatar: mode === 'custom' ? 'photo' : '' };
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
            object.add(new THREE.Mesh(), new THREE.Mesh(undefined, new THREE.ShaderMaterial({
              uniforms: { light0: { value: new THREE.Vector3(0, 1, 0) } },
            })));
            heads.push(object);
            return { object };
          },
        },
      } as unknown as SetupContext;
      const instance = await template.setup(ctx);
      expect(heads).toHaveLength(mode === 'missing' ? 0 : 1 - Number(mode === 'custom'));
      for (const head of heads) {
        expect(head.scale.x).toBe(50 * 2);
        expect(head.position.y).toBe(-50 / 2);
        expect(head.children[0]).toMatchObject({ material: { transparent: true, depthWrite: true } });
        expect(head.children[1]).toMatchObject({ material: { uniforms: { light0: { value: { x: 0, y: 0, z: 1 } } } } });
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
  it('T-TPL-C232-3 双语默认参数、时间段与第二套预设均合法', () => {
    expect(manifest.category).toBe('overlay');
    for (const locale of ['zh-CN', 'en'] as const) {
      const p = defaultParams(defs, { locale });
      expect(p).toMatchObject(refDurations(SEG));
      expect(p).toMatchObject({ endX: .7, endY: .548, avatar: '' });
      expect(p).not.toHaveProperty('origin');
      expect(p).not.toHaveProperty('destination');
      for (const preset of manifest.presets!) {
        const values = { ...p, ...preset.params };
        expect(sanitizeParams(defs, values)).toEqual(values);
      }
    }
    expect(manifest.presets![1]!.params).toEqual({'endX': 0.42, 'endY': 0.65});
  });
  it('T-TPL-C232-4 默认时间轴的事件和前后帧可按原片帧号逆向定位', () => {
    const d = refDurations(SEG);
    const win = overlayWindows(60, d.inDuration, d.hold, d.outDuration);
    for (const event of [...CUES, 11, 132, 142, 168, 181, 190, 272].reverse()) {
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
  it('T-TPL-C232-1 头像中心与原片配准，任意跳帧不附加拱高', () => {
    expect(CUES).toEqual([15, 145, 276]);
    for (const [f, x, y] of [[142,363,167],[15,230.75,312.25],[213,391,154],[90,225,222],
      [132,315.5,185.75],[264,394,233.25],[168,389.75,155.5],[120,245.25,213]] as const) {
      const a = pose(f);
      const pt = waypoint(a.t, 72, 10.08);
      expect(Math.abs(320 + a.x + pt.x * a.scale - x)).toBeLessThanOrEqual(1);
      expect(Math.abs(180 + a.y + pt.y * a.scale - y)).toBeLessThanOrEqual(1);
    }
    expect(pose(98).t).toBe(0);
    expect(pose(181).t).toBe(1);
  });
  it('T-TPL-C232-2 极端终点下头像留在纸内，红针尖落在终点', () => {
    for (const x of [-108, -95, 144]) for (const y of [-84, -55, 0, 77, 84]) {
      for (let f = 98; f <= 181; f++) {
        const pt = waypoint(pose(f).t, x, y);
        expect(pt.y - pt.size / 2).toBeGreaterThanOrEqual(-117);
        expect(Math.abs(pt.x) + pt.size / 2).toBeLessThan(204);
      }
      const end = waypoint(1, x, y);
      expect(end.y + .7 * end.size).toBeCloseTo(y);
      expect(end.x).toBe(x);
    }
  });
  it('第 90 帧纸边的深槽与内沿错开，四条边的深度在纸框内', () => {
    const border = borderPixels();
    for (let side = 0; side < 4; side++) {
      for (let i = 0; i < (side < 2 ? 452 : 274); i++) {
        const j = 4 * (side * 452 + i);
        expect(border[j]! + 4).toBeLessThanOrEqual(border[j + 1]!);
        expect(border[j + 1]).toBeLessThanOrEqual(24);
      }
    }
    for (const [side, pos, outer, inner] of [[0,150,9,18],[0,158,5,23],[1,284,9,23],
      [2,118,10,20],[3,145,4,20]] as const) {
      const j = 4 * (side * 452 + pos - (side < 2 ? 94 : 43));
      expect([border[j], border[j + 1]]).toEqual([outer, inner]);
    }
  });
  it('T-TPL-C232-5 北岸深坑、西潭斜岸、南坡缺口和东侧水洼按纸面坐标配准', () => {
    const make = () => terrainPixels(createRng(0, 'lakes'));
    const map = make();
    expect(map.length).toBe(452 * 274 * 4);
    expect(Buffer.from(map).equals(Buffer.from(make()))).toBe(true);
    const pixel = (x: number, y: number) => {
      const i = ((316 - y) * 452 + x - 94) * 4;
      return { r: map[i]!, g: map[i + 1]!, b: map[i + 2]! };
    };
    expect(pixel(286, 173).b).toBeLessThan(60);
    expect(pixel(325, 178).b).toBeGreaterThan(110);
    expect(pixel(141, 214).b).toBeLessThan(35);
    expect(pixel(129, 193).r).toBeGreaterThan(180);
    expect(pixel(145, 192).r).toBeLessThan(30);
    expect(pixel(241, 229).b).toBeLessThan(50);
    expect(pixel(224, 254).b).toBeGreaterThan(pixel(224, 254).g);
    for (const [x, y] of [[244, 113], [297, 262], [305, 272], [290, 280]] as const) {
      expect(pixel(x, y).b).toBeGreaterThan(200);
    }
    expect(pixel(296, 273).g).toBeGreaterThan(pixel(296, 273).b + 50);
    for (const [x, y] of [[419, 144], [461, 183]] as const) {
      expect(pixel(x, y).b).toBeGreaterThan(pixel(x, y).g + 30);
    }
  });
  it('T-TPL-C232-6 第 90 帧纸框顶部两个深槽和左下的窄槽', () => {
    const border = borderPixels();
    const depth = (side: number, coord: number) => border[4 * (452 * side + coord - (side < 2 ? 94 : 43))];
    expect([144, 145, 153, 154, 411, 415, 416].map(x => depth(0, x))).toEqual([5, 9, 9, 5, 9, 9, 5]);
    expect([232, 233, 237, 238].map(y => depth(2, y))).toEqual([6, 10, 10, 6]);
  });
  it('纸窗与地图各自变焦，竖幅首尾离场', () => {
    for (const h of [180, 320, 569]) {
      expect(paperY(pose(1).y, h) - 155).toBeGreaterThan(h);
      expect(paperY(pose(283).y, h) - 155).toBeGreaterThan(h);
    }
    expect(pose(15)).toMatchObject({ y: 93, zoom: 1.288, scale: .94 });
    expect(pose(90)).toMatchObject({ y: 0, zoom: 1, scale: 1 });
    expect(pose(264).y).toBe(79);
  });
});

it('T-TPL-C232-7 实拍同号取样，纸张和三声不再整体晚一帧，末尾保留空场', () => {
  const p = defaultParams(defs, { locale: 'en' });
  const win = overlayWindows(60, Number(p.inDuration), Number(p.hold), Number(p.outDuration));
  expect(frameCount(win.duration, 60)).toBe(290);
  for (const f of [7, 11, 40, 132, 142, 213, 246, 264, 272, 273, 288, ...CUES]) {
    expect(refFrameAt(f / 60, win, SEG)).toBeCloseTo(f, 8);
    expect(timeAtRef(f, win, SEG) * 60).toBeCloseTo(f, 8);
  }
  for (const f of [273, 276, 288]) expect(pose(f).y - 155).toBeGreaterThan(180);
});

it('T-TPL-C232-8 深色纸折痕和外凹槽各自取样，折痕不改变地图窗口', () => {
  const border = borderPixels();
  const row = (x: number) => Array.from(border.slice((x - 94) * 4, (x - 94) * 4 + 3));
  expect(row(309)).toEqual([0, 14, 9]);
  expect(row(312)).toEqual([0, 14, 0]);
  expect(row(150)).toEqual([9, 18, 0]);
});
