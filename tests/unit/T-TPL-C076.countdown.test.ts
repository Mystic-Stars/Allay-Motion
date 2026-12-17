// 076 倒计时 allay.builtin.countdown 的验收测试（docs/template-catalog.md 第 2 节、docs/templates/countdown.md）。
// 画面本身（首末帧透明、同一时刻两次渲染一致、三种画幅）由 test:engine 的 T-TPL-3、4、5 检查；这里测 manifest 和纯函数。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { colorFor, finalPose, MAX_FROM, numberPose, ringDelay, ringPose, RING_TIME, schedule, SLAM_FROM, TITLE_SCALE } from '../../packages/templates/countdown/src/layout';
import { applyPreset, defaultParams, localizePresetParams, parseManifest, sameValue, sanitizeParams } from '../../packages/template-sdk/src/index';

const manifest = (() => {
  const r = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/countdown/manifest.json'), 'utf8')));
  if (!r.ok) throw new Error(`manifest invalid: ${JSON.stringify(r)}`);
  return r.manifest;
})();
const defs = manifest.params ?? [];
const def = (key: string) => defs.find((p) => p.key === key) as { min: number; max: number };

describe('T-TPL-C076 倒计时', () => {
  it('T-TPL-C076-1 manifest 合法，默认参数清洗后不变，分组第一个是 text，默认有两个音效；字号同标题命令', () => {
    expect(manifest.id).toBe('allay.builtin.countdown');
    expect(manifest.category).toBe('title');
    expect(manifest.tags?.[0]).toBe('text');
    const d = defaultParams(defs, { locale: 'zh-CN' });
    expect(sanitizeParams(defs, d)).toEqual(d);
    expect(d.tickSound).toBe('minecraft:block.note_block.hat');
    expect(d.goSound).toBe('minecraft:block.note_block.pling');
    expect(TITLE_SCALE).toBe(4);
    expect(def('from').max).toBe(MAX_FROM);
  });

  it('T-TPL-C076-2 总时长在所有合法参数下都在 0.1–30 秒之间', () => {
    const lo = schedule(60, def('from').min, def('interval').min, def('finalHold').min, def('outDuration').min);
    const hi = schedule(60, def('from').max, def('interval').max, def('finalHold').max, def('outDuration').max);
    expect(lo.duration).toBeGreaterThanOrEqual(0.1);
    expect(hi.duration).toBeLessThanOrEqual(30);
    // 低帧率下各时刻仍然按顺序
    for (const fps of [1, 10, 60]) {
      const s = schedule(fps, 1, 0.3, 0.3, 0.1);
      expect(s.numbers[0]).toBeGreaterThan(0);
      expect(s.finalStart).toBeLessThan(s.outStart);
      expect(s.outStart).toBeLessThan(s.outEnd);
      expect(s.outEnd).toBeLessThan(s.duration);
    }
  });

  it('T-TPL-C076-3 每个自带预设都能载入：值经过清洗后不变，英文下没有中文；有新年倒计时和强制 Unicode 字体预设', () => {
    expect(manifest.presets?.length).toBeGreaterThanOrEqual(2);
    for (const [preset, locale] of (manifest.presets ?? []).flatMap((p) => (['zh-CN', 'en'] as const).map((l) => [p, l] as const))) {
      const applied = applyPreset(defs, preset, { locale });
      for (const [k, v] of Object.entries(localizePresetParams(defs, preset.params, locale))) {
        expect(sameValue(applied[k], v), `${preset.key}.${k} (${locale})`).toBe(true);
        if (locale === 'en' && typeof v === 'string') expect(v, `${preset.key}.${k}`).not.toMatch(/\p{Script=Han}/u);
      }
      const s = schedule(60, applied.from as number, applied.interval as number, applied.finalHold as number, applied.outDuration as number);
      expect(s.duration).toBeLessThanOrEqual(30);
    }
    const ny = manifest.presets?.find((p) => p.key === 'new-year');
    expect(ny?.params.from).toBe(10);
    const fu = manifest.presets?.find((p) => p.key === 'force-unicode');
    expect((fu?.params.font as { family: string }).family).toBe('embedded:uniform');
  });

  it('T-TPL-C076-4 时间表：数字按间隔出现，最后一个词紧接着，首末各让出一帧', () => {
    const s = schedule(60, 3, 1, 1.2, 0.4);
    expect(s.duration).toBeCloseTo(4.6);
    expect(s.numbers).toHaveLength(3);
    expect(s.numbers[0]).toBeCloseTo(1 / 60);
    expect(s.numbers[2]! - s.numbers[1]!).toBeCloseTo(1);
    expect(s.finalStart).toBeCloseTo(3 + 1 / 60);
    expect(s.outStart).toBeCloseTo(4.2);
    expect(s.outEnd).toBeCloseTo(4.6 - 1 / 60);
  });

  it('T-TPL-C076-5 数字的动作：从大砸下来、出现时全透明，一格结束时全透明；中间不透明', () => {
    expect(numberPose(0, 1).scale).toBeCloseTo(SLAM_FROM);
    expect(numberPose(0, 1).alpha).toBe(0);
    expect(numberPose(-0.01, 1).alpha).toBe(0);
    expect(numberPose(1, 1).alpha).toBe(0);
    expect(numberPose(0.5, 1).alpha).toBe(1);
    // 砸下来时略微压过 1（回弹）
    const dip = Math.min(...Array.from({ length: 50 }, (_, i) => numberPose((i / 50) * 0.22, 1).scale));
    expect(dip).toBeLessThan(1);
    // 停留时慢慢变小
    expect(numberPose(0.8, 1).scale).toBeLessThan(numberPose(0.3, 1).scale);
  });

  it('T-TPL-C076-6 最后一个词：从小弹出来，停留时呼吸，退出时放大到 1.6 倍并淡出到 0', () => {
    expect(finalPose(0, 0).alpha).toBe(0);
    expect(finalPose(0, 0).scale).toBeCloseTo(0.2);
    expect(finalPose(0.5, 0).alpha).toBe(1);
    expect(finalPose(1, 1).alpha).toBe(0);
    expect(finalPose(1, 0.999).scale).toBeGreaterThan(1.5);
    // 波纹：在落定之后才开始，扩散后淡到 0
    expect(ringDelay(1)).toBeGreaterThan(0);
    expect(ringDelay(null)).toBeGreaterThan(0);
    expect(ringPose(-0.01).alpha).toBe(0);
    expect(ringPose(RING_TIME).alpha).toBe(0);
    expect(ringPose(RING_TIME / 2).scale).toBeGreaterThan(1);
  });

  it('T-TPL-C076-7 颜色：1、2、3 各一种，4 及以上一种', () => {
    const c = { high: '#FFFFFF', three: '#FF5555', two: '#FFAA00', one: '#FFFF55' };
    expect([10, 4, 3, 2, 1].map((n) => colorFor(n, c))).toEqual(['#FFFFFF', '#FFFFFF', '#FF5555', '#FFAA00', '#FFFF55']);
  });
});
