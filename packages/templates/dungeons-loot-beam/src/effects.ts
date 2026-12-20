import type { SetupContext } from '@allay/template-sdk';
import { glowTexture, lightBeam } from '../../_lib/src/dungeons/glow';
import { GILDED, rarityColors, type Rarity } from '../../_lib/src/dungeons/rarity';
import { bool, createGui, num } from '../../_lib/src/gui-kit';
import { shaderQuad } from '../../_lib/src/shader-kit';
import type { LootFrame } from './layout';

// 在水平面上画落点，椭圆由俯视相机自然投影。内圈是脉动的光斑，外圈只在触地时扩散一次。
const FOOT = /* glsl */ `
varying vec2 vUv;
uniform vec3 uGlow;
uniform vec3 uEdge;
uniform float uPulse;
uniform float uShock;
uniform float uLight;
void main() {
  vec2 p = vUv * 2.0 - 1.0;
  float r = length(p);
  float aa = max(0.002, fwidth(r) * 0.65);
  float rim = 0.41 + 0.033 * uPulse;
  float ring = 1.0 - smoothstep(0.004, 0.012 + aa, abs(r - rim));
  float wave = 1.0 - smoothstep(0.006, 0.025 + aa, abs(r - (0.15 + 0.77 * uShock)));
  float core = exp(-r * r * 21.0);
  float pool = exp(-r * r * 4.1) * (1.0 - smoothstep(0.74, 1.0, r));
  float accent = ring * (0.32 + uPulse * 0.25) + wave * (1.0 - uShock);
  float a = min(1.0, core * 0.85 + pool * 0.48 + accent);
  vec3 c = mix(uGlow, uEdge, clamp(accent * 1.5, 0.0, 1.0));
  gl_FragColor = vec4(mix(c, vec3(1.0), core * 0.82), a * uLight);
}
`;

// 自建粒子。每颗有固定的初相、半径、寿命和尺寸，相位在生命两端消隐。
export const MOTES = {
  count: { common: 0, rare: 8, unique: 22 },
  gildedExtra: 6,
  period: [1.05, 2.15],
  radius: [18, 80],
  size: [2.5, 6.5],
  height: [155, 362],
  flareEvery: 4,
  flareLength: 2.6,
  halo: 5,
  haloOpacity: 0.54,
  drift: 0.72,
  inward: 0.44,
  minScale: 0.3,
  flareWidth: 1 / 3,
  white: '#fff9ec',
} as const;

const TURN = 2 * Math.PI;

