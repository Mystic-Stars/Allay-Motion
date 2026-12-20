import { GLSL_COMPOSITE } from '../../_lib/src/shader-kit';
import { CAPTION_HEIGHT, MAIN_HEIGHT, MAIN_WIDTH } from './layout';

export const fragment = /* glsl */ `
${GLSL_COMPOSITE}
varying vec2 vUv;
uniform vec2 uStage;
uniform sampler2D letters, heading;
uniform vec3 accent;
uniform float frame, titleWidth, captionWidth, tilt, anchor, offset;
uniform float widthScale, captionScale, heightScale, ruleRadius, shadow, captionShadow;
uniform bool showTitle, showCaption, showRule;
const float titleHeight = ${MAIN_HEIGHT};
const float capHeight = ${CAPTION_HEIGHT};

float bell(float x) {
  return exp(-x * x);
}
float ink(sampler2D strip, vec2 p, float w, float softness) {
  vec2 size = vec2(textureSize(strip, 0));
  vec2 uv = (p + vec2(.5 * w + 8., 8.)) * 4. / size;
  return textureLod(strip, uv, softness).r;
}

// 上下两列错开的消隐中心。焦外边缘先变软，然后透出底片。
float aperture(vec2 p) {
  float upper = mod(p.x + 18. + 54., 108.) - 54.;
  float lower = mod(p.x - 36. + 54., 108.) - 54.;
  float a = length(vec2(upper / 5.6, p.y / 4.6));
  float b = length(vec2(lower / 5.6, (titleHeight - p.y) / 4.6));
  return min(a, b);
}

float mainExposure(vec2 p, float width) {
  float x = p.x * ${MAIN_WIDTH} / width;
  float distanceToHole = aperture(vec2(x, p.y));
  float sweep = clamp(x / ${MAIN_WIDTH} + .5, 0., 1.);
  // 左侧第二个字的中部最先对焦，右侧在主动作后才清晰。
  float leading = bell((x + 108.) / 15.) * bell((p.y - 11.) / 13.);
  float center = 3.35 + 15.4 * sweep + (6.2 - 2.1 * sweep) * bell(distanceToHole / 2.35);
  center -= 1.5 * leading;
  center += .48 * (1. - smoothstep(3., 7., frame));
  float focus = smoothstep(center - 3.15 - sweep * 4.3, center + 4. + sweep * 5., frame);
  // 末端向左下收束。242 帧仅起笔下端还亮，下一帧完全透明。
  float lastStroke = bell((x + 132.) / 10.) * bell((p.y - 27.) / 8.);
  float vanish = min(237.6 - x * .014, 229.9 - x * .01 + distanceToHole * 1.36);
  vanish += 1.12 * lastStroke;
  return focus * (1. - smoothstep(vanish - 3.2, vanish + 3.6, frame));
}

vec4 titleAt(vec2 p) {
  float y = (p.y - 80.8) / heightScale + titleHeight;
  if (y < -6. || y > titleHeight + 6.) return vec4(0.);
  // 上沿到基线逐渐外张，底部约为上方的 1.115 倍。
  float t = clamp((y - .95) / 27., 0., 1.);
  float lens = 1. + t * (.06 + t * (.01 + .045 * t));
  vec2 q = vec2((p.x - .1) / (widthScale * lens) - 1.1, y);
  if (abs(q.x) > titleWidth * .5 + 7.) return vec4(0.);
  float fade = mainExposure(q, titleWidth);
  if (fade <= 0.) return vec4(0.);
  float lod = 1.62 + (1. - fade) * 2.45;
  float face = ink(letters, q, titleWidth, lod);
  float above = ink(letters, q - vec2(0., 1.25), titleWidth, lod);
  float ridge = ink(letters, q - vec2(0., 3.8), titleWidth, lod);
  float left = ink(letters, q - vec2(1.6, 0.), titleWidth, lod);
  float right = ink(letters, q + vec2(1., 0.), titleWidth, lod);
  float bottom = ink(letters, q + vec2(0., 1.4), titleWidth, lod);
  float halo = ink(letters, q, titleWidth, 4.1);
  float shade = ink(letters, q - vec2(.3, 1.5), titleWidth, 3.9);

  // 顶棱偏白，左侧紫红反光，右下缘转向深紫。颜色在线性空间合成。
  float edge = .185 * (1. - above) + .055 * (1. - ridge) + .09 * (1. - left);
  vec3 plum = accent * vec3(.49, .055, 1.02);
  vec3 c = mix(accent, plum, pow(smoothstep(14., 31., y), 2.2));
  c *= 1. - .23 * (1. - right) - .16 * (1. - bottom);
  c += edge * vec3(1.26, .91, .84);
  c += accent * .075 * bell((y - 2.) / 3.);
  vec4 outer = pm(vec3(.001), .76 * shadow * shade * fade);
  outer = over(pm(accent * .33, halo * .16 * fade), outer);
  return over(pm(min(c, vec3(1.)), face * fade), outer);
}

vec4 captionAt(vec2 p) {
  float y = (p.y - 80.8) / heightScale + 52.55;
  if (y < -4. || y > capHeight + 4.) return vec4(0.);
  vec2 q = vec2((p.x - .25) / (captionScale * (1. + (y - 4.6) * .0053)), y);
  float u = q.x / captionWidth + .5;
  if (abs(q.x) > .5 * captionWidth + 5.) return vec4(0.);
  float arrive = 17.5 + 26. * u;
  float leave = 235.5 - 10. * u - 4.2 * bell((u - .42) * 19.);
  float fade = smoothstep(arrive - 7., arrive + 6. + 5. * u, frame)
             * (1. - smoothstep(leave - 3., leave + 3.7, frame));
  float a = ink(heading, q, captionWidth, 1.64 + (1. - fade) * 2.7);
  float brightness = mix(.995, .44, smoothstep(.03, 1., u));
  float backing = ink(heading, q - vec2(0., 1.), captionWidth, 3.7);
  return over(pm(vec3(brightness), a * fade), pm(vec3(0.), backing * fade * captionShadow * .66));
}

vec4 ruleAt(vec2 p) {
  float y = abs(p.y - (80.8 - 36.83 * heightScale));
  float x = p.x * ${MAIN_WIDTH} / titleWidth;
  if (y > 5. || abs(x) > 148.) return vec4(0.);
  float radius = max(1., ruleRadius);
  float rim = min(21., radius * .42);
  float spread = 1. - smoothstep(radius - rim, radius + .5 * rim, abs(x));
  float phase = smoothstep(16., 100., frame);
  float power = 1. - .66 * pow(min(1., abs(x) / radius), 1.7);
  power -= phase * (.29 * bell((x + 71.) / 16.) + .3 * bell((x - 10.) / 12.)
                  + .23 * bell((x - 84.) / 15.));
  power += .18 * bell((x + 15.) / 15.) + .12 * bell((x - 35.) / 20.);
  float end = min(239. - x * .012, 229. + abs(mod(x + 75., 108.) - 54.) * .22);
  float a = spread * clamp(power, 0., 1.) * smoothstep(10.5, 15., frame)
          * (1. - smoothstep(end - 4.5, end + 2., frame));
  float core = 1. - smoothstep(.62, 1.32, y);
  return pm(mix(accent, vec3(1.), .016 * core), a * (core + (1. - core) * .06 * bell(y / 2.35)));
}

void main() {
  vec2 view = uStage / min(uStage.x / 640., uStage.y / 360.);
  vec2 p = vec2((vUv.x - .5) * view.x - offset, (1. - vUv.y) * view.y - anchor);
  p = rot2(radians(tilt)) * p + vec2(0., 44.);
  vec4 layer = vec4(0.);
  if (showRule && titleWidth > 0.) layer = ruleAt(p);
  if (showCaption && captionWidth > 0.) layer = over(captionAt(p), layer);
  if (showTitle && titleWidth > 0.) layer = over(titleAt(p), layer);
  gl_FragColor = straight(layer);
  #include <colorspace_fragment>
}`;
