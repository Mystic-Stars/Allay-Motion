import { GLSL_NOISE } from '../../_lib/src/shader-kit';

// 自建粒子 ember，按 640×360 的像素和参考帧计。
export const SPARKS = { spacing: 111, rise: 2.55, length: 12, width: 1.25 };

export const finish = /* glsl */ `
${GLSL_NOISE}
uniform vec2 canvas;
uniform vec3 runner, ink, accent;
uniform vec4 plumes, sparks;
uniform float frame;
uniform bool solid;
uniform sampler2D letters;

float ellipse(vec2 delta, vec2 radius) {
  return (length(delta / max(radius, vec2(1.))) - 1.) * min(radius.x, radius.y);
}

float reveal(vec2 p) {
  if (frame < 69.) {
    float warp = fbm(p * .034 + vec2(.1, frame * .013), 36u) - .5;
    float turbulence = vnoise(p * .013, 72u) - .5;
    vec2 q = p + vec2(warp * 33., turbulence * 46. + warp * 17.);
    float x = mix(315., 349., smoothstep(1., 6., frame));
    float top = ellipse(q - vec2(x, 0.), plumes.xy);
    float r = ellipse(q - vec2(544., 360.), vec2(plumes.z * .96 + 14., plumes.z));
    float l = ellipse(q - vec2(145., 360.), vec2(plumes.w * 1.04 + 15., plumes.w));
    float d = min(top, min(frame < 13. ? 900. : r, frame < 22. ? 900. : l));
    float soften = 3. + 21. * smoothstep(25., 52., frame);
    return mix(1. - smoothstep(-soften, soften, d), 1., smoothstep(53., 69., frame));
  }
  if (frame <= 126.) return 1.;
  // 退场时烟从三个方向汇合。底部火光最后在右下角留下一个小岛。
  float f = frame - 127.;
  float n = fbm(p * .022 + vec2(frame * .047, .01), 93u) - .5;
  vec2 q = p + n * vec2(52., 64.);
  float east = length((q - vec2(693., 116.)) * vec2(.82, 1.)) - max(0., f - 3.) * 16.;
  float heel = length((q - vec2(211., 408.)) * vec2(.72, 1.)) - f * 13.8;
  float west = length((q - vec2(-6., 253.)) * vec2(.78, 1.)) - max(0., f - 7.) * 13.7;
  float seam = 213. + (18. - f) * 23. - q.y - q.x * .33;
  float d = min(min(east, west), min(heel, seam));
  float veil = smoothstep(-55., 32., d);
  veil = max(veil, (1. - smoothstep(16., 24., f)) *
    (1. - smoothstep(18., 82., length(q - vec2(447., 340.)))));
  float trail = (.14 + .26 * n) * (1. - smoothstep(13., 32., f));
  float wisp = exp(-max(0., min(p.x, p.y * 2.5)) * .022) * (.27 + .28 * n);
  return max(veil, max(trail, wisp)) * (1. - smoothstep(27., 32., f));
}

float textAt(vec2 uv, float row) {
  if (any(lessThan(uv, vec2(0.))) || any(greaterThan(uv, vec2(1.)))) return 0.;
  return texture(letters, vec2(uv.x, (row + clamp(uv.y, .013, .987)) / 5.)).r;
}

float poster(vec2 p, vec2 span, float row, float count) {
  vec2 uv = vec2((p.x - 316.) / span.x / (1. + (p.y - span.y * .5) * .00075), p.y / span.y) + vec2(.5, 0.);
  if (uv.y < 0. || uv.y > 1.) return 0.;
  // 只让中横在每个字的内部向右上倾斜，保留上下两条水平边。
  float cell = fract(uv.x * count);
  uv.y += (cell - .42) * .32 * smoothstep(.12, .38, uv.y) * (1. - smoothstep(.61, .87, uv.y));
  float inked = textAt(uv, row);
  vec2 offset = vec2(.042 / count, .013);
  return max(inked, max(textAt(uv + offset, row), textAt(uv - offset, row)));
}

float brush(vec2 p, vec2 span, float row) {
  vec2 uv = p / span + .5;
  uv.x += (uv.y - .5) * .039;
  uv.y += .025 * sin(uv.x * 28.) + .014 * sin(uv.x * 51. + 3. * uv.y);
  return textAt(uv, row);
}

float ember(vec2 p) {
  vec2 drift = p + vec2(-.85, sparks.y) * frame;
  vec2 cell = floor(drift / sparks.x);
  float j = rand2(ivec2(cell), 17u);
  vec2 d = mod(drift, sparks.x) - sparks.x * (.18 + .64 * vec2(j, rand2(ivec2(cell), 13u)));
  d.x += d.y * (j * 1.4 - .7);
  float flame = length(d / vec2(sparks.w, sparks.z * (.32 + j * .45)));
  return (1. - smoothstep(.28, 1.4, flame)) * smoothstep(.35, .92, j) *
    (.68 + .32 * sin(j * 19. + frame * .22));
}

vec3 backdrop(vec2 p) {
  vec2 q = p - vec2(316., 186.);
  float cloud = fbm(p * vec2(.011, .006) + vec2(.04, frame * .007), 39u);
  float heat = exp(-dot(q * vec2(.0038, .0068), q * vec2(.0038, .0068)));
  float flare = exp(-pow(abs(q.x) / 155., 2.)) * smoothstep(11., 121., p.y + (cloud - .5) * 103.);
  vec3 sky = vec3(11., 10., 11.) + vec3(170., 37., 21.) * heat * (.81 + cloud * .44);
  sky += vec3(112., 63., 18.) * flare * (.08 + cloud * 1.2);
  sky += vec3(118., 18., 10.) * smoothstep(126., 280., p.y + (cloud - .5) * 115.);
  sky = min(sky, vec3(239., 136., 67.));
  float chapter = poster(p - vec2(0., 51.), vec2(518., 79.), 0., 11.);
  float theme = poster(p - vec2(0., 145.5), vec2(606., 187.5), 1., 8.);
  float note = textAt((p - vec2(214., 32.)) / vec2(197., 10.), 2.);
  sky *= mix(vec3(1.), vec3(.41, .57, .57), max(max(chapter, theme), note));
  vec2 label = p - vec2(316., 114.);
  vec2 caption = p - vec2(317., 241.);
  float glow = exp(-pow(length(label / vec2(45., 17.)), 2.)) * .44;
  glow += exp(-pow(length(vec2(abs(caption.x) - 87., caption.y) / vec2(66., 56.)), 2.)) * 1.18;
  sky = mix(sky, vec3(255., 228., 209.), min(.92, glow));
  float glyph = max(brush(label, vec2(79., 25.), 3.), brush(caption, vec2(279., 70.), 4.));
  float floorLine = 301. + .00016 * q.x * q.x + (cloud - .5) * 9.;
  float shade = smoothstep(floorLine - 2., floorLine + 3., p.y) * exp(-abs(q.x) * .004);
  sky *= 1. - .74 * shade;
  float smoke = fbm(p * .037 + vec2(-frame * .009, frame * .016), 811u);
  float tongue = 57. * exp(-pow(abs(p.x - 271. + frame * .05) / 39., 2.));
  float bank = p.y + tongue + (smoke - .5) * 77. + (cloud - .5) * 48.;
  float fire = smoothstep(287., 350., bank) * (1. - smoothstep(173., 247., abs(p.x - 263.) + 24. * (smoke - .5)));
  sky = mix(sky, vec3(246., 134. + 54. * smoothstep(311., 350., p.y), 41. + 28. * smoke), fire);
  vec3 tint = sqrt(accent / vec3(1., .08866, .016));
  vec3 color = pow(clamp(sky / 255., 0., 1.), vec3(2.2)) * tint;
  return mix(color, ink, glyph);
}

vec4 post(vec2 uv) {
  vec2 p = (uv - .5) * vec2(1., -1.) * canvas + vec2(320., 180.);
  float alpha = reveal(p);
  const vec3 matte = vec3(.0033);
  if (alpha <= 0.) return solid ? vec4(matte, 1.) : vec4(0.);
  vec3 color = backdrop(p);
  vec4 actor = texture(sceneColor, uv);
  if (actor.a > 0.) {
    vec2 local = (p - runner.xy) / runner.z;
    float rim = max(smoothstep(.052, .156, abs(local.x)), 1. - smoothstep(0., .129, local.y));
    vec3 lit = actor.rgb * vec3(1.32, .95, .62) + vec3(.05, .018, .003);
    lit += vec3(.71, .41, .105) * rim * actor.a;
    color = color * (1. - actor.a) + lit;
  }
  color += vec3(1., .245, .035) * ember(p);
  if (solid) color = mix(matte, color, alpha);
  return vec4(color, 1.) * (solid ? 1. : alpha);
}
`;
