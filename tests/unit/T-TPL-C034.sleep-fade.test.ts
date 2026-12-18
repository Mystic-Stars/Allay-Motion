// 034 入睡 allay.builtin.sleep-fade 的验收测试（docs/template-catalog.md 第 2 节、docs/templates/sleep-fade.md）。
// 画面本身（首末帧透明、剪辑点不透明、确定性、三种画幅）由 test:engine 的 T-TPL-3、4、5 检查；这里测 manifest 和纯函数。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { applyPreset, defaultParams, localizePresetParams, parseManifest, sameValue, sanitizeParams } from '../../packages/template-sdk/src/index';
import { transitionWindows } from '../../packages/templates/_lib/src/timing';
import { actionbarTop, chatInput, cursorOn, GAME_MAX_ALPHA, GAME_PART, leaveButton, NEEDED_H, SLEEP_COLOR, sleepAlpha } from '../../packages/templates/sleep-fade/src/layout';

const manifest = (() => {
  const r = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/sleep-fade/manifest.json'), 'utf8')));
  if (!r.ok) throw new Error(`manifest invalid: ${JSON.stringify(r)}`);
  return r.manifest;
})();
const defs = manifest.params ?? [];

describe('T-TPL-C034 入睡', () => {
  it('T-TPL-C034-1 manifest 合法，默认参数清洗后不变；默认文字是游戏原文', () => {
    expect(manifest.id).toBe('allay.builtin.sleep-fade');
    expect(manifest.category).toBe('transition');
    expect(manifest.tags?.[0]).toBe('ui');
    for (const locale of ['zh-CN', 'en'] as const) {
      const d = defaultParams(defs, { locale });
      expect(sanitizeParams(defs, d)).toEqual(d);
    }
    const en = defaultParams(defs, { locale: 'en' });
    expect(en.buttonText).toBe('Leave Bed');
    expect(en.line).toBe('1/1 players sleeping');
    const zh = defaultParams(defs, { locale: 'zh-CN' });
    expect(zh.buttonText).toBe('起床');
    expect(zh.line).toBe('1/1名玩家已入睡');
  });

  it('T-TPL-C034-2 每个自带预设都能载入：值经过清洗后不变，总时长在 0.1–30 秒；有游戏原速和强制 Unicode 字体', () => {
    for (const preset of manifest.presets ?? []) {
      for (const locale of ['zh-CN', 'en'] as const) {
        const applied = applyPreset(defs, preset, { locale });
        for (const [k, v] of Object.entries(localizePresetParams(defs, preset.params, locale))) {
          expect(sameValue(applied[k], v), `${preset.key}.${k} (${locale})`).toBe(true);
          if (locale === 'en' && typeof v === 'string') expect(v, `${preset.key}.${k}`).not.toMatch(/[㐀-鿿]/);
        }
        const total = (applied.inDuration as number) + (applied.hold as number) + (applied.outDuration as number);
        expect(total).toBeGreaterThanOrEqual(0.1);
        expect(total).toBeLessThanOrEqual(30);
      }
    }
    const game = applyPreset(defs, manifest.presets!.find((p) => p.key === 'game-speed')!, { locale: 'en' });
    // 游戏里 100 刻睡着、10 刻醒来
    expect([game.inDuration, game.outDuration]).toEqual([100 / 20, 10 / 20]);
    expect(manifest.presets?.some((p) => (p.params.chatFont as { family?: string } | undefined)?.family === 'embedded:uniform')).toBe(true);
  });

  it('T-TPL-C034-3 渐暗：颜色 0x101020，前 85% 照游戏线性升到 220/255，最后补到全不透明；单调', () => {
    expect(SLEEP_COLOR).toBe('#101020');
    expect(sleepAlpha(0)).toBe(0);
    expect(sleepAlpha(GAME_PART)).toBeCloseTo(GAME_MAX_ALPHA);
    expect(sleepAlpha(GAME_PART / 2)).toBeCloseTo((220 / 255) / 2);
    expect(sleepAlpha(1)).toBe(1);
    let prev = -1;
    for (let p = 0; p <= 1.0001; p += 0.01) {
      const a = sleepAlpha(p);
      expect(a).toBeGreaterThanOrEqual(prev);
      prev = a;
    }
  });

  it('T-TPL-C034-4 剪辑点前后一帧完全不透明（进入完成、退出未开始）', () => {
    for (const fps of [24, 30, 60]) {
      const w = transitionWindows(fps, 2, 0.6, 1);
      const pad = 1 / fps;
      expect(w.in.end).toBeLessThanOrEqual(w.cutTime - pad + 1e-9);
      expect(w.out.start).toBeGreaterThanOrEqual(w.cutTime + pad - 1e-9);
    }
  });

  it('T-TPL-C034-5 版式：按钮 200 宽在 (w/2 − 100, h − 40)；输入框 (2, h − 14)–(w − 2, h − 2)；动作栏上边 h − 72；光标每 300 毫秒亮灭', () => {
    expect(leaveButton(480, 270)).toEqual({ x: 140, y: 230 });
    expect(chatInput(480, 270)).toEqual({ x: 2, y: 256, w: 476, h: 12, textX: 4, textY: 258 });
    expect(actionbarTop(270)).toBe(198);
    // 动作栏在按钮上面，要的高度放得下
    expect(actionbarTop(NEEDED_H) + 9).toBeLessThan(leaveButton(208, NEEDED_H).y);
    expect([cursorOn(0), cursorOn(0.29), cursorOn(0.31), cursorOn(0.61)]).toEqual([true, true, false, true]);
  });
});
