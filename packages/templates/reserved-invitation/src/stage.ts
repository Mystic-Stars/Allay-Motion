import { GLSL_NOISE } from '../../_lib/src/shader-kit';

// 设计坐标用左上角为原点。调色、压暗与去色在 sRGB 色值上完成，向引擎交直通的线性颜色。
const viewportShader = /* glsl */ `
uniform vec2 uStage, uOrigin;
uniform float uUnit, uFrame;
varying vec2 vUv;

vec3 linearRGB(vec3 rgb) {
  vec3 c = clamp(rgb / 255., 0., 1.);
  return mix(c / 12.92, pow((c + .055) / 1.055, vec3(2.4)), step(.04045, c));
}
float edges(float y) {
  return smoothstep(36., 64., y) * (1. - smoothstep(314., 355., y));
}
float chroma(float y) {
  return smoothstep(41., 90., y) * (1. - smoothstep(287., 340., y));
}
`;

// 头像在独立合成里。遮罩只裁合成结果，保留实体自己的法线、材质、帽层和透明孔。
export const matteShader = /* glsl */ `
${viewportShader}
uniform vec2 uPortraitArea;
void main() {
  vec2 p = (vUv - .5) * vec2(1., -1.) * uPortraitArea + vec2(320., 180.);
  float a = edges(p.y) * mix(.46, 1., chroma(p.y));
  gl_FragColor = vec4(1., 1., 1., a);
}
`;

