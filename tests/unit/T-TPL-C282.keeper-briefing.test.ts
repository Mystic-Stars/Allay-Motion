import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import type { SetupContext } from '../../packages/template-sdk/src/index';
import template from '../../packages/templates/keeper-briefing/src/index';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { applyPreset, sanitizeParams, TemplateManifestSchema } from '../../packages/template-sdk/src/index';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { timeAtRef, refFrameAt } from '../../packages/templates/_lib/src/ref-track';
import { CUES, SEG, pose, letterScale, itemCentre, plumeFrame } from '../../packages/templates/keeper-briefing/src/layout';
import { GRID, plumeTimes } from '../../packages/templates/keeper-briefing/src/plumes';
const manifest = TemplateManifestSchema.parse(JSON.parse(readFileSync(new URL('../../packages/templates/keeper-briefing/manifest.json', import.meta.url), 'utf8')));
it('T-TPL-C282-1 烟纹先揭幕，奖励最后补齐', () => {
  expect(pose(20).show).toBeGreaterThan(.7);
  expect(pose(20, 1).show).toBe(0);
  expect(pose(48, 2).show).toBe(1);
  expect(pose(85, 8).show).toBe(0);
});
it('T-TPL-C282-6 光带随案页起伏，任务物品从下方独立滑入', () => {
  for (const [f, y] of [[33, 230], [80, 198], [140, 212], [200, 198]] as const) {
    expect(Math.abs(205 + pose(f).arc - y)).toBeLessThan(1);
  }
  expect(pose(30).panel).toBe(42);
  expect(pose(33)).toMatchObject({ gemX: 473, gemY: 291 });
  for (const [f, x, y] of [[30, 483, 343], [33, 484, 323], [37, 487, 304], [42, 490, 288], [59, 494, 272], [80, 494, 271], [120, 494, 283]] as const) {
    const p = pose(f);
    expect(Math.abs(p.gemX + p.radius * Math.sin(p.angle) - x)).toBeLessThan(1.6);
    expect(Math.abs(p.gemY + p.radius * Math.cos(p.angle) - y)).toBeLessThan(1.6);
  }
  expect(pose(80).panel).toBeCloseTo(pose(200).panel);
});

it('T-TPL-C282-7 标题从左到右长大，奖励两行第 87 帧同时起字', () => {
  expect(letterScale(29, 2, 0, 5)).toBeGreaterThan(.5);
  expect(letterScale(29, 2, 2, 5)).toBe(0);
  expect(letterScale(46, 2, 4, 5)).toBe(1);
  expect(letterScale(75, 6, 0, 7)).toBe(0);
  expect(letterScale(76, 6, 0, 7)).toBeGreaterThan(0);
  for (const i of [7, 8]) {
    expect(letterScale(86, i, 0, 12)).toBe(0);
    expect(letterScale(87, i, 0, 12)).toBeGreaterThan(0);
    expect(letterScale(93, i, 11, 12)).toBe(0);
    expect(letterScale(106, i, 11, 12)).toBe(1);
  }
});

it('T-TPL-C282-8 烟尖第 12 帧出现，底端先合流，顶部空洞最后闭合', () => {
  const times = plumeTimes();
  expect(times.length).toBe(85 * 85);
  expect(plumeTimes()).toEqual(times);
  const at = (x: number, y: number) => Math.round(times[y * GRID + x]! * 10) / 10;
  expect(at(21, 68)).toBeLessThanOrEqual(12);
  expect(at(65, 79)).toBeLessThanOrEqual(12);
  expect(at(39, 56)).toBeGreaterThan(16);
  expect(at(28, 56)).toBeLessThanOrEqual(16);
  const base = times.slice(-GRID);
  expect(Math.max(...base)).toBeGreaterThan(19);
  expect(Math.max(...base)).toBeLessThan(20);
  expect(Math.max(...times)).toBeGreaterThan(34);
  expect(Math.max(...times)).toBeLessThanOrEqual(35);
  for (const [f, y] of [[12, 290], [14, 211], [16, 64], [17, 21], [18, 12], [22, 2], [23, 0]] as const) {
    expect(Math.round(pose(f).tip)).toBe(y);
  }
});

it('T-TPL-C282-2 图片允许留空，向左快速撤走', () => {
  expect(manifest.params?.find(p => p.key === 'portrait')?.default).toBe('');
  expect(pose(293).exit).toBe(-216);
  expect(pose(303).exit).toBeLessThan(-640);
});
it('T-TPL-C282-3 双语预设可往返，默认总帧数和参考片一致', () => {
  for (const locale of ['zh-CN', 'en']) {
    const values = manifest.presets!.map(p => applyPreset(manifest.params!, p, {
      locale
    }));
    expect(values[0]).not.toEqual(values[1]);
    for (const p of values) {
      expect(sanitizeParams(manifest.params!, JSON.parse(JSON.stringify(p)), {
        locale
      })).toEqual(p);
      expect(Math.round((Number(p.inDuration) + Number(p.hold) + Number(p.outDuration)) * 60) + 1).toBe(320);
    }
  }
});
it('T-TPL-C282-4 拉长停留后音画仍同步，倒序跳帧得到相同姿态', () => {
  const win = overlayWindows(30, .7, 8, .4);
  const frames = CUES.flatMap(f => [f - 1, f, f + 1]);
  for (const f of frames) expect(refFrameAt(timeAtRef(f, win, SEG), win, SEG)).toBeCloseTo(f);
  expect(frames.map(f => pose(f))).toEqual([...frames].reverse().map(f => pose(f)).reverse());
});

