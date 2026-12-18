// 037 游戏菜单 allay.builtin.pause-menu 的验收测试（docs/template-catalog.md 第 2 节、docs/templates/pause-menu.md）。
// 画面本身（首末帧透明、确定性、三种画幅）由 test:engine 的 T-TPL-3、4、5 检查；这里测 manifest 和纯函数。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { applyPreset, defaultParams, localizePresetParams, parseManifest, sameValue, sanitizeParams } from '../../packages/template-sdk/src/index';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { beats, buttonBoxes, FULL_W, gridHeight, HALF_W, MAX_ROWS, neededSize, parseRows, TITLE_Y } from '../../packages/templates/pause-menu/src/layout';

const manifest = (() => {
  const r = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/pause-menu/manifest.json'), 'utf8')));
  if (!r.ok) throw new Error(`manifest invalid: ${JSON.stringify(r)}`);
  return r.manifest;
})();
const defs = manifest.params ?? [];

describe('T-TPL-C037 游戏菜单', () => {
  it('T-TPL-C037-1 manifest 合法，默认参数清洗后不变；默认文字是游戏里的原文，开箱有点击音效', () => {
    expect(manifest.id).toBe('allay.builtin.pause-menu');
    expect(manifest.category).toBe('overlay');
    expect(manifest.tags?.[0]).toBe('ui');
    for (const locale of ['zh-CN', 'en'] as const) {
      const d = defaultParams(defs, { locale });
      expect(sanitizeParams(defs, d)).toEqual(d);
      expect(parseRows(d.buttons as string).map((r) => r.length)).toEqual([1, 2, 2, 2, 1]);
    }
    const en = defaultParams(defs, { locale: 'en' });
    expect(en.title).toBe('Game Menu');
    expect(parseRows(en.buttons as string)[0]).toEqual(['Back to Game']);
    expect(defaultParams(defs, { locale: 'zh-CN' }).title).toBe('游戏菜单');
    expect(en.clickSound).toBe('minecraft:ui.button.click');
    expect((en.titleFont as { family: string }).family).toBe('embedded:default');
  });

  it('T-TPL-C037-2 每个自带预设都能载入：值经过清洗后不变，总时长在 0.1–30 秒', () => {
    expect(manifest.presets?.length).toBeGreaterThanOrEqual(2);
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
    expect(manifest.presets?.some((p) => (p.params.buttonFont as { family?: string } | undefined)?.family === 'embedded:uniform')).toBe(true);
  });

  it('T-TPL-C037-3 一排一个或两个按钮，最多 8 排，空行忽略', () => {
    expect(parseRows('A\n\nB | C\n D |  \nE | F | G')).toEqual([['A'], ['B', 'C'], ['D'], ['E', 'F']]);
    expect(parseRows(Array.from({ length: 12 }, (_, i) => `b${i}`).join('\n'))).toHaveLength(MAX_ROWS);
    expect(parseRows('')).toEqual([]);
  });

  it('T-TPL-C037-4 版式：整行 204、半行 98，间距 4；顶上一行离格子上边 50，格子停在剩余高度的 1/4', () => {
    const rows = parseRows('a\nb | c\nd | e\nf | g\nh');
    // 1920 × 1080、界面缩放 4：480 × 270
    expect(gridHeight(5)).toBe(166);
    const boxes = buttonBoxes(rows, 480, 270);
    const y0 = Math.floor((270 - 166) / 4);
    const x0 = Math.floor((480 - 212) / 2);
    expect(boxes[0]).toEqual({ x: x0 + 4, y: y0 + 50, w: FULL_W, label: 'a', index: 1 });
    expect(boxes[1]).toMatchObject({ x: x0 + 4, y: y0 + 74, w: HALF_W });
    expect(boxes[2]).toMatchObject({ x: x0 + 110, y: y0 + 74, w: HALF_W });
    // 两个半宽按钮之间 8，和整行的右边对齐
    expect(boxes[2]!.x + HALF_W).toBe(boxes[0]!.x + FULL_W);
    expect(boxes[2]!.x - (boxes[1]!.x + HALF_W)).toBe(8);
    expect(boxes.at(-1)).toMatchObject({ y: y0 + 50 + 4 * 24, w: FULL_W, index: 8 });
    // 标题在第一排按钮上面
    expect(TITLE_Y + 9).toBeLessThan(boxes[0]!.y);
    expect(neededSize(5)).toEqual({ width: 220, height: 174 });
  });

  it('T-TPL-C037-5 节拍：进入完成后开始悬停，退出前点下；停留很短时也不越过退出', () => {
    const win = overlayWindows(60, 0.15, 3, 0.15);
    const b = beats(win.in.end, win.out.start, true);
    expect(b.hoverAt).toBeCloseTo(0.55);
    expect(b.clickAt).toBeCloseTo(win.out.start - 0.12);
    expect(beats(win.in.end, win.out.start, false).clickAt).toBeNull();
    for (const hold of [0.3, 0.5, 1]) {
      const w = overlayWindows(30, 0.05, hold, 0.05);
      const s = beats(w.in.end, w.out.start, true);
      expect(s.hoverAt).toBeGreaterThanOrEqual(w.in.end);
      expect(s.clickAt!).toBeGreaterThan(s.hoverAt);
      expect(s.clickAt!).toBeLessThanOrEqual(w.out.start);
    }
  });
});
