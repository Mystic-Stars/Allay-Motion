import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import type { CompositionEffects, SetupContext } from '../../packages/template-sdk/src/index';
import { subframeTimes } from '../../packages/engine/src/frames';
import template from '../../packages/templates/paired-offer/src/index';
import { defaultParams, parseManifest, sanitizeParams } from '../../packages/template-sdk/src/index';
import { refFrameAt } from '../../packages/templates/_lib/src/ref-track';
import { cueFrames, keyFinish, keyPose, SEG, windows } from '../../packages/templates/paired-offer/src/layout';

const manifest = (() => {
  const parsed = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/paired-offer/manifest.json'), 'utf8')));
  if (!parsed.ok) throw new Error(JSON.stringify(parsed));
  return parsed.manifest;
})();
const defs = manifest.params ?? [];
const defaults = defaultParams(defs, { locale: 'en' });
const win = windows(60, defaults);

const at = (n: number, right = false) => keyPose(refFrameAt(n / 60, win, SEG), right, 5, 40);

describe('T-TPL-C102 并排出示', () => {
  it('双语参数、预设与含首末端点的帧数', () => {
    expect(manifest.id).toBe('allay.builtin.paired-offer');
    expect(manifest.category).toBe('overlay');
    for (const locale of ['zh-CN', 'en'] as const) {
      const values = defaultParams(defs, { locale });
      expect(sanitizeParams(defs, values)).toEqual(values);
      for (const preset of manifest.presets ?? []) {
        const params = { ...values, ...preset.params };
        expect(sanitizeParams(defs, params)).toEqual(params);
      }
    }
    expect(Array.from({ length: 2 }).map((_, i) => defaults[`item${i + 1}`])).toEqual(['minecraft:trial_key','minecraft:ominous_trial_key']);
    expect(Math.ceil(win.duration * 60 - 1e-6) + 1).toBe(226);
    expect(win.duration).toBeCloseTo(225 / 60, 8);
    expect([defaults.inDuration, defaults.hold, defaults.outDuration]).toEqual([25 / 60, 149 / 60, 51 / 60]);
    expect(defaults.delay).toBe(5 / 60);
    expect(defaults.colorMatch).toBe(true);
  });

  it('T-TPL-C102-1 左右出场相隔五帧，峰顶、尾点及原片尾部空场', () => {
    for (const right of [false, true]) {
      const first = right ? 7 : 2;
      const last = right ? 199 : 195;
      expect(at(first - 1, right).scale).toBe(0);
      expect(at(first, right).scale).toBeCloseTo(0.049, 3);
      expect(at(first + 8, right).scale).toBeCloseTo(1.1, 3);
      expect(at(last, right).scale).toBeCloseTo(0.03, 3);
      for (let n = last + 1; n <= 225; n++) expect(at(n, right).scale).toBe(0);
    }
    expect(cueFrames(5)).toEqual([5, 190, 194]);
  });

  it('T-TPL-C102-2 第 25、95、150 帧的中心与反向摆动', () => {
    for (const [n, x, y] of [[25, 271.36, 165.95], [95, 255.35, 188.92], [150, 267.63, 166.11]] as const) {
      expect(Math.abs(at(n).x - x)).toBeLessThan(0.5);
      expect(Math.abs(at(n).y - y)).toBeLessThan(0.5);
    }
    expect(Math.abs(at(95, true).x - 379.09)).toBeLessThan(0.5);
    expect(at(60).tilt).toBeCloseTo(-2, 2);
    expect(at(153).tilt).toBeCloseTo(2, 2);
  });

  it('T-TPL-C102-3 同步预设留出净空，收回音合并', () => {
    expect(manifest.presets?.find((p) => p.key === 'side-by-side')?.params).toEqual({ gap: 70, delay: 0 });
    for (const n of [2, 10, 25, 95, 190]) {
      const a = keyPose(n, false, 0, 70);
      const b = keyPose(n, true, 0, 70);
      expect(a.scale).toBe(b.scale);
      expect(b.x - a.x).toBeGreaterThan(110 * a.scale);
    }
    expect(cueFrames(0)).toEqual([5, 190]);
  });

  it('T-TPL-C102-5 默认两件独立浮动，后件的相对位置随相位变化', () => {
    for (const [n, x, y, dx, dy] of [
      [40, 391.835, 165.035, 125.029, -0.702],
      [100, 378.533, 188.955, 123.348, 0.284],
      [150, 389.232, 167.565, 121.963, 1.555],
    ] as const) {
      const left = at(n);
      const right = at(n, true);
      expect(right.x).toBeCloseTo(x, 2);
      expect(right.y).toBeCloseTo(y, 2);
      expect(right.x - left.x).toBeCloseTo(dx, 2);
      expect(right.y - left.y).toBeCloseTo(dy, 2);
      expect(right.tilt).toBeCloseTo(at(n - 5).tilt, 8);
      expect([left.scale, right.scale]).toEqual([1, 1]);
    }
  });

  it('T-TPL-C102-6 短曝光的陡升、回收与各自整帧空场', () => {
    for (const right of [false, true]) {
      for (const [n, expected] of [[3, 0.126], [4, 0.309], [5, 0.772], [192, 0.545], [193, 0.195], [194, 0.083]] as const) {
        expect(at(n + (right ? n < 100 ? 5 : 4 : 0), right).scale).toBeCloseTo(expected, 6);
      }
      for (const n of [right ? 6 : 1, right ? 200 : 196, 225]) {
        for (const t of subframeTimes(n / 60, 16, 360, 60, win.duration)) {
          expect(keyPose(refFrameAt(t, win, SEG), right, 5, 40).scale).toBe(0);
        }
      }
    }
  });

  it('T-TPL-C102-7 互换物品后合成仍按左右时钟运动，调色跟物品，阴影随模型收缩', async () => {
    const resolve = createRequire(new URL('../../packages/engine/package.json', import.meta.url)).resolve;
    const THREE = await import(pathToFileURL(resolve('three')).href) as SetupContext['THREE'];
    const scene = new THREE.Scene();
    const ids: string[] = [];
    const models: InstanceType<typeof THREE.Group>[] = [];
    const effects: CompositionEffects[] = [];
    const instance = await template.setup({
      THREE, scene, params: { ...defaults, item1: defaults.item2, item2: defaults.item1, sound: null },
      stage: { width: 1920, height: 1080, fps: 60 },
      resources: {
        item(id: string) {
          ids.push(id);
          const model = new THREE.Group();
          models.push(model);
          return { kind: 'item', single: () => model };
        },
      },
      compositions: {
        create() {
          const index = effects.length;
          effects.push({});
          return {
            object: new THREE.Group(), scene: new THREE.Scene(),
            setEffects(v: CompositionEffects) { effects[index] = v; }, dispose() {},
          };
        },
      },
    } as unknown as SetupContext);
    expect(ids).toEqual(['minecraft:ominous_trial_key', 'minecraft:trial_key']);
    instance.update(4 / 60);
    expect(scene.children.map(c => c.visible)).toEqual([true, false]);
    expect(effects[0]?.shadowRadius).toBeCloseTo(6.28 * 3 * 0.309, 4);
    instance.update(100 / 60);
    expect(effects.map(e => e.hue)).toEqual([-6.2, -4.8]);
    expect(effects[0]?.shadowRadius).toBeCloseTo(6.28 * 3, 5);
    expect(models[0]!.scale.toArray()).toEqual([174.85 * 3, 174.85 * 3, 174.85 * 6]);
    expect((scene.children[1]!.position.x - scene.children[0]!.position.x) / 3).toBeCloseTo(123.348, 2);
    instance.update(196 / 60);
    expect(scene.children.map(c => c.visible)).toEqual([false, true]);
    expect(keyFinish(ids[0]!, false)).toEqual({});
    expect(keyFinish('minecraft:iron_ingot', true)).toEqual({});
    instance.dispose?.();
  });

  it('T-TPL-C102-4 回取事件相邻帧，变速后端点无可见模型', () => {
    for (const n of [9, 10, 11, 189, 190, 191]) {
      const old = at(n);
      at(95);
      expect(at(n)).toEqual(old);
    }
    for (const [inDuration, hold, outDuration] of [[0.2, 0.2, 0.2], [3, 12, 3]] as const) {
      const w = windows(60, { inDuration, hold, outDuration });
      for (const t of [0, w.duration]) {
        for (const right of [false, true]) expect(keyPose(refFrameAt(t, w, SEG), right, 18, 40).scale).toBe(0);
      }
    }
  });
});
