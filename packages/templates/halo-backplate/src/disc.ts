// 底片独立绘制，只用几何坐标。颜色插值在取样的 sRGB 空间完成。
export const PLATE_VERTEX = /* glsl */ `
varying vec2 vPosition;
uniform float uSpan;
void main() {
  vPosition = position.xy * uSpan;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

export const PLATE_FRAGMENT = /* glsl */ `
varying vec2 vPosition;
uniform vec3 uTop;
uniform vec3 uBottom;
uniform vec3 uRim;
uniform float uRadius;
uniform float uSoftness;
uniform float uTexture;

float tileValue(vec2 cell) {
  vec3 p = fract(vec3(cell.xyx) * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yzx + 33.33);
  return fract((p.x + p.y) * p.z);
}

float field(vec2 p) {
  vec2 cell = floor(p);
  vec2 f = smoothstep(vec2(0.12), vec2(0.88), fract(p));
  return mix(mix(tileValue(cell), tileValue(cell + vec2(1., 0.)), f.x),
             mix(tileValue(cell + vec2(0., 1.)), tileValue(cell + vec2(1.)), f.x), f.y);
}

// 竖直块面、近景台阶和下方的草丛各用自己的尺度，裁在内圈中。
float detail(vec2 p) {
  float columns = field(p / vec2(9., 30.)) - 0.5;
  float blocks = field(p / vec2(12., 7.)) - 0.5;
  float farBank = 12. + 6. * floor(field(vec2(p.x / 25., 7.)) * 4.);
  float wall = smoothstep(farBank - 2., farBank + 2., p.y);
  float ridge = 6.5 + 0.014 * p.x;
  float bank = smoothstep(-1., 1., p.y + 4. + 0.13 * p.x)
             * (1. - smoothstep(-1., 1., p.y - ridge)) * smoothstep(-4., 22., p.x);
  vec2 q = vec2(p.x + p.y * 0.27, p.y);
  float clumps = field(q / vec2(10., 13.));
  float tips = field((q + vec2(42., 8.)) / vec2(3.3, 6.5));
  float grassLine = -36. + 20. * clumps + 12. * (tips - 0.5);
  float grass = (1. - smoothstep(grassLine - 1.4, grassLine + 1.4, p.y))
              * smoothstep(-81., -42., p.y);
  float grain = field(p / 3.2) - 0.5;
  return 8. * columns * wall + 4. * blocks + 10. * bank
       + grass * (12. * (tips - 0.35) + 8. * (clumps - 0.5) + 5. * grain)
       + (1. - wall) * (3. * grain - 1.);
}

vec3 linearRGB(vec3 c) {
  c = clamp(c, 0., 1.);
  return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(vec3(0.04045), c));
}

void main() {
  float d = length(vPosition);
  float soft = max(uSoftness, 0.5 * fwidth(d));
  // 外圈扩张时，轨迹量到的是拖影外缘。内侧在同一帧中较快变为实色。
  float motion = max(0., soft - 0.52);
  float radius = uRadius - motion * 0.64 - 0.14;
  radius -= 0.41 * smoothstep(95., 106., uRadius);
  float feather = smoothstep(4., 10., soft);
  float alpha = 1. - smoothstep(radius - soft, radius + soft, d);
  float sweep = clamp((radius + 0.78 * soft - d) / (1.27 * soft), 0., 1.);
  alpha = mix(alpha, sweep, feather * .72);
  float shadowDist = length(vPosition - vec2(-1.2, -0.3));
  float shadow = 0.235 * (1. - smoothstep(radius - 13., radius + 13., shadowDist))
               * smoothstep(1., 25., uRadius);
  if (alpha + shadow < 0.0001) discard;

  vec2 p = vPosition * (0.8 + 0.2 * 93.35 / max(uRadius, 1.));
  float y = p.y;
  float t = 0.41 + 0.0049 * y + 0.0019 * max(y, 0.);
  t -= 0.11 * (1. - smoothstep(4., 35., abs(y + 13.)));
  t -= 0.064 * smoothstep(6., 36., y) * (1. - smoothstep(42., 73., y));
  t -= 0.035 * smoothstep(22., 65., y) * (1. - smoothstep(72., 86., y));
  t += 0.02 * smoothstep(72., 86., y);
  vec3 fill = mix(uBottom, uTop, clamp(t, 0., 1.));
  fill.g = mix(uBottom.g, uTop.g, smoothstep(-48., -9., y));
  float value = detail(p) * uTexture / 255.;
  fill += vec3(value, value * 0.46, value * 0.93);
  float inner = radius * (1. - 6.22 / 93.35);
  float rim = smoothstep(inner - soft, inner + soft, d)
            * (1. - smoothstep(3.7, 9.4, soft));
  vec3 surface = linearRGB(mix(fill, uRim, rim));
  float total = alpha + shadow * (1. - alpha);
  gl_FragColor = vec4(surface * (alpha / max(total, 0.0001)), total);
}
`;
