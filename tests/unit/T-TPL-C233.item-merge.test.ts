import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { frameCount, subframeTimes } from '../../packages/engine/src/frames';
import { applyPreset, defaultParams, parseManifest, sanitizeParams, type SetupContext } from '../../packages/template-sdk/src/index';
import template from '../../packages/templates/item-merge/src/index';
import { chargeFit, CUES, mergePose, PLUS, SEG } from '../../packages/templates/item-merge/src/layout';
import { refDurations, refFrameAt } from '../../packages/templates/_lib/src/ref-track';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';

const parsed = parseManifest(JSON.parse(readFileSync(new URL('../../packages/templates/item-merge/manifest.json', import.meta.url), 'utf8')));
if (!parsed.ok) throw new Error(JSON.stringify(parsed));
const manifest = parsed.manifest;
const defs = manifest.params ?? [];
const defaults = defaultParams(defs, { locale: 'en' });
const win = overlayWindows(60, Number(defaults.inDuration), Number(defaults.hold), Number(defaults.outDuration));

const resolve = createRequire(new URL('../../packages/engine/package.json', import.meta.url)).resolve;
const THREE = await import(new URL('./three.module.js', pathToFileURL(resolve('three'))).href) as SetupContext['THREE'];

describe('C233 物品汇流', () => {
  it('双语参数和预设合法，默认 295 帧含首末端点', () => {
    expect(manifest.id).toBe('allay.builtin.item-merge');
    expect(manifest.category).toBe('overlay');
    for (const locale of ['zh-CN', 'en'] as const) {
      const values = defaultParams(defs, { locale });
      expect(sanitizeParams(defs, values)).toEqual(values);
      for (const preset of manifest.presets ?? []) {
        expect(applyPreset(defs, preset, { locale })).toMatchObject(preset.params);
      }
    }
    expect(defaults).toMatchObject(refDurations(SEG));
    expect(frameCount(win.duration, 60)).toBe(295);
    for (let n = 1; n < 294; n++) expect(refFrameAt(n / 60, win, SEG)).toBeCloseTo(n, 8);
  });

  it('T-TPL-C233-1 两次左移、三个弹出峰值和算式位置', () => {
    expect(mergePose(2).powder.scale).toBe(0);
    expect(mergePose(3).powder.scale).toBeCloseTo(0.17);
    expect(mergePose(8).powder.scale).toBeCloseTo(1.3);
    expect(mergePose(60).powder.x).toBe(320);
    expect(mergePose(63).plus.scale).toBe(0);
    expect(mergePose(64).plus.scale).toBeCloseTo(0.5);
    expect(mergePose(68).plus.scale).toBeCloseTo(1.3);
    expect(mergePose(90).powder.x).toBeCloseTo(290.4);
    expect(mergePose(107).trident.scale).toBe(0);
    expect(mergePose(108).trident.scale).toBeGreaterThan(0);
    expect(mergePose(113).trident.scale).toBeCloseTo(1.29);
    expect(mergePose(150)).toMatchObject({
      powder: { x: 250, scale: 1 }, plus: { x: 327.6, y: 178.65 }, trident: { x: 401.4, scale: 1 },
    });
    expect(PLUS).toEqual({ size: 16.6, stroke: 3.35 });
  });

  it('T-TPL-C233-2 算式在切换前保持，实体独占后半段，电流可逆', () => {
    const pose = (n: number) => mergePose(refFrameAt(n / 60, win, SEG));
    // 第 169 帧的后半次曝光仍是完整算式，分界点才交给实体。
    for (const f of [169.4, 169.499, 169.5, 169.501]) {
      const { powder, plus, trident, block } = mergePose(f);
      const scales = [powder.scale, plus.scale, trident.scale];
      expect(scales, `算式 f=${f}`).toEqual(f < 169.5 ? [1, 1, 1] : [0, 0, 0]);
      expect(block, `实体 f=${f}`).toBe(f < 169.5 ? 0 : 26.6);
    }
    expect(pose(169)).toMatchObject({ block: 0, powder: { scale: 1 }, trident: { scale: 1 }, plus: { scale: 1 } });
    expect(pose(170)).toMatchObject({ powder: { scale: 0 }, trident: { scale: 0 }, plus: { scale: 0 } });
    expect(pose(170).block).toBeCloseTo(26.6);
    expect(pose(171).block).toBeCloseTo(33.1);
    expect(pose(210).age).toBeCloseTo(40 / 3);
    expect(pose(275).block).toBeGreaterThan(pose(276).block);
    expect(pose(287).block).toBeCloseTo(47.1);
    expect(pose(292).block).toBeCloseTo(1.4);
    expect(pose(293).block).toBe(0);
  });

  it('T-TPL-C233-3/4 同物品输入、实体角度、外壳与首尾均走模板入口', async () => {
    for (const seconds of [null, 0.2, 3]) {
      const scene = new THREE.Scene();
      const poses: number[] = [];
      const cues: number[] = [];
      const body = new THREE.Group();
      const head = new THREE.Group();
      head.name = 'head';
      const shell = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial({ blending: THREE.AdditiveBlending }));
      head.add(shell);
      body.add(head);
      const instance = await template.setup({
        THREE, scene,
        params: { ...defaults, item2: defaults.item1, ...(seconds ? { inDuration: seconds, hold: seconds === 3 ? 12 : seconds, outDuration: seconds } : {}) },
        stage: { width: 640, height: 360, fps: 60 },
        resources: {
          item: async () => ({ kind: 'item', single: () => new THREE.Group() }),
          entity: async (id: string, opts: { variant: string }) => {
            expect([id, opts.variant]).toEqual(['minecraft:creeper', 'charged']);
            return { object: body, setPose(p: { controls: { age: number } }) { poses.push(p.controls.age); } };
          },
        },
        compositions: { create: () => ({ scene: new THREE.Scene(), object: new THREE.Group(), setEffects() {}, dispose() {} }) },
        audio: { cue(_id: string, t: number) { cues.push(Math.round(t * 60)); } },
      } as unknown as SetupContext);
      expect(instance.cutTime).toBeNull();
      const actor = body.parent!;
      expect(actor.rotation.x).toBeCloseTo(Math.PI / 6);
      expect(actor.rotation.y).toBeCloseTo(-Math.PI / 4);
      expect(shell.scale.x).toBeCloseTo(11.2 / 12);
      if (!seconds) {
        expect(cues).toEqual(Object.values(CUES));
        const at = (n: number) => {
          instance.update(n / 60);
          return [actor.visible, actor.scale.x, poses.at(-1), scene.children.filter((c) => c.visible).length];
        };
        expect(at(169)).toEqual([false, 0, 0, 3]);
        const first = [169, 170, 171].map(at);
        expect(at(230)[2]).toBeCloseTo(20);
        expect([169, 170, 171].map(at)).toEqual(first);
        // 两件物品和加号同时让位给实体与背光。回跳时也不能残留上一组。
        for (const n of [170, 169]) {
          const times = subframeTimes(n / 60, 16, 360, 60, instance.duration);
          expect(times).toHaveLength(16);
          for (const t of times) {
            instance.update(t);
            const visible = scene.children.filter(child => child.visible);
            expect(actor.visible, `实体 f=${t * 60}`).toBe(n === 170);
            expect(visible).toHaveLength(n === 169 ? 3 : 2);
            expect(visible.every(child => child.scale.x > 0)).toBe(true);
          }
        }
        expect(at(170)).toEqual([true, expect.closeTo(26.6, 6), 0, 2]);
        expect(at(171)).toEqual([true, expect.closeTo(33.1, 6), expect.closeTo(1 / 3, 6), 2]);
      }
      for (const t of [0, 0.5 / 60, instance.duration - 0.5 / 60, instance.duration]) {
        instance.update(t);
        expect(scene.children.every((child) => !child.visible)).toBe(true);
      }
      instance.dispose?.();
    }
  });
});

it('T-TPL-C233-5 头壳向中心收窄，腿的电流跟随脚底抬升，躯干不动', () => {
  const head = chargeFit('head');
  expect(head.width * 12).toBeCloseTo(11.2);
  expect(head.height * 12).toBeCloseTo(10.6);
  expect(head.center).toBe(-4);
  expect(chargeFit('body')).toMatchObject({ center: 6, lift: 0 });
  for (const part of ['right_hind_leg', 'left_hind_leg', 'right_front_leg', 'left_front_leg']) {
    const leg = chargeFit(part);
    expect(leg.height * 10).toBe(8);
    expect(leg.lift * mergePose(210).block * Math.cos(Math.PI / 6) / 16).toBeCloseTo(1.79, 2);
  }
});
