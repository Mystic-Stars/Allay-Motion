// 035 片尾滚动 allay.builtin.end-credits 的验收测试（docs/template-catalog.md 第 2 节、docs/templates/end-credits.md）。
// 画面本身（首末帧透明、确定性、三种画幅）由 test:engine 的 T-TPL-3、4、5 检查；这里测 manifest 和纯函数。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { applyPreset, defaultParams, localizePresetParams, parseManifest, sameValue, sanitizeParams } from '../../packages/template-sdk/src/index';
import { START_FRACTION, BG_BRIGHTNESS, BG_SPEED, BG_TILE, contentHeight, GAME_SPEED, LINE_H, lineTop, lineVisible, LOGO_BLOCK, MAX_LINES, parseCredits, scrollAt, scrollSpeed } from '../../packages/templates/end-credits/src/layout';

const manifest = (() => {
  const r = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/end-credits/manifest.json'), 'utf8')));
  if (!r.ok) throw new Error(`manifest invalid: ${JSON.stringify(r)}`);
  return r.manifest;
})();
const defs = manifest.params ?? [];

describe('T-TPL-C035 片尾滚动', () => {
  it('T-TPL-C035-1 manifest 合法，默认参数清洗后不变；默认不显示游戏标志、没有标志图片', () => {
    expect(manifest.id).toBe('allay.builtin.end-credits');
    expect(manifest.category).toBe('title');
    expect(manifest.tags?.[0]).toBe('ui');
    for (const locale of ['zh-CN', 'en'] as const) {
      const d = defaultParams(defs, { locale });
      expect(sanitizeParams(defs, d)).toEqual(d);
      expect(d.showLogo).toBe(false);
      expect(d.logoImage).toBe('');
      const kinds = parseCredits(d.text as string).map((l) => l.kind);
      expect(kinds[0]).toBe('header');
      expect(kinds).toContain('pair');
    }
  });

  it('T-TPL-C035-2 每个自带预设都能载入：值经过清洗后不变，总时长在 0.1–30 秒', () => {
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
    expect(manifest.presets?.some((p) => (p.params.font as { family?: string } | undefined)?.family === 'embedded:uniform')).toBe(true);
  });

  it('T-TPL-C035-3 文字格式：“# ”是章节标题，“左 | 右”分两栏，空行保留，最多 200 行', () => {
    expect(parseCredits('# 主演\nSteve\n\n剪辑 | 我\n|只有右边\n## 两个井号')).toEqual([
      { kind: 'header', text: '主演', name: '' },
      { kind: 'line', text: 'Steve', name: '' },
      { kind: 'blank', text: '', name: '' },
      { kind: 'pair', text: '剪辑', name: '我' },
      { kind: 'pair', text: '', name: '只有右边' },
      { kind: 'header', text: '两个井号', name: '' },
    ]);
    expect(parseCredits(Array.from({ length: 300 }, () => 'x').join('\n'))).toHaveLength(MAX_LINES);
  });

  it('T-TPL-C035-4 版式与滚动：行距 12；有标志时先空 100；按时长滚完时最后一行在结尾刚离开画面；背景一块 64、速度一半、亮度 96/255', () => {
    expect(LINE_H).toBe(12);
    expect(lineTop(3, false)).toBe(36);
    expect(lineTop(0, true)).toBe(LOGO_BLOCK);
    expect(contentHeight(10, false)).toBe(120);
    const guiH = 270;
    const v = scrollSpeed(true, 0, 120, guiH, 13);
    // 内容上边从画面高度的 70% 处开始，走过 contentH + 0.7 guiH 后整段在画面上面
    expect(START_FRACTION).toBe(0.7);
    expect(scrollAt(13, 0, v)).toBeCloseTo(120 + guiH * START_FRACTION);
    expect(scrollSpeed(false, 10, 120, guiH, 13)).toBe(10);
    expect(GAME_SPEED).toBe(10);
    expect(scrollAt(-1, 0, 10)).toBe(0);
    expect([lineVisible(-12, guiH), lineVisible(-11, guiH), lineVisible(269, guiH), lineVisible(270, guiH)]).toEqual([false, true, true, false]);
    expect([BG_TILE, BG_SPEED, BG_BRIGHTNESS]).toEqual([64, 0.5, 96 / 255]);
  });
});
