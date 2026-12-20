// C156 的底幕着色器：近黑的底上一格格洋红的像素闪光（中间小、四周大，按 t 闪烁），
// 像素台阶在界面合成之后统一裁切。
// 全部程序生成，不用任何贴图。
import { GLSL_COMMON } from '../../_lib/src/shader-kit';

export const BACKDROP_FRAGMENT = /* glsl */ `
${GLSL_COMMON}
uniform float uGlow;
uniform float uTime;
uniform vec2 uCell;
uniform float uDot;
uniform float uSeed;
uniform float uZoom;
uniform float uSize;
uniform vec3 uBg;
uniform vec3 uSpark;
uniform vec3 uCore;
uniform vec3 uHalo;
varying vec2 vPos;

void main() {
  // 闪光网格（参考片逐帧量）：行距 uCell.y、行内间距 uCell.x；正中那一行错开半格（画面正中没有闪光），上下相邻的行在正中有一颗。
  // 停留后段整片网格从中心慢慢放大（uZoom）
  vec2 gp = (vPos - vec2(-9., 6.)) / uZoom;
  float row = floor(gp.y / uCell.y + 0.5);
  float shift = mod(row + 1.0, 2.0) * 0.5;
  float colI = floor(gp.x / uCell.x + 0.5 - shift);
  vec2 id = vec2(colI, row);
  vec2 centerPos = vec2((colI + shift) * uCell.x, row * uCell.y);
  vec2 local = (gp - centerPos) * uZoom;
  float h = rand2(ivec2(id), uint(uSeed));
  float h2 = rand2(ivec2(id), uint(uSeed) + 7u);
  // 大小只看离中线的横向距离（参考片左右对称、同一列上下一样大）：按参考片量的折线（以像素点计），再乘上随时间变小的 uSize
  float d = abs(centerPos.x * uZoom) / (0.5 * uStage.x);
  float base = d < 0.31 ? 1.0
    : d < 0.47 ? mix(1.0, 2.6, (d - 0.31) / 0.16)
    : d < 0.625 ? mix(2.6, 3.0, (d - 0.47) / 0.155)
    : d < 0.78 ? mix(3.0, 6.2, (d - 0.625) / 0.155)
    : d < 0.94 ? mix(6.2, 7.5, (d - 0.78) / 0.16)
    : 7.5;
  float twinkle = 0.5 + 0.5 * sin(uTime * 5.0 + h * 6.2831);
  // 边长（像素点数）：1 一个点、2 方块、3 十字、4 圆角方块、5/6 八角形（参考片的闪光是这样的胖像素块）
  float n = clamp(floor(base * uSize + (twinkle - 0.5) * 0.4 + 0.5), 1.0, 7.0);
  bool odd = mod(n, 2.0) > 0.5;
  // 像素坐标：奇数边长时像素中心落在格子中心上，偶数时错开半个像素；qs 是像素中心相对格子中心的坐标（+y 向上）
  vec2 qs = odd ? floor(local / uDot + 0.5) : floor(local / uDot) + 0.5;
  vec2 q = abs(qs);
  float hi = max(q.x, q.y);
  float on = 0.0;
  // 靠中间的格子有一部分空着（按格子中心算，同一格里取同一个值）
  bool shown = h2 > mix(0.6, 0.0, smoothstep(0.2, 0.5, d));
  if (shown) on = step(hi, n * 0.5 - 0.5 + 1e-3) * step(q.x + q.y, n * 0.63 - 0.25 + 1e-3);
  // 明暗：左上亮（偏粉白）、右下深（深洋红），是柔和的渐变；大块的左上角还有一点白亮
  float r = max(1.0, n * 0.5);
  float diag = clamp(0.5 + 0.5 * (local.y - local.x) / (uDot * r * 1.4), 0.0, 1.0);
  vec3 spark = mix(uSpark * vec3(.45,.22,.62), uSpark, diag);
  float shine = smoothstep(0.43, 1., diag) * .64;
  spark = mix(spark, uCore, shine);
  float halo = (n >= 4.0 && shown) ? exp(-dot(local, local) / (uDot * uDot * r * r * 1.8)) * 0.35 * (n - 3.0) / 4.0 : 0.0;
  vec3 col = uBg + uHalo * (halo + uGlow * smoothstep(.24, 1., d));
  col = mix(col, spark, on);
  gl_FragColor = vec4(col, 1.0);
}
`;

// 退场必须把文字、卡片和进度条一起挖空。坐标基于舞台，预览与导出共用一次裁切。
export const LOBBY_MASK = /* glsl */ `
uniform vec2 viewSize;
uniform float opening, reveal, coverCenter, stepWidth, feather;
vec4 post(vec2 uv) {
  vec2 p = (uv - .5) * viewSize - vec2(-4., 2.5) * viewSize.y / 360.;
  vec2 cell = (floor(p / stepWidth) + .5) * stepWidth;
  float d = length(cell - vec2(0., coverCenter));
  float a = feather > .001 ? 1. - smoothstep(opening - feather, opening + feather, d) : step(d, opening);
  if (opening <= 0. || (reveal > 0. && length(cell) <= reveal)) return vec4(0.);
  return texture(sceneColor, uv) * a;
}
`;