export function lootEffects(ctx: SetupContext, rarity: Rarity, gilded: boolean, second: boolean) {
  const { params, THREE } = ctx;
  const palette = rarityColors(rarity, gilded);
  const edge = gilded ? GILDED.glow : palette.glow;
  const glow = glowTexture(ctx, 96, 0.08);
  const gui = createGui(ctx, 1);
  // 所有光层留在模型后面，即使掉落物是方块，光柱也不会穿过正面。
  const shadow = gui.quads(1, glow, -222);
  shadow.object.renderOrder = -9;
  shadow.color(0, '#06040b');
  const base = {
    uGlow: { value: new THREE.Color(palette.color) },
    uEdge: { value: new THREE.Color(edge) },
    uPulse: { value: 0 },
    uShock: { value: 0 },
    uLight: { value: 0 },
  };
  const pool = shaderQuad(ctx, { width: 306, height: 306, uniforms: base, renderOrder: -8, fragment: FOOT });
  pool.material.depthTest = true;
  pool.mesh.rotation.x = -Math.PI / 2;

  const width = second ? 0.84 : 1;
  const columns = [
    { width: 190, height: 406, color: palette.color, base: 0.48, soft: 1, falloff: 1.35, x: 0 },
    { width: 67, height: 464, color: palette.glow, base: 0.65, soft: 0.58, falloff: 1.1, x: 0 },
    { width: 17, height: 427, color: '#fffdf5', base: 0.86, soft: 0.92, falloff: 1.38, x: 0 },
  ];
  // 镀金是附加修饰，保留光柱的稀有度底色。
  if (gilded) {
    for (const x of [-38, 38]) columns.push({ width: 7, height: 318, color: edge, base: 0.9, soft: 0.8, falloff: 1.2, x });
  }
  const beams = columns.map((c, i) => {
    const beam = lightBeam(ctx, { width: c.width * width, height: c.height, color: c.color, shape: c });
    beam.mesh.position.set(c.x * width, 0, -210 + i);
    beam.mesh.renderOrder = -7 + i;
    gui.root.add(beam.mesh);
    return beam;
  });
  const count = bool(params.particles, true) ? MOTES.count[rarity] + (gilded ? MOTES.gildedExtra : 0) : 0;
  const rng = ctx.random('loot:' + num(params.seed, 13));
  const motes = Array.from({ length: count }, (_, i) => ({
    phase: rng.next(),
    period: rng.range(...MOTES.period),
    radius: rng.range(...MOTES.radius),
    height: rng.range(...MOTES.height),
    size: rng.range(...MOTES.size),
    angle: rng.next() * TURN,
    color: gilded && i % 2 === 0 ? GILDED.color : palette.glow,
    flare: rarity === 'unique' && i % MOTES.flareEvery === 0,
  }));
  const halos = count ? gui.quads(count, glow, -192) : null;
  const sparks = count ? gui.quads(3 * count, null, -191) : null;
  if (halos) halos.object.renderOrder = -2;
  if (sparks) sparks.object.renderOrder = -1;

  return {
    billboard: gui.root,
    pool: pool.mesh,
    update(frame: LootFrame) {
      const { pulse, reach, light, elapsed, shock } = frame;
      const spread = 146 + frame.height * 0.34;
      shadow.rect(0, frame.x - spread / 2, -frame.groundY - spread * 0.18, spread, spread * 0.36);
      shadow.setOpacity(frame.alpha * 0.46 * (1 - frame.height / 400));
      shadow.commit();
      base.uPulse.value = pulse;
      base.uShock.value = shock;
      base.uLight.value = light;
      beams.forEach((beam, i) => {
        beam.setReach(reach);
        beam.setOpacity(light * (0.75 + 0.25 * pulse));
        beam.mesh.scale.x = 1 + (i === 0 ? 0.19 : 0.08) * (pulse - 0.5);
      });
      if (!halos || !sparks) return;
      motes.forEach((m, i) => {
        const age = (m.phase + elapsed / m.period) % 1;
        const envelope = Math.sin(age * Math.PI);
        const alpha = envelope * light;
        const dx = m.radius * Math.cos(m.angle + TURN * age * MOTES.drift) * (1 - age * MOTES.inward);
        const dy = -m.height * age * reach;
        const size = m.size * (MOTES.minScale + envelope * (1 - MOTES.minScale));
        const diameter = size * MOTES.halo;
        halos.rect(i, dx - diameter / 2, dy - diameter / 2, diameter, diameter);
        halos.color(i, m.color, alpha * MOTES.haloOpacity);
        const j = 3 * i;
        sparks.rect(j, dx - size / 2, dy - size / 2, size, size);
        sparks.color(j, m.flare ? MOTES.white : m.color, alpha);
        if (m.flare) {
          const arm = size * MOTES.flareLength;
          const thickness = size * MOTES.flareWidth;
          sparks.rect(j + 1, dx - thickness / 2, dy - arm / 2, thickness, arm);
          sparks.rect(j + 2, dx - arm / 2, dy - thickness / 2, arm, thickness);
          sparks.color(j + 1, m.color, alpha);
          sparks.color(j + 2, m.color, alpha);
        }
      });
      halos.commit();
      sparks.commit();
    },
    dispose() {
      for (const beam of beams) {
        beam.mesh.geometry.dispose();
        const material = beam.mesh.material;
        if (Array.isArray(material)) material.forEach((part) => part.dispose());
        else material.dispose();
      }
      shadow.dispose();
      pool.dispose();
      halos?.dispose();
      sparks?.dispose();
      glow.dispose();
    },
  };
}
