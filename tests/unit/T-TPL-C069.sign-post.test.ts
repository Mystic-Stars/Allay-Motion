// 069 告示牌 allay.builtin.sign-post 的验收测试（docs/template-catalog.md 第 2 节、docs/templates/sign-post.md）。
// 画面本身（首末帧透明、确定性、三种画幅）由 test:engine 的 T-TPL-3、4、5 检查；这里测 manifest 和纯函数。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DYE_TEXT, fitTexel, HANGING, lineTop, signColors, STANDING, typedCounts, typingSpeed, wobble, WOODS } from '../../packages/templates/sign-post/src/layout';
import { applyPreset, defaultParams, localizePresetParams, parseManifest, sameValue, sanitizeParams } from '../../packages/template-sdk/src/index';

const manifest = (() => {
  const r = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/sign-post/manifest.json'), 'utf8')));
  if (!r.ok) throw new Error(`manifest invalid: ${JSON.stringify(r)}`);
  return r.manifest;
})();
const defs = manifest.params ?? [];
const enumValues = (key: string) => {
  const d = defs.find((p) => p.key === key);
  return d?.type === 'enum' ? d.options.map((o) => o.value) : [];
};

describe('T-TPL-C069 告示牌', () => {
  it('T-TPL-C069-1 manifest 合法，默认参数清洗后不变，木种和染料的选项与代码的表一致', () => {
    expect(manifest.id).toBe('allay.builtin.sign-post');
    expect(manifest.category).toBe('overlay');
    expect(manifest.tags?.[0]).toBe('text');
    const d = defaultParams(defs, { locale: 'zh-CN' });
    expect(sanitizeParams(defs, d)).toEqual(d);
    expect(manifest.timeline?.segments.map((s) => s.param)).toEqual(['inDuration', 'hold', 'outDuration']);
    expect(enumValues('wood').sort()).toEqual([...WOODS].sort());
    expect(enumValues('dye').sort()).toEqual(Object.keys(DYE_TEXT).sort());
    expect(d.sound).toBe('minecraft:block.wood.place');
    // 告示牌上的字不带阴影
    expect((d.font as { shadow: boolean }).shadow).toBe(false);
    // 默认四行（第一、四行空着）
    expect((d.lines as string).split('\n')).toHaveLength(4);
  });

  it('T-TPL-C069-2 每个自带预设都能载入，时长在 0.1–30 秒之间', () => {
    expect(manifest.presets?.length).toBeGreaterThanOrEqual(2);
    expect(manifest.presets?.some((p) => (p.params.font as { family?: string } | undefined)?.family === 'embedded:uniform')).toBe(true);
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

  it('T-TPL-C069-3 贴图区域：立式牌面 24 × 12、木棍 2 × 14；悬挂式牌面 14 × 10；都在 64 × 32 的贴图里', () => {
    expect(STANDING.board).toEqual([2, 2, 24, 12]);
    expect(STANDING.stick).toEqual([2, 16, 2, 14]);
    expect(HANGING.board).toEqual([2, 14, 14, 10]);
    for (const [x, y, w, h] of [STANDING.board, STANDING.stick, HANGING.board, HANGING.chain]) {
      expect(x + w).toBeLessThanOrEqual(64);
      expect(y + h).toBeLessThanOrEqual(32);
    }
  });

  it('T-TPL-C069-4 文字版式：立式每行最宽 90 字体像素、行高 10，悬挂式 60、行高 9，四行都在牌面里', () => {
    // 一个贴图像素 4 个字体像素：牌面 24 宽 = 96，放得下 90
    expect(STANDING.board[2] * STANDING.fontPerTexel).toBeGreaterThanOrEqual(STANDING.maxLineWidth);
    expect(HANGING.board[2] * HANGING.fontPerTexel).toBeGreaterThanOrEqual(HANGING.maxLineWidth);
    expect([0, 1, 2, 3].map((i) => lineTop(i, 10))).toEqual([-20, -10, 0, 10]);
    for (const spec of [STANDING, HANGING]) {
      const half = (spec.board[3] * spec.fontPerTexel) / 2;
      expect(lineTop(0, spec.lineHeight)).toBeGreaterThanOrEqual(-half);
      // 最后一行的字高 8（加阴影位 9）
      expect(lineTop(3, spec.lineHeight) + 8).toBeLessThanOrEqual(half);
    }
  });

  it('T-TPL-C069-5 文字颜色：不发光是染料色 × 0.4，发光是染料色加暗色描边，黑色发光描边 #F0EBCC', () => {
    expect(signColors('black', false)).toEqual({ text: '#000000', outline: null });
    expect(signColors('red', false)).toEqual({ text: '#660000', outline: null });
    expect(signColors('white', false).text).toBe('#666666');
    expect(signColors('red', true)).toEqual({ text: '#FF0000', outline: '#660000' });
    expect(signColors('black', true)).toEqual({ text: '#000000', outline: '#F0EBCC' });
    expect(signColors('nope', false).text).toBe('#000000');
  });

  it('T-TPL-C069-6 晃动是阻尼正弦，落定之前为 0、越晃越小', () => {
    expect(wobble(0, 0.1, 2, 3)).toBe(0);
    expect(wobble(-1, 0.1, 2, 3)).toBe(0);
    const peak1 = wobble(0.125, 0.1, 2, 3);
    const peak2 = wobble(0.625, 0.1, 2, 3);
    expect(peak1).toBeGreaterThan(0);
    expect(Math.abs(peak2)).toBeLessThan(Math.abs(peak1));
  });

  it('T-TPL-C069-7 逐字写上：一行写完再写下一行；写不完时加快', () => {
    expect(typedCounts(1, 1, 10, [3, 0, 5])).toEqual([0, 0, 0]);
    expect(typedCounts(1.25, 1, 10, [3, 0, 5])).toEqual([2, 0, 0]);
    expect(typedCounts(1.5, 1, 10, [3, 0, 5])).toEqual([3, 0, 2]);
    expect(typedCounts(9, 1, 10, [3, 0, 5])).toEqual([3, 0, 5]);
    expect(typingSpeed(10, 1, 3, 14)).toBe(14);
    expect(typingSpeed(60, 1, 3, 14)).toBe(30);
  });

  it('T-TPL-C069-8 放不下时缩小：9:16 的画面里立式告示牌宽不超过舞台减边距', () => {
    expect(fitTexel({ width: 1920, height: 1080 }, 24, 24, 26, 80)).toBe(24);
    const p = fitTexel({ width: 1080, height: 1920 }, 48, 24, 26, 80);
    expect(p * 24).toBeLessThanOrEqual(1080 - 160);
    expect(fitTexel({ width: 1920, height: 1080 }, 48, 24, 26, 80) * 26).toBeLessThanOrEqual(1080 * 0.9);
  });
});