it('T-TPL-C282-5 用户横图等比装入人物框，找不到纹理时留空且不绘制色块', async () => {
  const resolve = createRequire(new URL('../../packages/engine/package.json', import.meta.url)).resolve;
  const THREE = (await import(pathToFileURL(resolve('three')).href)) as SetupContext['THREE'];
  for (const supplied of [true, false]) {
    const scene = new THREE.Scene();
    const portrait = new THREE.DataTexture(new Uint8Array(8 * 4 * 4).fill(255), 8, 4);
    const calls: string[] = [];
    const ctx = {
      THREE, scene, stage: { width: 1920, height: 1080, fps: 60 },
      params: { ...applyPreset(manifest.params!, manifest.presets![0]!, { locale: 'en' }), portrait: 'fixture:portrait' },
      audio: { cue() {} }, text: { create: () => ({ object: new THREE.Group(), width: 8, setOpacity() {} }) },
      resources: {
        texture: async (key: string, options: { optional: boolean }) => {
          expect(options.optional).toBe(true);
          calls.push(key);
          return supplied ? portrait : null;
        },
        player: async () => {
          expect(supplied).toBe(false);
          return null;
        },
        item: async () => null
      }
    } as unknown as SetupContext;
    const instance = await template.setup(ctx);
    expect(calls).toEqual(['fixture:portrait']);
    const sample = (frame: number) => {
      instance.update(frame / 60);
      const result: number[] = [];
      scene.traverse(o => {
        if (!(o instanceof THREE.Mesh) || !(o.material instanceof THREE.MeshBasicMaterial)) return;
        const p = o.geometry.getAttribute('position');
        if (!p || p.count !== 4) return;
        const w = p.getX(2) - p.getX(0);
        if (w < 75 || w > 154 || o.material.map !== (supplied ? portrait : null)) return;
        const h = p.getY(0) - p.getY(1);
        if (h > 30) result.push(w, h);
      });
      return result;
    };
    const still = sample(110);
    expect(still).toEqual(supplied ? [153, 76.5] : []);
    sample(1);
    expect(sample(110)).toEqual(still);
    instance.dispose?.();
    portrait.dispose();
  }
});

it('T-TPL-C282-9 玩家默认使用粗手臂，皮肤库和细手臂设置能够传到模型', async () => {
  const resolve = createRequire(new URL('../../packages/engine/package.json', import.meta.url)).resolve;
  const THREE = (await import(pathToFileURL(resolve('three')).href)) as SetupContext['THREE'];
  const defaults = applyPreset(manifest.params!, manifest.presets![0]!, { locale: 'en' });
  expect(defaults.skin).toEqual({ source: 'default', model: 'wide' });
  for (const skin of [defaults.skin, { source: 'default', model: 'slim' }, { source: 'user', model: 'wide', id: 'a'.repeat(64) }]) {
    const scene = new THREE.Scene();
    const object = new THREE.Group();
    const instance = await template.setup({
      THREE, scene, stage: { width: 640, height: 360, fps: 60 }, params: { ...defaults, skin },
      audio: { cue() {} }, text: { create: () => ({ object: new THREE.Group(), width: 8, setOpacity() {} }) },
      resources: {
        item: async () => null,
        player: async (value: unknown, options: unknown) => {
          expect(value).toEqual(skin === defaults.skin ? null : skin);
          expect(options).toMatchObject({ optional: true, pose: { bodyYaw: 0, headYaw: -7 } });
          return { object };
        }
      }
    } as unknown as SetupContext);
    instance.update(80 / 60);
    expect(object.parent).toBeTruthy();
    expect(object.scale.y).toBe(132);
    expect(object.scale.x).toBe(149);
    const feet = object.localToWorld(new THREE.Vector3());
    instance.update(10 / 60);
    instance.update(80 / 60);
    expect(object.localToWorld(new THREE.Vector3())).toEqual(feet);
    instance.dispose?.();
  }
});

it('T-TPL-C282-10 兰花随菱形旋转，自选物品居中，烟尖不延迟', () => {
  for (const f of [33, 45, 80, 160, 80]) {
    const p = pose(f);
    const q = itemCentre(f, true);
    expect(itemCentre(f, false)).toEqual({ x: p.gemX, y: p.gemY });
    expect(Math.hypot(q.x - p.gemX, q.y - p.gemY)).toBeCloseTo(Math.sqrt(157) * p.radius / 36.5, 6);
  }
  expect(itemCentre(160, true).x).toBe(488);
  expect(itemCentre(160, true).y).toBeCloseTo(pose(160).gemY - 11);
  expect([12, 16, 18, 26, 35].map(plumeFrame)).toEqual([12, 15.72, 17.76, 26, 35]);
  const win = overlayWindows(60, 108 / 60, 182 / 60, 29 / 60);
  expect(SEG.outEnd).toBe(318);
  for (const f of [290, 292, 293, 295, 303, 319]) expect(refFrameAt(f / 60, win, SEG)).toBeCloseTo(f, 6);
});
