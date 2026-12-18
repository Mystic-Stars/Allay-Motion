// 080 订阅按钮 allay.builtin.subscribe-button 的验收测试（docs/template-catalog.md 第 2 节、docs/templates/subscribe-button.md）。
// 画面本身（首末帧透明、确定性、三种画幅）由 test:engine 的 T-TPL-3、4、5 检查；这里测 manifest 和纯函数。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { BELL, BUTTON_H, bellAngle, CURSOR_ROWS, cursorOffset, cursorRuns, inButton, MIN_BUTTON_W, panelLayout, pressScale, slideState, timeline } from '../../packages/templates/subscribe-button/src/layout';
import { applyPreset, defaultParams, localizePresetParams, parseManifest, sameValue, sanitizeParams } from '../../packages/template-sdk/src/index';

const manifest = (() => {
  const r = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/subscribe-button/manifest.json'), 'utf8')));
  if (!r.ok) throw new Error(`manifest invalid: ${JSON.stringify(r)}`);
  return r.manifest;
})();
const defs = manifest.params ?? [];

describe('T-TPL-C080 订阅按钮', () => {
  it('T-TPL-C080-1 manifest 合法，默认参数清洗后不变；默认文字是“订阅 / 已订阅”，名字和标签里没有视频平台的名字', () => {
    expect(manifest.id).toBe('allay.builtin.subscribe-button');
    expect(manifest.category).toBe('overlay');
    expect(manifest.tags?.[0]).toBe('channel');
    const d = defaultParams(defs, { locale: 'zh-CN' });
    expect(sanitizeParams(defs, d)).toEqual(d);
    expect(d.label).toBe('订阅');
    expect(d.labelAfter).toBe('已订阅');
    expect(defaultParams(defs, { locale: 'en' }).label).toBe('Subscribe');
    expect(d.clickSound).toBe('minecraft:ui.button.click');
    expect(d.bellSound).toBe('minecraft:block.bell.use');
    expect(manifest.timeline?.segments.map((s) => s.param)).toEqual(['inDuration', 'hold', 'outDuration']);
    expect(JSON.stringify(manifest)).not.toMatch(/youtube|bilibili|twitch|油管|哔哩/i);
  });

  it('T-TPL-C080-2 每个自带预设都能载入，时长在 0.1–30 秒之间', () => {
    const keys = (manifest.presets ?? []).map((p) => p.key);
    expect(keys).toEqual(expect.arrayContaining(['follow', 'corner-auto', 'join-no-bell', 'force-unicode']));
    for (const [preset, locale] of (manifest.presets ?? []).flatMap((p) => (['zh-CN', 'en'] as const).map((l) => [p, l] as const))) {
      const applied = applyPreset(defs, preset, { locale });
      for (const [k, v] of Object.entries(localizePresetParams(defs, preset.params, locale))) {
        expect(sameValue(applied[k], v), `${preset.key}.${k} (${locale})`).toBe(true);
        if (locale === 'en' && typeof v === 'string') expect(v, `${preset.key}.${k}`).not.toMatch(/[㐀-鿿]/);
      }
      const total = (applied.inDuration as number) + (applied.hold as number) + (applied.outDuration as number);
      expect(total).toBeGreaterThanOrEqual(0.1);
      expect(total).toBeLessThanOrEqual(30);
    }
  });

  it('T-TPL-C080-3 版式：按钮 20 高、宽跟着长的那段文字走（偶数、至少 64），钟 16 × 16 在右边竖直居中', () => {
    const l = panelLayout(30, 45, true);
    expect(l.height).toBe(BUTTON_H);
    expect(l.buttonW).toBe(70);
    expect(l.buttonW % 2).toBe(0);
    expect(l.width).toBe(70 + 4 + BELL);
    expect(l.bellY).toBe(2);
    expect(panelLayout(10, 0, false)).toMatchObject({ buttonW: MIN_BUTTON_W, width: MIN_BUTTON_W });
    expect(panelLayout(41, 0, false).buttonW).toBe(66);
  });

  it('T-TPL-C080-4 时间：指针先走到按钮上再按下；钟在按下之后摇 50 刻（角度 = sin(f/π)/(4 + f/3)）', () => {
    const tl = timeline(0.5, 2.6, 0.45, true);
    expect(tl.press).toBeCloseTo(0.5 + 2.6 * 0.45);
    expect(tl.cursorArrive).toBeLessThan(tl.press);
    expect(tl.cursorStart).toBeGreaterThanOrEqual(0.5);
    // pressAt = 0 也不早于指针到达
    const early = timeline(0.5, 2.6, 0, true);
    expect(early.cursorStart).toBeCloseTo(0.5);
    expect(early.press - early.cursorStart).toBeCloseTo(0.8);
    expect(timeline(0.5, 2.6, 0, false).press).toBeCloseTo(0.5);
    expect(bellAngle(0)).toBe(0);
    expect(bellAngle(50)).toBe(0);
    expect(bellAngle(5)).toBeCloseTo(Math.sin(5 / Math.PI) / (4 + 5 / 3));
    expect(Math.abs(bellAngle(5))).toBeGreaterThan(Math.abs(bellAngle(40)));
  });

  it('T-TPL-C080-5 指针到达时尖端在按钮里，进场前在按钮外；按下前后整体缩一下；进出两端全透明', () => {
    const w = 70;
    const tl = timeline(0.5, 2.6, 0.45, true);
    const from: [number, number] = [w / 2 + 36, 30];
    const at = (t: number) => {
      const [x, y] = cursorOffset(t, tl, from);
      return inButton(w / 2 + x, BUTTON_H / 2 + y, w);
    };
    expect(at(tl.cursorStart)).toBe(false);
    expect(at(tl.cursorArrive)).toBe(true);
    expect(at(tl.press)).toBe(true);
    expect(pressScale(tl.press, tl.press)).toBe(1);
    expect(pressScale(tl.press + 0.06, tl.press)).toBeCloseTo(0.94);
    expect(slideState(0, 0).opacity).toBe(0);
    expect(slideState(1, 1).opacity).toBe(0);
    expect(slideState(1, 0)).toEqual({ dy: 0, opacity: 1 });
  });

  it('T-TPL-C080-6 指针图案：16 行、尖端在左上角，连成的段覆盖每个非空格', () => {
    expect(CURSOR_ROWS).toHaveLength(16);
    expect(CURSOR_ROWS[0]![0]).toBe('X');
    const filled = CURSOR_ROWS.join('').replace(/\./g, '').length;
    expect(cursorRuns().reduce((s, r) => s + r[2], 0)).toBe(filled);
  });
});
