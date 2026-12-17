// 在场景的线性 RGB 空间计算亮度。沿目标色的色度方向移动，到任一通道触及色域边界为止。
type RGB = { r: number; g: number; b: number };
const luma = (c: RGB) => .2126 * c.r + .7152 * c.g + .0722 * c.b;

export function tintDirection(c: RGB) {
  const y = luma(c);
  return { r: c.r - y, g: c.g - y, b: c.b - y };
}

export function toned(c: RGB, d: RGB, saturation: number) {
  if (saturation >= 1) return c;
  const y = luma(c);
  const k = Math.min(1, y / Math.max(1e-6, -d.r, -d.g, -d.b), (1 - y) / Math.max(1e-6, d.r, d.g, d.b));
  const channel = (v: number, direction: number) => (y + k * direction) * (1 - saturation) + v * saturation;
  return { r: channel(c.r, d.r), g: channel(c.g, d.g), b: channel(c.b, d.b) };
}

export const TONE = /* glsl */ `
uniform float uSat;
uniform vec3 uTint;
vec3 toneAt(vec3 c) {
  if (uSat >= 1.) return c;
  float y = dot(c, vec3(.2126, .7152, .0722));
  float lo = min(min(uTint.r, uTint.g), uTint.b);
  float hi = max(max(uTint.r, uTint.g), uTint.b);
  float k = min(1., min(y / max(.000001, -lo), (1. - y) / max(.000001, hi)));
  return mix(vec3(y) + k * uTint, c, uSat);
}
`;