export const panelShader = /* glsl */ `
${viewportShader}
${GLSL_NOISE}
uniform vec3 uBackground, uRims[10], uFills[10];

uniform float uSeed, uFront, uSag, uMain, uThumb, uRail, uTicks, uOffsets[10], uWidths[11];
uniform sampler2D uNames;
uniform bool uJoined;

float inside(vec2 p, vec2 halfSize) {
  return step(max(abs(p.x) - halfSize.x, abs(p.y) - halfSize.y), 0.);
}
vec3 background(vec2 pos) {
  vec2 q = pos * (360. / min(uStage.x, uStage.y));
  vec2 dir = q / vec2(248., 185.);
  float radial = exp(-dot(dir, dir));
  vec2 tile = floor(q / 13.7);
  uint seed = uint(uSeed);
  float cell = rand2(ivec2(tile), seed);
  float coarse = rand2(ivec2(floor((tile + 1.) / 2.)), seed + 7u);
  float grain = (cell - .5) * 10. + (coarse - .5) * 10.;
  // 名单背后有一道暗晕，屏幕两侧保留相同的底色。
  radial *= 1. - .18 * exp(-dot(q / vec2(172., 125.), q / vec2(172., 125.)));
  return max(vec3(0.), mix(vec3(6.), uBackground + grain, radial));
}
float reveal(vec2 uv) {
  if (uFrame < 4.) return 0.;
  if (uFrame >= 34.) return 1.;
  vec2 count = uStage / min(uStage.x, uStage.y) * 19.;
  count = floor(count + .5);
  vec2 cell = (floor(uv * count) + .5) / count;
  float x = abs(2. * cell.x - 1.);
  float edge = uFront + uSag * x * x;
  return smoothstep(-5.5, 5.5, 360. * cell.y - edge) * smoothstep(3.8, 4.95, uFrame);
}

// 彩框由阶梯形外沿、上亮下暗的斜面、两条反光和压入槽内的暗边组成。
vec3 bezel(vec2 p, vec3 rim, vec3 fill, vec3 base) {
  vec2 a = abs(p);
  float x = a.x;
  float y = p.y;
  if (x > 123.2 || y < -30.2 || y > 31.5 || (x > 120.9 && (y < -27.7 || y > 27.6))) return base;
  vec3 c = rim * .2;
  if (x <= 120.9 && y >= -27.6 && y <= 29.2) c = rim * .75;
  if (x <= 118.6 && y >= -27.3 && y < 26.9) c = rim;
  if (x > 118.6 && y < -25.4) c = rim * .56;
  if (x < 116.3 && y >= -27.35 && y < -24.9) {
    float reflection = 1. - smoothstep(.63, 1.31, abs(y + 26.1));
    c = mix(rim, vec3(255.), reflection * .91);
  }
  if (x < 113.8 && y > 22.1 && y < 25.2) {
    float glint = 1. - smoothstep(.44, 1.8, abs(y - 23.75));
    c = mix(rim, vec3(255.), .56 * glint);
  }
  if (x < 116.1 && y >= -22.2 && y <= 22.45) c = fill * .38;
  if (x < 113.6 && y >= -20.1 && y <= 19.7) {
    float lip = smoothstep(17., 20.2, abs(y));
    c = fill * (1. - .29 * lip);
    if (x > 110.) c *= mix(1., .72, smoothstep(109., 114., x));
    // 每道分隔条左半亮、右半暗，顶底都缩进一格。
    if (abs(y) < 17.6 && x < 90.) {
      float split = mod(p.x, 44.95) - 22.475;
      if (abs(split) < 2.16) c = split < 0. ? rim * vec3(.68, .65, .75) : fill * .54;
    }
  }
  return c;
}

int teamAt(float y) {
  // 名签占本行顶部 16.5，不能把它分给上一行。短行距使用实测的边界。
  int index = int(clamp(floor((y - uMain + 47.8) / 88.) + 7., 0., 9.));
  if (index > 0 && y < uMain + uOffsets[index] - 47.8) index--;
  if (index < 9 && y >= uMain + uOffsets[index + 1] - 47.8) index++;
  return index;
}

vec4 roster(vec2 p) {
  if (p.x < 183. || p.x > 445. || p.y <= 36. || p.y >= 355.) return vec4(0.);
  int row = teamAt(p.y);
  vec2 d = p - vec2(314.04, uMain + uOffsets[row]);
  vec3 rim = uRims[row];
  vec3 fill = uFills[row];
  // 外框相对头像中心上移 1.8。黑底透出背景的方格。
  vec2 border = d + vec2(0., 1.78);
  vec2 extent = vec2(129., 38.);
  vec4 paint = vec4(0., 0., 0., inside(border, extent) * .48);
  float edge = max(abs(border.x) - extent.x, abs(border.y) - extent.y);
  float line = 1. - smoothstep(.15, .83, abs(edge + .42));
  paint = mix(paint, vec4(244., 244., 244., .88), line);
  if (abs(d.x) < 123.3 && d.y >= -30.25 && d.y <= 31.55 && row < 9) {
    paint = vec4(bezel(d, rim, fill, vec3(21.)), 1.);
  }
  int label = row == 7 && uJoined ? 10 : row;
  float width = uWidths[label];
  vec2 t = p - vec2(192.67, uMain + uOffsets[row] - 45.6);
  if (width > 0. && t.x >= -1.8 && t.x < width + 5.8 && t.y > -1.8 && t.y < 14.8) {
    if (t.x < width + 3.7 || t.y < 12.5) paint = vec4(1., 1., 1., 1.);
    vec2 uv = t / vec2(width, 13.5);
    if (inside(uv - .5, vec2(.5)) > .5) {
      // 名签只有 13.5 高，四点覆盖能保住移动时不足一像素的细笔画。
      vec2 center = vec2(uv.x, (float(label) + uv.y) / 11.);
      vec2 offset = min(vec2(.24) / vec2(width, 13.5), min(uv, 1. - uv)) / vec2(1., 11.);
      vec2 opposite = vec2(offset.x, -offset.y);
      float ink = .25 * (texture2D(uNames, center + offset).r + texture2D(uNames, center - offset).r
                       + texture2D(uNames, center + opposite).r + texture2D(uNames, center - opposite).r);
      paint.rgb = mix(paint.rgb, rim, ink);
    }
  }
  float mono = dot(paint.rgb, vec3(.25, .62, .13));
  paint.rgb = mix(vec3(mono), paint.rgb, chroma(p.y));
  paint.a *= edges(p.y);
  return paint;
}

float bracket(vec2 p, vec2 corner, vec2 direction, float at) {
  float elapsed = uFrame - at;
  if (elapsed <= 0.) return 0.;
  float scale = smoothstep(0., 2., elapsed) * (1. + .42 * (1. - smoothstep(5., 10., elapsed)));
  vec2 q = ((p - corner) * direction - 7.7) / max(.001, scale) + 7.7;
  return inside(q - 7.7, vec2(7.7)) * step(min(q.x, q.y), 4.55);
}

float controls(vec2 p) {
  float ink = bracket(p, vec2(479.6, 330.8), vec2(-1., -1.), 2.24);
  ink += bracket(p, vec2(479.6, 58.3), vec2(-1., 1.), 18.4);
  ink += bracket(p, vec2(160.7, 58.8), vec2(1., 1.), 20.3);
  ink += bracket(p, vec2(160.7, 331.4), vec2(1., -1.), 30.5);
  if (uFrame > 8. && p.x >= 157.6 && p.x < 168.45 && p.y >= 99.6 && p.y <= 271.3) {
    float t = mod(p.y - uTicks + 5.3333, 10.66667) - 5.3333;
    ink += .73 * (1. - smoothstep(.1, .96, abs(t))) * step(270. - 20. * (uFrame - 8.), p.y);
  }
  if (p.x >= 458.5 && p.x < 480.5 && p.y >= 115.25 && p.y < 273.1) {
    // 从右侧向下绕出一周，最后接通上沿。
    vec2 q = p - vec2(458.9, 115.5);
    float along = 400.;
    if (q.x > 20.35) along = q.y;
    else if (q.y > 156.88) along = 157.6 + 21.45 - q.x;
    else if (q.x < 1.) along = 179.05 + 157.6 - q.y;
    else if (q.y < 1.5) along = 336.65 + q.x;
    float rail = q.x > 20.35 ? .57 : q.y > 156.88 ? .66 : q.x < 1. ? .77 : .57;
    ink += rail * step(along, uRail);
    if (p.x >= 461.77 && p.x < 477.36 && p.y >= max(115.7, uThumb - 38.1) && p.y < uThumb) ink = 1.;
  }
  return clamp(ink, 0., 1.);
}

void main() {
  vec2 pos = (vUv - .5) * uStage;
  vec2 p = vec2(320., 180.) + (pos - uOrigin) * vec2(1., -1.) / uUnit;
  vec4 base = vec4(background(pos), reveal(vec2(vUv.x, 1. - vUv.y)));
  vec4 top = vec4(0.);
  if (p.x > 125. && p.x < 508. && p.y >= 0. && p.y < 360.) {
    vec4 row = roster(p);
    float mark = controls(p);
    top = vec4(mix(row.rgb * row.a, vec3(253.), mark), mix(row.a, 1., mark));
  }
  float alpha = top.a + base.a * (1. - top.a);
  if (alpha <= 0.) discard;
  vec3 c = (top.rgb + base.rgb * base.a * (1. - top.a)) / alpha;
  gl_FragColor = vec4(linearRGB(c), alpha);
}
`;

