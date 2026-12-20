import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import type { SetupContext } from '../../packages/template-sdk/src/index';
import template from '../../packages/templates/messenger-contract/src/index';
import { engraved, inscription } from '../../packages/templates/messenger-contract/src/inscription';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { applyPreset, sanitizeParams, TemplateManifestSchema } from '../../packages/template-sdk/src/index';
import { frameCount, subframeTimes } from '../../packages/engine/src/frames';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { timeAtRef, refFrameAt } from '../../packages/templates/_lib/src/ref-track';
import { CUES, SEG, pose, titleOpacity } from '../../packages/templates/messenger-contract/src/layout';
const manifest = TemplateManifestSchema.parse(JSON.parse(readFileSync(new URL('../../packages/templates/messenger-contract/manifest.json', import.meta.url), 'utf8')));
it('T-TPL-C177-1 人物入场后向左滑，右缘向右展开', () => {
  expect(pose(24).open).toBe(0);
  expect([25, 29, 35, 38, 42, 56, 77].map(f => Math.round(pose(f).right))).toEqual([329, 355, 404, 425, 447, 490, 511]);
  expect(pose(32)).toMatchObject({
    x: 251,
    right: 380
  });
  expect(pose(80)).toMatchObject({
    x: 159,
    right: 511,
    open: 1
  });
});
it('T-TPL-C177-6 顶边三枚菱形各自起亮并在四帧后达到足尺', () => {
  for (const [i, at] of [43, 48, 52].entries()) {
    expect(pose(at - 1).gems[i]).toBe(0);
    expect(pose(at).gems[i]).toBeCloseTo(.45);
    expect(pose(at + 4).gems[i]).toBe(1);
  }
  expect(pose(42).gems).toEqual([0, 0, 0]);
  expect(pose(56).gems).toEqual([1, 1, 1]);
});
it('T-TPL-C177-2 正文先于标题补全，图片允许留空', () => {
  expect(pose(53).second).toBe(1);
  expect(titleOpacity(53, 3, 8)).toBeLessThan(1);
  expect([34, 36, 38].map(f => Math.round(pose(f).first * 29))).toEqual([24, 26, 29]);
  expect([41, 44, 46, 48, 50].map(f => Math.round(pose(f).second * 17))).toEqual([5, 8, 12, 15, 17]);
  expect(pose(169).size).toBe(0);
  expect(manifest.params!.find(p => p.key === 'portrait')?.default).toBe('');
});
it('T-TPL-C177-8 默认英文逐字中心和字高采用实测值，自定义文字仍走通用路径', () => {
  expect(inscription(0, 'NEW QUEST')?.centers).toHaveLength(8);
  const first = inscription(1, 'THIS IS A QUEST OF A BACKFLIP')!;
  expect(first.centers[0]).toBeCloseTo(223.69);
  expect(first.centers[7]).toBeCloseTo(295.93);
  expect(first.centers[17]).toBeCloseTo(406.2);
  expect(inscription(2, 'FOR SKILL POINTS.')?.centers.at(-1)).toBeCloseTo(402.88);
  expect(inscription(1, 'CUSTOM TEXT')).toBeNull();
  expect(inscription(0, 'NEW QUEST')?.height).toBe(10);
  expect(inscription(1, 'THIS IS A QUEST OF A BACKFLIP')?.height).toBe(9.1);
});

it('T-TPL-C177-10 三行默认文案的所有字都有网格，Q 尾笔与句点不被裁切', async () => {
  const resolve = createRequire(new URL('../../packages/engine/package.json', import.meta.url)).resolve;
  const THREE = (await import(pathToFileURL(resolve('three')).href)) as SetupContext['THREE'];
  const ctx = { THREE } as SetupContext;
  const values = applyPreset(manifest.params!, manifest.presets![0]!, { locale: 'en' });
  const boxes = [[284, 379, 128, 141], [219, 449, 171, 183], [267, 403, 187, 196]];
  for (const [i, key] of ['title', 'line1', 'line2'].entries()) {
    const line = inscription(i, String(values[key]))!;
    const text = [...line.text.replace(/ /g, '')];
    expect(text).toHaveLength(line.centers.length);
    const xs: number[] = [], ys: number[] = [];
    for (const [j, c] of text.entries()) {
      const glyph = engraved(ctx, c, line.height, '#F7E6CD')!;
      const pos = glyph.object.geometry.getAttribute('position')!;
      expect(pos.count).toBeGreaterThan(0);
      expect(pos.count % 3).toBe(0);
      for (let v = 0; v < pos.count; v++) {
        xs.push(line.centers[j]! + pos.getX(v));
        ys.push(line.y - pos.getY(v));
      }
      glyph.dispose();
    }
    const box = [Math.floor(Math.min(...xs)), Math.ceil(Math.max(...xs)) - 1,
      Math.floor(Math.min(...ys)), Math.ceil(Math.max(...ys)) - 1];
    for (const [j, edge] of box.entries()) expect(Math.abs(edge - boxes[i]![j]!)).toBeLessThanOrEqual(1);
  }
  expect(engraved(ctx, '字', 10, '#FFFFFF')).toBeNull();
});

