// 028 时钟擦除 allay.builtin.clock-wipe 的验收测试（docs/template-catalog.md 第 2 节、docs/templates/clock-wipe.md）。
// 画面本身（首末帧透明、剪辑点不透明、三种画幅）由 test:engine 的 T-TPL-3、4、5 检查；这里测 manifest 和纯函数。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { applyPreset, defaultParams, localizePresetParams, parseManifest, sameValue, sanitizeParams, type ParamDef } from '../../packages/template-sdk/src/index';
import { sampleCues } from '../../packages/templates/_lib/src/cues';
import { covered, DIAL_FRAMES, DIAL_ITEMS, dialFrame, frameAngle, frameId, inverse, itemSize, POP_IN, POP_OUT, seg, SWEEP_IN, SWEEP_OUT, turnOf } from '../../packages/templates/clock-wipe/src/layout';

const manifest = (() => {
  const r = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/clock-wipe/manifest.json'), 'utf8')));
  if (!r.ok) throw new Error(`manifest invalid: ${JSON.stringify(r)}`);
  return r.manifest;
})();
const defs = manifest.params ?? [];
const def = (key: string): ParamDef => defs.find((p) => p.key === key)!;
const range = (key: string): [number, number] => {
  const p = def(key);
  if (p.type !== 'duration') throw new Error(key);
  return [p.min, p.max];
};