export const sweepShader = /* glsl */ `
varying vec2 vUv;
uniform float uGlint;
void main() {
  vec2 p = (vUv - .5) * vec2(246., -62.);
  float x = p.x + 314.04 + p.y * .54 - uGlint;
  float broad = 1. - smoothstep(9., 14.5, abs(x));
  float narrow = 1. - smoothstep(2.4, 6., abs(x - 19.5));
  float stripe = max(broad, narrow * .76);
  float row = smoothstep(30.3, 31., abs(p.y));
  float face = (1. - smoothstep(16., 18., abs(p.y))) * (1. - smoothstep(16., 18., abs(mod(p.x + 22., 45.) - 22.)));
  float intensity = mix(.145, .47, face) * stripe * (1. - row);
  gl_FragColor = vec4(mix(vec3(.32, .046, 1.), vec3(1., .94, .74), face), intensity);
}
`;

// 只对已经画完的主场景做后处理，所有席位、标题与底图共用格网。
// 每格取十六个均匀分布的样本求均值。输入输出均为预乘线性颜色。
export const closingShader = /* glsl */ `
uniform float uFade, uRadius;
uniform vec2 uGrid;
float iris(vec2 uv) {
  if (uRadius >= 367.16) return 1.;
  if (uRadius <= 0.) return 0.;
  // 横片的开口左右每步约 8.53、上下每步约 9.47，独立于内容的马赛克。
  vec2 span = resolution * (734.3024 / length(resolution));
  vec2 pitch = vec2(640. / 75., 360. / 38.);
  vec2 count = max(vec2(1.), floor(span / pitch + .5));
  vec2 q = ((floor(uv * count) + .5) / count - .5) * span;
  return 1. - smoothstep(uRadius - 5.9, uRadius + 5.9, length(q));
}
vec4 post(vec2 uv) {
  float gate = iris(uv);
  if (gate <= 0.) return vec4(0.);
  vec2 origin = floor(uv * uGrid);
  vec4 sum = vec4(0.);
  for (int y = 0; y < 4; y++) {
    for (int x = 0; x < 4; x++) {
      vec2 offset = (vec2(float(x), float(y)) + .5) * .25;
      vec4 s = texture(sceneColor, (origin + offset) / uGrid);
      sum += vec4(sqrt(max(s.rgb, vec3(0.))), s.a);
    }
  }
  sum /= 16.;
  vec4 original = texture(sceneColor, uv);
  float luminance = dot(sum.rgb, vec3(.30, .56, .14));
  vec3 c = mix(sqrt(max(original.rgb, vec3(0.))), vec3(luminance), uFade);
  return vec4(c * c, mix(original.a, sum.a, uFade)) * gate;
}
`;