it('T-TPL-C177-9 退场缩放按亮度重心收缩，最后四帧仍可辨别金框底边', () => {
  expect(pose(130).size).toBe(1);
  expect(pose(159).size).toBeCloseTo(.729);
  expect(pose(165).size).toBeCloseTo(.436);
  expect(pose(168).size).toBeCloseTo(.186);
  for (const [f, y] of [[159, 232], [161, 227], [163, 221], [165, 211], [166, 205], [167, 199], [168, 193]] as const) {
    expect(Math.abs(180 + pose(f).size * 72.5 - (y + .5))).toBeLessThan(1);
  }
  for (let f = 132; f < 169; f += .25) expect(pose(f).size).toBeLessThan(pose(f - .25).size);
  expect(pose(169).size).toBe(0);
});

it('T-TPL-C177-7 标题按可见字符淡入，跳过空格，末字第八十帧达到全亮', () => {
  for (const [i, at] of [33, 39, 45, 51, 57, 63, 69, 74].entries()) {
    expect(titleOpacity(at - 1, i, 8)).toBe(0);
    expect(titleOpacity(at, i, 8)).toBeCloseTo(.044);
    expect(titleOpacity(at + 6, i, 8)).toBe(1);
  }
  expect(titleOpacity(65, 5, 8)).toBeCloseTo(.232);
  expect(titleOpacity(80, 0, 1)).toBe(1);
  expect(pose(24 + 1e-12).open).toBeLessThan(1e-6);
});
it('T-TPL-C177-3 双语预设可往返，默认总帧数和参考片一致', () => {
  for (const locale of ['zh-CN', 'en']) {
    const values = manifest.presets!.map(p => applyPreset(manifest.params!, p, {
      locale
    }));
    expect(values[0]).not.toEqual(values[1]);
    for (const p of values) {
      expect(sanitizeParams(manifest.params!, JSON.parse(JSON.stringify(p)), {
        locale
      })).toEqual(p);
      const duration = Number(p.inDuration) + Number(p.hold) + Number(p.outDuration);
      // 首末两帧都计入输出，N 帧只有 N−1 个时间间隔。
      expect(duration * 60).toBeCloseTo(169, 10);
      expect(frameCount(duration, 60)).toBe(170);
    }
  }
});
it('T-TPL-C177-4 拉长停留后音画仍同步，倒序跳帧得到相同姿态', () => {
  const win = overlayWindows(30, .7, 8, .4);
  const frames = CUES.flatMap(f => [f - 1, f, f + 1]);
  for (const f of frames) expect(refFrameAt(timeAtRef(f, win, SEG), win, SEG)).toBeCloseTo(f);
  expect(frames.map(f => pose(f))).toEqual([...frames].reverse().map(f => pose(f)).reverse());
});

it('T-TPL-C177-5 用户横图等比装入人物框，缺图时保留透明空槽', async () => {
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
        result.push(w, p.getY(0) - p.getY(1));
      });
      return result;
    };
    const still = sample(110);
    expect(still).toEqual(supplied ? [88, 44] : []);
    sample(1);
    expect(sample(110)).toEqual(still);
    instance.dispose?.();
    portrait.dispose();
  }
});

it('T-TPL-C177-11 玩家默认使用粗手臂，皮肤库和细手臂设置能够传到模型', async () => {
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
      compositions: { create: () => ({ scene: new THREE.Scene(), object: new THREE.Group(), setEffects() {}, dispose() {} }) },
      resources: {
        item: async () => null,
        player: async (value: unknown, options: unknown) => {
          expect(value).toEqual(skin === defaults.skin ? null : skin);
          expect(options).toMatchObject({ optional: true, armor: { head: 'iron', chest: 'iron', legs: 'netherite', feet: 'netherite' }, pose: { bodyYaw: -28 } });
          expect(options).toMatchObject({ pose: { parts: { rightArm: { y: -34 }, leftArm: { y: 60 } } } });
          return { object };
        }
      }
    } as unknown as SetupContext);
    expect(frameCount(instance.duration, 60)).toBe(170);
    const root = scene.children[0]!;
    for (const edge of [0, instance.duration]) {
      for (const t of subframeTimes(edge, 16, 360, 60, instance.duration)) {
        instance.update(t);
        expect(root.visible).toBe(false);
      }
    }
    instance.update(168 / 60);
    expect(root.visible).toBe(true);
    expect(root.scale.y).toBeCloseTo(.186, 8);
    instance.update(80 / 60);
    expect(object.parent).toBeTruthy();
    expect(object.scale.y).toBe(79);
    const feet = object.localToWorld(new THREE.Vector3());
    instance.update(10 / 60);
    instance.update(80 / 60);
    expect(object.localToWorld(new THREE.Vector3())).toEqual(feet);
    instance.dispose?.();
  }
});

it('T-TPL-C177-12 F25 展开，F130 停留结束，F168 保留末次收缩，F169 空场', () => {
  expect(SEG).toEqual({ inStart: 1, inEnd: 80, outStart: 130, outEnd: 168 });
  const win = overlayWindows(60, 80 / 60, 50 / 60, 39 / 60);
  for (let f = 0; f < 170; f++) {
    expect(refFrameAt(f / 60, win, SEG)).toBeCloseTo(f, 9);
  }
  expect(pose(25).open).toBeGreaterThan(0);
  expect(pose(32).rise).toBe(.98);
  expect(pose(36).rise).toBe(1);
  expect(pose(130).size).toBe(1);
  expect(pose(168).size).toBe(.186);
  expect(pose(169).size).toBe(0);
});