describe('T-TPL-C028 时钟擦除', () => {
  it('T-TPL-C028-1 manifest 合法，默认参数清洗后不变；转场、分组 items、三段时间线；默认有滴答声', () => {
    expect(manifest.id).toBe('allay.builtin.clock-wipe');
    expect(manifest.category).toBe('transition');
    expect(manifest.tags?.[0]).toBe('items');
    const d = defaultParams(defs, { locale: 'zh-CN' });
    expect(sanitizeParams(defs, d)).toEqual(d);
    expect(manifest.timeline?.segments.map((s) => s.param)).toEqual(['inDuration', 'hold', 'outDuration']);
    const [i, h, o] = [range('inDuration'), range('hold'), range('outDuration')];
    expect(i[0] + h[0] + o[0]).toBeGreaterThanOrEqual(0.1);
    expect(i[1] + h[1] + o[1]).toBeLessThanOrEqual(30);
    expect(d.tickSound).toBe('minecraft:block.note_block.hat');
    const item = def('item');
    expect(item.type === 'enum' && item.options.map((x) => x.value)).toEqual([...DIAL_ITEMS]);
  });

  it('T-TPL-C028-2 每个自带预设都能载入：值经过清洗后不变', () => {
    expect(manifest.presets?.length).toBeGreaterThanOrEqual(2);
    for (const preset of manifest.presets ?? []) {
      for (const locale of ['zh-CN', 'en']) {
        const applied = applyPreset(defs, preset, { locale });
        for (const [k, v] of Object.entries(localizePresetParams(defs, preset.params, locale))) expect(sameValue(applied[k], v), `${preset.key}.${k} ${locale}`).toBe(true);
      }
    }
  });

  it('T-TPL-C028-3 帧：时钟 64 帧、第 0 帧太阳在正上方；指南针 32 帧、第 16 帧朝上、第 24 帧朝右；贴图 ID 两位数', () => {
    expect(DIAL_FRAMES.clock.count).toBe(64);
    expect(DIAL_FRAMES.compass.count).toBe(32);
    expect(frameId('clock', 0)).toBe('minecraft:item/clock_00');
    expect(frameId('compass', 31)).toBe('minecraft:item/compass_31');
    expect(frameId('recovery_compass', 7)).toBe('minecraft:item/recovery_compass_07');
    expect(dialFrame('clock', 0, true)).toBe(0);
    expect(dialFrame('clock', 0.25, true)).toBe(16);
    expect(dialFrame('clock', 1, true)).toBe(0);
    expect(dialFrame('clock', 0.25, false)).toBe(48);
    expect(dialFrame('compass', 0, true)).toBe(16);
    expect(dialFrame('compass', 0.25, true)).toBe(24);
    expect(dialFrame('compass', 0.25, false)).toBe(8);
    // 阈值在半帧处（range_dispatch：第 k 帧从 k − 0.5 起）
    expect(dialFrame('clock', 0.49 / 64, true)).toBe(0);
    expect(dialFrame('clock', 0.51 / 64, true)).toBe(1);
  });

  it('T-TPL-C028-4 表盘跟着扇形走：转 1 圈时，任何时刻表盘指的角度和扇形前沿相差不到半帧', () => {
    for (const item of DIAL_ITEMS) {
      const { count } = DIAL_FRAMES[item];
      for (let k = 0; k <= 200; k++) {
        const fill = k / 200;
        const angle = frameAngle(item, dialFrame(item, fill, true));
        const edge = fill * 2 * Math.PI;
        let diff = Math.abs(angle - edge) % (2 * Math.PI);
        diff = Math.min(diff, 2 * Math.PI - diff);
        expect(diff).toBeLessThanOrEqual(Math.PI / count + 1e-9);
      }
    }
  });

  it('T-TPL-C028-5 扇形：从正上方开始顺时针量角度；扫满时整圈都有，擦完时整圈都没有', () => {
    expect(turnOf(0, 1, true)).toBeCloseTo(0, 12);
    expect(turnOf(1, 0, true)).toBeCloseTo(0.25, 12);
    expect(turnOf(-1, 0, true)).toBeCloseTo(0.75, 12);
    expect(turnOf(1, 0, false)).toBeCloseTo(0.75, 12);
    for (let k = 0; k < 100; k++) {
      const a = k / 100;
      expect(covered(a, 0, 0)).toBe(false);
      expect(covered(a, 1, 0)).toBe(true);
      expect(covered(a, 1, 1)).toBe(false);
    }
    expect(covered(0.2, 0.3, 0)).toBe(true);
    expect(covered(0.4, 0.3, 0)).toBe(false);
    expect(covered(0.2, 1, 0.3)).toBe(false);
    expect(covered(0.4, 1, 0.3)).toBe(true);
  });

  it('T-TPL-C028-6 各段：物品先弹出、扇形在进入阶段末扫满；退出时擦完、物品缩回；首末帧什么都没有', () => {
    expect(seg(0, POP_IN)).toBe(0);
    expect(seg(0, SWEEP_IN)).toBe(0);
    expect(seg(1, SWEEP_IN)).toBe(1);
    expect(seg(1, POP_IN)).toBe(1);
    expect(seg(0, SWEEP_OUT)).toBe(0);
    expect(seg(0, POP_OUT)).toBe(0);
    expect(seg(1, SWEEP_OUT)).toBe(1);
    expect(seg(1, POP_OUT)).toBe(1);
    expect(POP_IN[0]).toBeLessThan(SWEEP_IN[0]);
    expect(SWEEP_OUT[1]).toBeGreaterThan(POP_OUT[0]);
  });

  it('T-TPL-C028-7 滴答声：进入、退出各 12 下，按时刻抽成 12 个；缓动的反函数', () => {
    const quad = (x: number) => x * x;
    expect(inverse(quad, 0.25)).toBeCloseTo(0.5, 9);
    expect(inverse((x) => x, 0.7)).toBeCloseTo(0.7, 9);
    const times = Array.from({ length: 24 }, (_, i) => i * 0.1);
    const cues = sampleCues(times);
    expect(cues.length).toBe(12);
    expect(cues[0]).toBe(0);
    expect(cues[11]).toBeCloseTo(2.3, 9);
  });

  it('T-TPL-C028-8 物品大小：短边 × 比例，取 16 的整数倍（贴图像素是整数个设计单位）', () => {
    expect(itemSize(1920, 1080, 0.3)).toBe(320);
    expect(itemSize(1080, 1920, 0.3)).toBe(320);
    expect(itemSize(1080, 1080, 0.6) % 16).toBe(0);
  });
});
