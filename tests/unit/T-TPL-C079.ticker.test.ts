// 079 滚动横幅 allay.builtin.ticker 的验收测试（docs/template-catalog.md 第 2 节、docs/templates/ticker.md）。
// 画面本身（首末帧透明、同一时刻两次渲染一致、三种画幅）由 test:engine 的 T-TPL-3、4、5 检查；这里测 manifest 和纯函数。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { barTop, copyLeft, firstCopy, hiddenFraction, labelOpen, loopsSpeed, repeatsFor, scrolled } from '../../packages/templates/ticker/src/layout';
import { applyPreset, defaultParams, localizePresetParams, parseManifest, sameValue, sanitizeParams } from '../../packages/template-sdk/src/index';

const manifest = (() => {
  const r = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/ticker/manifest.json'), 'utf8')));
  if (!r.ok) throw new Error(`manifest invalid: ${JSON.stringify(r)}`);
  return r.manifest;
})();
const defs = manifest.params ?? [];
const range = (key: string): [number, number] => {
  const d = defs.find((p) => p.key === key) as { min: number; max: number };
  return [d.min, d.max];
};

describe('T-TPL-C079 滚动横幅', () => {
  it('T-TPL-C079-1 manifest 合法，默认参数清洗后不变，分组第一个是 text，总时长在 0.1–30 秒', () => {
    expect(manifest.id).toBe('allay.builtin.ticker');
    expect(manifest.category).toBe('overlay');
    expect(manifest.tags?.[0]).toBe('text');
    const d = defaultParams(defs, { locale: 'zh-CN' });
    expect(sanitizeParams(defs, d)).toEqual(d);
    expect(manifest.timeline?.segments.map((s) => s.param)).toEqual(['inDuration', 'hold', 'outDuration']);
    expect(d.bgOpacity).toBe(0.5);
    const [i0, i1] = range('inDuration');
    const [h0, h1] = range('hold');
    const [o0, o1] = range('outDuration');
    expect(i0 + h0 + o0).toBeGreaterThanOrEqual(0.1);
    expect(i1 + h1 + o1).toBeLessThanOrEqual(30);
  });

  it('T-TPL-C079-2 每个自带预设都能载入：值经过清洗后不变，英文下没有中文；有强制 Unicode 字体预设', () => {
    expect(manifest.presets?.length).toBeGreaterThanOrEqual(2);
    for (const [preset, locale] of (manifest.presets ?? []).flatMap((p) => (['zh-CN', 'en'] as const).map((l) => [p, l] as const))) {
      const applied = applyPreset(defs, preset, { locale });
      for (const [k, v] of Object.entries(localizePresetParams(defs, preset.params, locale))) {
        expect(sameValue(applied[k], v), `${preset.key}.${k} (${locale})`).toBe(true);
        if (locale === 'en' && typeof v === 'string') expect(v, `${preset.key}.${k}`).not.toMatch(/\p{Script=Han}/u);
      }
    }
    const fu = manifest.presets?.find((p) => p.key === 'force-unicode');
    expect((fu?.params.font as { family: string }).family).toBe('embedded:uniform');
  });

  it('T-TPL-C079-3 进入和退出：首末完全出画，停留时完全在画里；标签在横幅之后展开、之前收起', () => {
    expect(hiddenFraction(0, 0)).toBe(1);
    expect(hiddenFraction(1, 0)).toBe(0);
    expect(hiddenFraction(1, 1)).toBe(1);
    // 退出的前 30% 横幅不动（这时标签在收）
    expect(hiddenFraction(1, 0.3)).toBe(0);
    expect(labelOpen(0.4, 0)).toBe(0);
    expect(labelOpen(1, 0)).toBe(1);
    expect(labelOpen(1, 0.5)).toBe(0);
    expect(barTop('top', 216, 14)).toBe(0);
    expect(barTop('bottom', 216, 14)).toBe(202);
  });

  it('T-TPL-C079-4 连续循环：两块首尾相接就盖满可见区，滚过一个周期后画面相同（无缝）', () => {
    const view = 360;
    const unitW = 70;
    const k = repeatsFor(view, unitW);
    expect(k).toBe(6);
    const period = k * unitW;
    expect(period).toBeGreaterThanOrEqual(view);
    const right = 384;
    const left = right - view;
    // 任意时刻：j0、j0 + 1 两块覆盖 [left, right]（文字已经滚满以后）
    for (const s of [view, view + 1, 500, 777.7, 1234.5, 5000]) {
      const j0 = firstCopy(s, view, period);
      const a = copyLeft(j0, right, period, s);
      const b = copyLeft(j0 + 1, right, period, s);
      expect(a).toBeLessThanOrEqual(left + 1e-9);
      expect(a + period).toBeGreaterThan(left);
      expect(b).toBe(a + period);
      expect(b + period).toBeGreaterThanOrEqual(right);
    }
    // 周期性：s 和 s + period 下可见的那块左边位置相同
    const s = 2000;
    const x1 = copyLeft(firstCopy(s, view, period), right, period, s);
    const x2 = copyLeft(firstCopy(s + period, view, period), right, period, s + period);
    expect(x2).toBeCloseTo(x1);
    // 开始时第 0 块在右边缘外，之前没有东西
    expect(firstCopy(0, view, period)).toBe(0);
    expect(copyLeft(0, right, period, 0)).toBe(right);
    expect(scrolled(1, 2, 60)).toBe(0);
    expect(scrolled(3, 2, 60)).toBe(60);
  });

  it('T-TPL-C079-5 滚 n 遍：停留结束时最后一遍的末尾正好到可见区的左边', () => {
    const view = 300;
    const period = 90;
    const last = 70;
    const right = 340;
    const n = 3;
    const time = 8;
    const v = loopsSpeed(n, view, period, last, time);
    const s = v * time;
    expect(copyLeft(n - 1, right, period, s) + last).toBeCloseTo(right - view);
  });
});
