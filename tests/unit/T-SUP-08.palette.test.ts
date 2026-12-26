import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { SUPPORTER_SWATCHES, supporterPaletteTokens } from '../../apps/desktop/src/renderer/app/supporterPalette';
import { SupporterPaletteSchema, THEMES } from '../../apps/desktop/src/shared/settings';
import { readThemeVars } from '../../apps/desktop/src/splash/generate';

const themes = readThemeVars(resolve(import.meta.dirname, '../..'));

// 独立按最终的 8 位颜色和实际主题变量验算，包含选中底叠在控件上的透明度合成。
function luminance(hex: string, under?: string) {
  const alpha = hex.length === 9 ? Number.parseInt(hex.slice(7), 16) / 255 : 1;
  return [0.2126, 0.7152, 0.0722].reduce((sum, weight, i) => {
    const channel = (color: string) => Number.parseInt(color.slice(1 + i * 2, 3 + i * 2), 16);
    const c = Math.round(alpha * channel(hex) + (1 - alpha) * channel(under ?? hex)) / 255;
    return sum + weight * (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  }, 0);
}

function contrast(a: number, b: number) {
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

describe('T-SUP-08 桌面界面配色', () => {
  it('没有资格、默认配色或非法自定义色均不覆盖现有主题', () => {
    for (const theme of THEMES) {
      for (const id of SupporterPaletteSchema.options) expect(supporterPaletteTokens(theme, id, '#ABCDEF', false)).toBeNull();
      expect(supporterPaletteTokens(theme, 'default', '#ABCDEF', true)).toBeNull();
      for (const bad of ['', 'red', '#000', '#ffffff00', 'var(--primary)']) {
        expect(supporterPaletteTokens(theme, 'custom', bad, true)).toBeNull();
      }
    }
  });

  it('合适的原色保留，换主题时按新底色调整，OLED 在两种主题下都可辨认', () => {
    expect(supporterPaletteTokens('dark', 'gold', '#000000', true)?.['--primary']).toBe(SUPPORTER_SWATCHES.gold);
    expect(supporterPaletteTokens('dark', 'custom', '#4adacb', true)?.['--primary']).toBe('#4ADACB');
    expect(supporterPaletteTokens('light', 'custom', '#4adacb', true)?.['--primary']).not.toBe('#4ADACB');
    expect(supporterPaletteTokens('light', 'oled', '#123456', true)?.['--primary']).toBe('#000000');
    expect(supporterPaletteTokens('dark', 'oled', '#123456', true)?.['--primary']).not.toBe('#000000');
  });

  it.each(THEMES)('%s 预设及自定义色的正文、按钮、选中底和焦点环达标', (theme) => {
    const levels = ['00', '33', '66', '99', 'cc', 'ff'];
    const samples = levels.flatMap((r) => levels.flatMap((g) => levels.map((b) => '#' + r + g + b)));
    const control = themes[theme]['--control-hi']!;
    for (const id of SupporterPaletteSchema.options) {
      if (id === 'default') continue;
      for (const accent of id === 'custom' ? samples : ['#000000']) {
        const t = supporterPaletteTokens(theme, id, accent, true)!;
        const label = id + ' ' + accent;
        const buttons = [t['--primary'], t['--primary-hover'], t['--primary-press']];
        expect(new Set(buttons).size, label).toBe(3);
        const text = luminance(t['--primary-foreground']);
        for (const button of buttons) expect(contrast(text, luminance(button)), label).toBeGreaterThanOrEqual(4.5);
        const selected = luminance(t['--primary-soft'], control);
        expect(contrast(luminance(t['--primary']), luminance(control)), label).toBeGreaterThanOrEqual(4.5);
        expect(contrast(luminance(t['--primary-text']), selected), label).toBeGreaterThanOrEqual(4.5);
        expect(contrast(luminance(t['--supporter-soft-label']), selected), label).toBeGreaterThanOrEqual(4.5);
        expect(contrast(luminance(t['--ring']), selected), label).toBeGreaterThanOrEqual(3);
      }
    }
  });
});
