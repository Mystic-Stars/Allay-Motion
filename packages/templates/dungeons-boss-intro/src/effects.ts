import type { SetupContext } from '@allay/template-sdk';
import { glowTexture } from '../../_lib/src/dungeons/glow';
import { bool, createGui, num, rgbOf } from '../../_lib/src/gui-kit';
import { shaderQuad } from '../../_lib/src/shader-kit';
import { CARD, type IntroFrame, type IntroLayout } from './layout';

const SHADE = /* glsl */ `
varying vec2 vUv;
uniform float uDim;
uniform vec3 uShade;
void main() {
  vec2 p = vUv * 2.0 - 1.0;
  float rim = smoothstep(0.22, 1.37, length(p));
  float edge = smoothstep(0.73, 1.02, abs(p.y));
  float dark = 0.69 + rim * 0.21 + edge * 0.10;
  gl_FragColor = vec4(uShade * (1.0 - rim * 0.65), uDim * dark);
}
`;

// 以参考像素描述锻金线。沿展开前缘移动的是亮点，两端的斜切口和中间的嵌石保持原尺寸。
const RULE = /* glsl */ `
varying vec2 vUv;
uniform vec3 uGold;
uniform float uOpen, uAlpha, uHalf, uFlash, uSecond, uTime;
void main() {
  vec2 p = abs((vUv - 0.5) * vec2(1056.0, 80.0));
  float aa = max(0.68, fwidth(p.y));
  float end = uHalf * uOpen;
  float th = 1.7 + 0.8 * uSecond;
  float shaft = (1.0 - smoothstep(th, th + aa, p.y)) *
    smoothstep(9.0, 17.0, p.x) * (1.0 - smoothstep(end - 8.0, end, p.x));
  float rail = (1.0 - smoothstep(0.55, 0.55 + aa, abs(p.y - 5.6))) *
    smoothstep(26.0, 38.0, p.x) * (1.0 - smoothstep(end - 63.0, end - 26.0, p.x));
  float diamond = p.x + p.y;
  float jewel = 1.0 - smoothstep(7.0, 7.0 + aa, diamond);
  float rim = 1.0 - smoothstep(1.5, 1.5 + aa, abs(diamond - 13.0));
  float fin = abs(p.x - end) + p.y;
  float tip = 1.0 - smoothstep(7.0, 7.0 + aa, fin);
  float hot = exp(-0.004 * fin * fin) * uFlash;
  float glint = exp(-0.003 * pow(abs(p.x - mod(uTime * 370.0, 850.0) + 45.0), 2.0));
  float haze = 0.35 * exp(-0.013 * p.y * p.y) * (1.0 - smoothstep(end, end + 36.0, p.x));
  float ink = max(max(shaft, 0.72 * rail), max(tip, max(jewel, rim)));
  vec3 color = mix(uGold, vec3(1.0, 0.98, 0.88), min(1.0, glint * shaft + 0.84 * hot + 0.66 * jewel));
  gl_FragColor = vec4(color, min(1.0, ink + hot + haze) * uAlpha * min(1.0, 7.0 * uOpen));
}
`;

export const EMBERS = {
  count: 24, lifetime: [1.2, 2.9], size: [1.8, 4.5], drift: [15, 49], rise: [66, 126],
  edge: [0.35, 0.91], baseY: -92, halo: 5, alpha: 0.68, glow: 0.42, aspect: 1.5,
} as const;

export function introEffects(ctx: SetupContext, layout: IntroLayout, textWidth: number) {
  const { THREE, params } = ctx;
  const gui = createGui(ctx, 1);
  const accent = rgbOf(params.accent, '#F3CD4E');
  const dim = { value: 0 };
  const strength = num(params.dim, 0.67);
  const shade = shaderQuad(ctx, {
    fragment: SHADE, renderOrder: -10,
    uniforms: { uDim: dim, uShade: { value: new THREE.Color(rgbOf(params.shade, '#130D19')) } },
  });
  const half = Math.min(470, Math.max(238, textWidth / 2 + 63));
  const uniforms = {
    uGold: { value: new THREE.Color(accent) },
    uOpen: { value: 0 }, uAlpha: { value: 0 }, uHalf: { value: half },
    uFlash: { value: 0 }, uSecond: { value: layout.second ? 1 : 0 }, uTime: { value: 0 },
  };
  const rule = shaderQuad(ctx, { fragment: RULE, uniforms, width: CARD.width, height: 80, renderOrder: 2 });
  rule.mesh.position.y = -9;
  gui.root.add(rule.mesh);
  const texture = glowTexture(ctx, 96, 0.16);
  const pool = gui.quads(1, texture, -3);
  pool.rect(0, -CARD.width / 2, -151, CARD.width, 302);
  pool.color(0, '#130B15', 0.81);
  pool.object.renderOrder = -5;
  pool.commit();

  const count = bool(params.particles, true) ? EMBERS.count : 0;
  const rng = ctx.random('intro:' + num(params.seed, 24));
  const embers = Array.from({ length: count }, (_, i) => ({
    sign: i % 2 ? 1 : -1,
    start: rng.next(),
    width: rng.range(...EMBERS.size),
    x: rng.range(...EMBERS.edge) * half,
    drift: rng.range(...EMBERS.drift),
    rise: rng.range(...EMBERS.rise),
    lifetime: rng.range(...EMBERS.lifetime),
  }));
  const sparks = gui.quads(count, null, -1);
  const halos = gui.quads(count, texture, -2);
  sparks.object.renderOrder = -2;
  halos.object.renderOrder = -3;
  return {
    shade: shade.mesh,
    root: gui.root,
    update(frame: IntroFrame) {
      dim.value = strength * frame.dim;
      shade.mesh.visible = dim.value > 0;
      pool.setOpacity(frame.name);
      uniforms.uOpen.value = frame.line;
      uniforms.uFlash.value = frame.flash;
      uniforms.uTime.value = frame.elapsed;
      uniforms.uAlpha.value = frame.name;
      embers.forEach((e, i) => {
        const u = (e.start + frame.elapsed / e.lifetime) % 1;
        const x = e.sign * (e.x + e.drift * u);
        const y = EMBERS.baseY + e.rise * u;
        const alpha = EMBERS.alpha * frame.line * Math.sin(u * Math.PI) ** 2;
        const halo = e.width * EMBERS.halo;
        const h = e.width * EMBERS.aspect;
        sparks.rect(i, x - e.width / 2, -y - h / 2, e.width, h);
        sparks.color(i, accent, alpha);
        halos.rect(i, x - halo / 2, -y - halo / 2, halo, halo);
        halos.color(i, accent, alpha * EMBERS.glow);
      });
      sparks.commit();
      halos.commit();
    },
    dispose() {
      shade.dispose();
      rule.dispose();
      for (const batch of [pool, sparks, halos]) batch.dispose();
      texture.dispose();
    },
  };
}
