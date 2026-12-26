import type { SupporterPalette, Theme } from '../../shared/settings';

/** 色样保留原色。应用时只调亮度，设置里的自定义色不变。 */
export const SUPPORTER_SWATCHES = {
  default: '#3CB7F4',
  gold: '#F6C65B',
  violet: '#BD9AFF',
  blossom: '#FF94BC',
  ocean: '#4ADACB',
  oled: '#000000',
} satisfies Record<Exclude<SupporterPalette, 'custom'>, string>;

type RGB = readonly [number, number, number];

function rgb(hex: string): RGB {
  const n = Number.parseInt(hex.slice(1), 16);
  return [n >> 16, (n >> 8) & 255, n & 255];
}

function hex(color: RGB): string {
  return '#' + color.map((n) => n.toString(16).padStart(2, '0')).join('').toUpperCase();
}

function mix(a: RGB, b: RGB, amount: number): RGB {
  const at = (i: 0 | 1 | 2) => Math.round(a[i] + (b[i] - a[i]) * amount);
  return [at(0), at(1), at(2)];
}

// sRGB 相对亮度，与 docs/reference/contrast-check.mjs 同一算法。
function luminance([r, g, b]: RGB): number {
  const linear = (c: number) => c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  return 0.2126 * linear(r / 255) + 0.7152 * linear(g / 255) + 0.0722 * linear(b / 255);
}

/** 沿原色到黑/白的线段二分，取刚好满足文字对比度的颜色。留一点余量给半透明合成的取整。 */
function readable(color: RGB, background: RGB, dark: boolean): RGB {
  const base = luminance(background) + 0.05;
  const end = dark ? rgb('#FFFFFF') : rgb('#000000');
  let low = 0;
  let high = 255;
  while (low < high) {
    const mid = (low + high) >> 1;
    const value = luminance(mix(color, end, mid / 255)) + 0.05;
    if ((dark ? value / base : base / value) >= 4.6) high = mid;
    else low = mid + 1;
  }
  return mix(color, end, low / 255);
}

/** 只覆盖桌面主窗口的强调色。普通主题直接使用 globals.css，身份或选择变化后无需重建基础色。 */
export function supporterPaletteTokens(theme: Theme, palette: SupporterPalette, accent: string, active: boolean) {
  if (!active || palette === 'default') return null;
  const dark = theme === 'dark';
  const seed = palette === 'custom' ? accent : palette === 'oled' && dark ? '#ECECEF' : SUPPORTER_SWATCHES[palette];
  if (!/^#[0-9a-f]{6}$/i.test(seed)) return null;

  // control-hi 是两套主题中强调色最难辨认的底。徽章、选项和数字框还会叠加选中底。
  const control = rgb(dark ? '#333336' : '#D6D6DA');
  const primary = readable(rgb(seed), control, dark);
  const alpha = dark ? 51 : 41;
  const selected = mix(control, primary, alpha / 255);
  const ink = rgb(dark ? '#0D0D0E' : '#FFFFFF');
  // 接近白或黑时，继续提亮或压暗已看不出区别，改向按钮文字色靠拢。
  const extreme = dark ? luminance(primary) > 0.8 : luminance(primary) < 0.025;
  const hover = extreme ? mix(primary, ink, 0.07) : mix(primary, rgb(dark ? '#FFFFFF' : '#000000'), 0.16);
  const press = dark || extreme ? mix(primary, ink, 0.14) : mix(primary, rgb('#000000'), 0.26);
  return {
    '--primary': hex(primary),
    '--primary-foreground': hex(ink),
    '--primary-hover': hex(hover),
    '--primary-press': hex(press),
    '--primary-soft': hex(primary) + alpha.toString(16),
    '--primary-text': hex(readable(primary, selected, dark)),
    '--ring': hex(primary),
    '--supporter-soft-label': hex(readable(rgb(dark ? '#8F8F95' : '#5C5C62'), selected, dark)),
  };
}
