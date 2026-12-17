// 036 主菜单 allay.builtin.title-panorama 的验收测试（docs/template-catalog.md 第 2 节、docs/templates/title-panorama.md）。
// 画面本身（首末帧透明、确定性、三种画幅）由 test:engine 的 T-TPL-3、4、5 检查；这里测 manifest 和纯函数。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { applyPreset, defaultParams, localizePresetParams, parseManifest, sameValue, sanitizeParams } from '../../packages/template-sdk/src/index';
import { PANORAMA_FACES, PANORAMA_FOV, PANORAMA_PITCH } from '../../packages/templates/_lib/src/ui-panorama';
import { buttonBoxes, FIRST_ROW, introAlpha, LOGO_W, menuHeight, neededSize, parseMenu, SPLASH_ANGLE, SPLASH_COLOR, splashScale } from '../../packages/templates/title-panorama/src/layout';

const manifest = (() => {
  const r = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/title-panorama/manifest.json'), 'utf8')));
  if (!r.ok) throw new Error(`manifest invalid: ${JSON.stringify(r)}`);
  return r.manifest;
})();
const defs = manifest.params ?? [];

describe('T-TPL-C036 主菜单', () => {
  it('T-TPL-C036-1 manifest 合法，默认参数清洗后不变；默认不显示游戏标志，按钮是游戏里的原文', () => {
    expect(manifest.id).toBe('allay.builtin.title-panorama');
    expect(manifest.category).toBe('title');
    expect(manifest.tags?.[0]).toBe('ui');
    for (const locale of ['zh-CN', 'en'] as const) {
      const d = defaultParams(defs, { locale });
      expect(sanitizeParams(defs, d)).toEqual(d);
      expect(d.showLogo).toBe(false);
      expect(parseMenu(d.buttons as string).map((r) => [r.labels.length, r.gapBefore])).toEqual([
        [1, 0],
        [1, 0],
        [1, 0],
        [2, 12],
      ]);
    }
    expect(parseMenu(defaultParams(defs, { locale: 'en' }).buttons as string)[0]!.labels).toEqual(['Singleplayer']);
    expect(parseMenu(defaultParams(defs, { locale: 'zh-CN' }).buttons as string)[3]!.labels).toEqual(['选项…', '退出游戏']);
  });

  it('T-TPL-C036-2 每个自带预设都能载入：值经过清洗后不变，总时长在 0.1–30 秒', () => {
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
    // 参数的上限组合也不超过 30 秒
    const max = (key: string) => (defs.find((d) => d.key === key) as { max: number }).max;
    expect(max('inDuration') + max('hold') + max('outDuration')).toBeLessThanOrEqual(30);
    expect(manifest.presets?.some((p) => p.params.showLogo === true)).toBe(true);
    expect(manifest.presets?.some((p) => (p.params.titleFont as { family?: string } | undefined)?.family === 'embedded:uniform')).toBe(true);
  });

  it('T-TPL-C036-3 按钮版式：第一行 h/4 + 48，行距 24，空行多空 12；整行 200、半行 98 中间空 4', () => {
    const rows = parseMenu('a\nb\nc\n\nd | e');
    // 1920 × 1080、界面缩放 4：480 × 270，h/4 = 67
    const boxes = buttonBoxes(rows, 480, 270);
    expect(boxes.map((b) => b.y)).toEqual([115, 139, 163, 199, 199]);
    expect(boxes[0]).toMatchObject({ x: 140, w: 200 });
    expect(boxes[3]).toMatchObject({ x: 140, w: 98, label: 'd', index: 4 });
    expect(boxes[4]).toMatchObject({ x: 242, w: 98, label: 'e', index: 5 });
    expect(boxes[4]!.x + 98).toBe(boxes[0]!.x + 200);
    expect(menuHeight(rows)).toBe(3 * 24 + 12 + 20);
    // 开头的空行不算，多个空行累加
    expect(parseMenu('\n\na\n\n\nb').map((r) => r.gapBefore)).toEqual([0, 24]);
  });

  it('T-TPL-C036-4 要的高度能让按钮区的底在左下角那行字上面；宽能放下标题区', () => {
    const rows = parseMenu('a\nb\nc\n\nd | e');
    const need = neededSize(rows);
    expect(need.width).toBeGreaterThanOrEqual(LOGO_W);
    const h = need.height;
    expect(Math.floor(h / 4) + FIRST_ROW + menuHeight(rows)).toBeLessThanOrEqual(h - 10);
  });

  it('T-TPL-C036-5 标语：黄色、斜 20°，一秒胀缩两次，越长越小', () => {
    expect(SPLASH_COLOR).toBe('#FFFF00');
    expect(SPLASH_ANGLE).toBe(-20);
    const w = 68;
    expect(splashScale(0, w)).toBeCloseTo(1.8);
    expect(splashScale(0.25, w)).toBeCloseTo(1.7);
    expect(splashScale(0.5, w)).toBeCloseTo(1.8);
    expect(splashScale(1.25, w)).toBeCloseTo(splashScale(0.25, w));
    expect(splashScale(0, 168)).toBeLessThan(splashScale(0, 68));
  });

  it('T-TPL-C036-6 进入：全景图在前一半淡入，界面在后一半淡入；全景图是 85°、俯 10° 的六面', () => {
    expect(introAlpha(0)).toEqual({ panorama: 0, widgets: 0 });
    expect(introAlpha(0.25)).toEqual({ panorama: 0.5, widgets: 0 });
    expect(introAlpha(0.5)).toEqual({ panorama: 1, widgets: 0 });
    expect(introAlpha(0.75)).toEqual({ panorama: 1, widgets: 0.5 });
    expect(introAlpha(1)).toEqual({ panorama: 1, widgets: 1 });
    expect([PANORAMA_FOV, PANORAMA_PITCH, PANORAMA_FACES.length]).toEqual([85, 10, 6]);
  });
});
