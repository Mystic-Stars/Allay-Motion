import { GLSL_COMPOSITE } from '../../_lib/src/shader-kit';

// 每个字的正面来自公开字体，侧面沿屏幕纵向延伸。斜口直接裁在字面和侧面上。
export const titleShader = /* glsl */ `
varying vec2 vUv;
uniform float uFrame;
uniform vec4 uLetters[28];
uniform vec3 uGold, uWhite;
uniform sampler2D uGlyphs;
${GLSL_COMPOSITE}

float glyph(vec2 uv, int id) {
  if (min(uv.x, uv.y) < 0. || max(uv.x, uv.y) >= 1.) return 0.;
  vec2 cell = vec2(float(id % 14), float(id / 14));
  vec2 sampleUV = clamp(uv, vec2(.5 / 64.), vec2(1. - .5 / 64.));
  return texture2D(uGlyphs, (cell + sampleUV) / vec2(14., 2.)).r;
}

float notch(vec2 q, int id) {
  float k = float(id % 5);
  float h = .35 + k * .051;
  float bottom = .94 - .07 * cos(k);
  if (abs(q.x - .77) < (q.y - .86) * .135) return 1.;
  if (abs(q.x - .2) < (q.y - bottom) * .21) return 1.;
  if (q.x < .27 && abs(q.y - h) < (.27 - q.x) * .063) return 1.;
  if (id % 5 == 2 && q.x > .57 && abs(q.y - .75 + sin((q.x - .6) * 8.) * .027) < .014) return 1.;
  if (id % 5 == 0 && q.y < .32 && q.y > .084 && abs(q.x - .72 - q.y * .37) < .014) return 1.;
  return 0.;
}

vec4 letters(vec2 p) {
  vec4 painted = vec4(0.);
  float shade = 0.;
  for (int i = 0; i < 28; i++) {
    vec4 pose = uLetters[i];
    vec2 local = p - pose.xy;
    if (pose.z < .01 || abs(local.x) > pose.z * .57 + 8. || abs(local.y - 4.) > pose.w * .57 + 12.) continue;
    bool gold = i < 14;
    float angle = .044 * sin(.072 * uFrame + float(i % 14) * 2.4 + (gold ? 0. : 1.27));
    vec2 q = rot2(angle) * local / pose.zw + .5;
    vec2 side = vec2(0., min(6.9 / pose.w, .4));
    float depth = max(glyph(q - side, i), glyph(q - side * .5, i));
    float front = glyph(q, i) * (1. - notch(q, i));
    vec2 d = max(abs(local - vec2(1.6, 6.)) - pose.zw * .42, 0.);
    shade = max(shade, .64 * exp(-dot(d, d) * .045) * smoothstep(0., 8., pose.z));
    vec3 normal = gold ? uGold : uWhite;
    vec3 bevel = gold ? normal * vec3(.22, .2, .13) : normal * .139;
    painted = over(pm(bevel, depth), painted);
    painted = over(pm(normal, front), painted);
  }
  return over(painted, pm(vec3(0.), shade));
}

void main() {
  vec2 p = vec2(320., 50.) + (vUv - .5) * vec2(264., -100.);
  gl_FragColor = straight(letters(p));
}
`;
