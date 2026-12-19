// D019。正交平面上的冷色散射、断环与解锁时扩开的光波。光环在石印之后。
import type { SetupContext } from '@allay/template-sdk';
import { glowTexture } from '../../_lib/src/dungeons/glow';
import { bool, createGui, num } from '../../_lib/src/gui-kit';
import { shaderQuad } from '../../_lib/src/shader-kit';
import { FIELD, TURN, type RuneFrame } from './layout';

const AURA = /* glsl */ `
varying vec2 vUv;
uniform vec3 uGlow;
uniform float uTime, uPulse, uFlash, uWave, uAlpha, uSectors;

float lineAt(float v, float width, float aa) {
  return 1.0 - smoothstep(width, width + aa, abs(v));
}
void main() {
  vec2 p = (vUv - 0.5) * 2.0;
  float r = length(p);
  float angle = atan(p.y, p.x + 0.00001);
  float aa = max(0.002, fwidth(r));
  float feather = 1.0 - smoothstep(0.75, 1.0, r);
  float radial = exp(-4.8 * r * r);
  float beams = pow(max(0.0, cos(17.0 * angle + uTime * 0.74 + sin(3.0 * angle))), 6.0);
  float spokes = pow(max(0.0, cos(8.0 * angle - 1.1 * uTime)), 4.0);
  float haze = radial * (0.76 + 0.18 * uPulse + beams * 0.58 + spokes * 0.28);
  // 两条反转的断环。每段端部留出缺口，外圈刻度与内圈反向移动。
  float inner = 0.531 + 0.009 * uPulse;
  float arc = smoothstep(-0.28, 0.02, cos(uSectors * angle - uTime * 1.24));
  float ticks = smoothstep(0.68, 0.96, cos(8.0 * uSectors * angle + uTime * 2.0));
  float outer = smoothstep(-0.13, 0.19, cos(uSectors * angle + uTime * 0.53));
  float ring = (0.56 * lineAt(r - inner, 0.0036, aa) + 0.14 * lineAt(r - inner, 0.022, aa)) * arc;
  ring += (0.4 * lineAt(r - 0.601, 0.002, aa) + 0.45 * ticks * lineAt(r - 0.62, 0.012, aa)) * outer;
  float front = abs(r - (0.38 + uWave * 0.54));
  float shock = (lineAt(front, 0.007, aa) + 0.44 * exp(-45.0 * front)) * uFlash;
  float glint = ring + shock + 0.31 * beams * uFlash;
  vec3 color = mix(uGlow, vec3(0.94, 1.0, 1.0), min(1.0, glint * 0.94));
  float alpha = min(1.0, haze + glint) * feather * uAlpha;
  gl_FragColor = vec4(color, alpha);
}
`;

// 自建粒子。位置、尺寸和闪烁相位只在 setup 抽取，绕中心缓慢上浮后消隐。
export const MOTES = {
  count: 28, radius: [112, 188], size: [3, 7.5], lifetime: [1.15, 2.45], rise: 57,
  orbit: 0.32, halo: 5.4, opacity: 0.5, stars: 4, length: 3.4, width: 0.32,
  white: '#EDFFFF', minimum: 0.34, spread: 0.17,
} as const;

export function runeEffects(ctx: SetupContext, accent: string, second: boolean) {
  const { THREE, params } = ctx;
  const gui = createGui(ctx, 1);
  const uniforms = {
    uGlow: { value: new THREE.Color(accent) },
    uSectors: { value: second ? 8 : 4 },
    uTime: { value: 0 }, uPulse: { value: 0 }, uFlash: { value: 0 },
    uWave: { value: 0 }, uAlpha: { value: 0 },
  };
  const halo = shaderQuad(ctx, {
    width: FIELD.halo, height: FIELD.halo, fragment: AURA, uniforms, renderOrder: -6,
  });
  halo.mesh.position.z = -160;
  gui.root.add(halo.mesh);

  const count = bool(params.particles, true) ? MOTES.count : 0;
  const rng = ctx.random('rune:' + num(params.seed, 19));
  const motes = Array.from({ length: count }, (_, i) => ({
    start: rng.next(),
    angle: (i + rng.next()) * TURN / count,
    radius: rng.range(...MOTES.radius),
    size: rng.range(...MOTES.size),
    lifetime: rng.range(...MOTES.lifetime),
    star: i % MOTES.stars === 0,
  }));
  const texture = glowTexture(ctx, 64, 0.05);
  const fog = gui.quads(count, texture, -145);
  const sparks = gui.quads(count * 2, null, -144);
  fog.object.renderOrder = -5;
  sparks.object.renderOrder = -4;
  fog.object.visible = sparks.object.visible = count > 0;

  return {
    root: gui.root,
    update(frame: RuneFrame) {
      uniforms.uTime.value = frame.elapsed;
      uniforms.uAlpha.value = frame.alpha;
      uniforms.uWave.value = frame.wave;
      uniforms.uFlash.value = frame.flash;
      uniforms.uPulse.value = frame.pulse;
      // 图案向内收，冲击环仍扩到外缘；粒子与图案共用一个原点。
      gui.root.position.y = frame.y;
      gui.root.scale.setScalar(Math.max(0.0001, frame.scale * (second ? 0.9 : 1)));
      motes.forEach((mote, i) => {
        const u = (mote.start + frame.elapsed / mote.lifetime) % 1;
        const angle = mote.angle + MOTES.orbit * u;
        const radius = mote.radius * (1 + MOTES.spread * frame.flash);
        const x = radius * Math.cos(angle);
        const y = radius * Math.sin(angle) + MOTES.rise * (u - 0.5);
        const pulse = Math.sin(u * Math.PI);
        const alpha = frame.alpha * pulse * pulse;
        const size = mote.size * (MOTES.minimum + (1 - MOTES.minimum) * pulse);
        const h = size * MOTES.halo;
        fog.rect(i, x - h / 2, -y - h / 2, h, h);
        fog.color(i, accent, alpha * MOTES.opacity);
        const width = mote.star ? size * MOTES.width : size;
        const height = mote.star ? size * MOTES.length : size;
        sparks.rect(i * 2, x - width / 2, -y - height / 2, width, height);
        sparks.color(i * 2, mote.star ? MOTES.white : accent, alpha);
        if (mote.star) {
          sparks.rect(i * 2 + 1, x - height / 2, -y - width / 2, height, width);
          sparks.color(i * 2 + 1, MOTES.white, alpha);
        }
      });
      fog.commit();
      sparks.commit();
    },
    dispose() {
      halo.dispose();
      fog.dispose();
      sparks.dispose();
      texture.dispose();
    },
  };
}
