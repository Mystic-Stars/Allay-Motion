// 033 死亡画面 allay.builtin.death-screen 的验收测试（docs/template-catalog.md 第 2 节、docs/templates/death-screen.md）。
// 画面本身（首末帧透明、确定性、三种画幅）由 test:engine 的 T-TPL-3、4、5 检查；这里测 manifest 和纯函数。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { applyPreset, defaultParams, localizePresetParams, parseManifest, sameValue, sanitizeParams } from '../../packages/template-sdk/src/index';
import { linesOf, plainText } from '../../packages/templates/_lib/src/gui-kit';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { argb } from '../../packages/templates/_lib/src/ui-screen';
import { beats, buttonBox, CAUSE_Y, ENABLE_DELAY, GRADIENT_BOTTOM, GRADIENT_TOP, MAX_BUTTONS, NEEDED_H, SCORE_Y, TITLE_SCALE, TITLE_Y } from '../../packages/templates/death-screen/src/layout';

const manifest = (() => {
  const r = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/death-screen/manifest.json'), 'utf8')));
  if (!r.ok) throw new Error(`manifest invalid: ${JSON.stringify(r)}`);
  return r.manifest;
})();
const defs = manifest.params ?? [];

describe('T-TPL-C033 死亡画面', () => {
  it('T-TPL-C033-1 manifest 合法，默认参数清洗后不变；默认文字是游戏原文，开箱有死亡和点击音效', () => {
    expect(manifest.id).toBe('allay.builtin.death-screen');
    expect(manifest.category).toBe('overlay');
    expect(manifest.tags?.[0]).toBe('ui');
    for (const locale of ['zh-CN', 'en'] as const) {
      const d = defaultParams(defs, { locale });
      expect(sanitizeParams(defs, d)).toEqual(d);
      expect(linesOf(d.buttons, MAX_BUTTONS)).toHaveLength(2);
    }
    const en = defaultParams(defs, { locale: 'en' });
    expect(en.title).toBe('You Died!');
    expect(plainText(en.score as string)).toBe('Score: 0');
    expect(linesOf(en.buttons, 2)).toEqual(['Respawn', 'Title Screen']);
    const zh = defaultParams(defs, { locale: 'zh-CN' });
    expect(zh.title).toBe('你死了！');
    expect(linesOf(zh.buttons, 2)).toEqual(['重生', '标题屏幕']);
    expect(en.deathSound).toBe('minecraft:entity.player.death');
    expect(en.clickSound).toBe('minecraft:ui.button.click');
  });

  it('T-TPL-C033-2 每个自带预设都能载入：值经过清洗后不变，总时长在 0.1–30 秒；有极限模式和强制 Unicode 字体', () => {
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
    const hardcore = applyPreset(defs, manifest.presets!.find((p) => p.key === 'hardcore')!, { locale: 'en' });
    expect(hardcore.title).toBe('Game Over!');
    expect(linesOf(hardcore.buttons, 2)[0]).toBe('Spectate World');
    expect(manifest.presets?.some((p) => (p.params.titleFont as { family?: string } | undefined)?.family === 'embedded:uniform')).toBe(true);
  });

  it('T-TPL-C033-3 版式：渐变 0x60500000 → 0xA0803030；标题放大 2 倍在 y = 60；死因 85、分数 100；按钮 200 宽在 h/4 + 72、+ 96', () => {
    expect(argb(GRADIENT_TOP)).toEqual({ color: '#500000', alpha: 0x60 / 255 });
    expect(argb(GRADIENT_BOTTOM)).toEqual({ color: '#803030', alpha: 0xa0 / 255 });
    expect([TITLE_SCALE, TITLE_Y, CAUSE_Y, SCORE_Y]).toEqual([2, 60, 85, 100]);
    // 1920 × 1080、界面缩放 4：480 × 270
    expect(buttonBox(0, 480, 270)).toEqual({ x: 140, y: 67 + 72 });
    expect(buttonBox(1, 480, 270)).toEqual({ x: 140, y: 67 + 96 });
    // 奇数宽：左边按 w/2 向下取整
    expect(buttonBox(0, 383, 215).x).toBe(91);
    // 要的高度能放下第二个按钮
    expect(Math.floor(NEEDED_H / 4) + 96 + 20).toBeLessThanOrEqual(NEEDED_H);
  });

  it('T-TPL-C033-4 节拍：按钮在画面出现 1 秒（20 刻）后才可用，之后悬停，退出前点下；停留很短时也按顺序', () => {
    const win = overlayWindows(60, 0.3, 3.5, 0.3);
    const b = beats(win.in.start, win.in.end, win.out.start, true, true);
    expect(b.open).toBe(win.in.start);
    expect(b.enableAt).toBeCloseTo(win.in.start + ENABLE_DELAY);
    expect(b.hoverAt).toBeCloseTo(b.enableAt + 0.5);
    expect(b.clickAt).toBeCloseTo(win.out.start - 0.15);
    expect(beats(win.in.start, win.in.end, win.out.start, false, true)).toMatchObject({ hoverAt: null, clickAt: null });
    expect(beats(win.in.start, win.in.end, win.out.start, true, false).clickAt).toBeNull();
    for (const hold of [0.5, 1, 2]) {
      const w = overlayWindows(30, 0.05, hold, 0.05);
      const s = beats(w.in.start, w.in.end, w.out.start, true, true);
      expect(s.enableAt).toBeGreaterThan(s.open);
      expect(s.enableAt).toBeLessThan(w.out.start);
      expect(s.hoverAt!).toBeGreaterThanOrEqual(s.enableAt);
      expect(s.clickAt!).toBeGreaterThan(s.hoverAt!);
      expect(s.clickAt!).toBeLessThanOrEqual(w.out.start);
    }
  });
});
