import type { SetupContext } from '@allay/template-sdk';
import { glowTexture, lightBeam } from '../../_lib/src/dungeons/glow';
import { bool, createGui, num } from '../../_lib/src/gui-kit';
import { linearColor, shaderQuad } from '../../_lib/src/shader-kit';
import { CHESTS, type ChestFrame, type ChestKind, type ChestLayout } from './layout';

// 箱口是扩张圆的原点。半径取最远的画角，铺满段直接写 1，避免窄屏、偏置和子帧在边角漏底。
// 前沿有两层色带，后方的光束宽窄交替；中心保留主体和物品，剪辑点也能作封面。
const FLOOD = /* glsl */ `
varying vec2 vPos;
uniform vec2 uCenter;
uniform vec3 uLight, uCore, uFill;
uniform float uRadius, uSpread, uAge;
void main() {
  vec2 d = vPos - uCenter;
  float r = length(d) / uRadius;
  float a = atan(d.y, abs(d.x) + 0.01) + 1.57;
  float rays = pow(max(0.0, cos(21.0 * a + 0.37 * uAge + sin(5.0 * a))), 6.0);
  float fans = 0.5 + 0.5 * cos(13.0 * a - uAge * 0.63);
  float flare = (0.28 * rays + 0.14 * fans) * (1.0 - smoothstep(0.05, 0.92, r));
  float wave = uSpread * (1.16 + 0.05 * fans + 0.036 * rays) - r;
  float edge = 1.0 - smoothstep(0.01, 0.12, abs(wave - 0.07));
  float alpha = uSpread >= 1.0 ? 1.0 : smoothstep(0.0, 0.13, wave);
  vec3 color = mix(uFill, uLight, 0.38 * smoothstep(0.26, 0.9, r));
  color = mix(color, uCore, clamp(flare + edge * 0.64 + 0.88 * exp(-r * r * 19.0), 0.0, 1.0));
  gl_FragColor = vec4(color, alpha);
}
`;

export const SPARKS = {
  count: 38, radius: [126, 356], size: [3.5, 9.5], delay: [0, 0.33],
  // 最外侧连光晕也落在标题上方，底部停靠且没有边距时仍能完整看到。
  fan: 0.64, gravity: 63, glintEvery: 5, glintLength: 3.7, glintWidth: 0.29,
  haloSize: 5, haloAlpha: 0.52, drift: 14, pulse: 6, white: '#FFFFEB',
  sizePulse: 0.16, alphaPulse: 0.24, fadeIn: 0.2,
} as const;

type Camera = InstanceType<SetupContext['THREE']['Camera']>;

export function chestEffects(ctx: SetupContext, layout: ChestLayout, kind: ChestKind, camera: Camera) {
  const { params, stage, THREE } = ctx;
  const { light, core } = CHESTS[kind];
  const { center, radius, mouth, worldPerUnit } = layout;
  const width = stage.width + 16;
  const height = stage.height + 16;
  const uniforms = {
    uStage: { value: new THREE.Vector2(width, height) },
    uCenter: { value: new THREE.Vector2(center.x, center.y) },
    uRadius: { value: radius },
    uLight: { value: new THREE.Color(light) },
    uCore: { value: new THREE.Color(core) },
    uFill: { value: linearColor(ctx, params.fill, '#E87927') },
    uAge: { value: 0 },
    uSpread: { value: 0 },
  };
  const flood = shaderQuad(ctx, { width, height, fragment: FLOOD, uniforms, renderOrder: -30 });
  flood.material.depthTest = true;
  flood.mesh.position.set(0, 0, -32).applyQuaternion(camera.quaternion);
  flood.mesh.quaternion.copy(camera.quaternion);
  flood.mesh.scale.setScalar(worldPerUnit);

  const gui = createGui(ctx, 1);
  gui.root.quaternion.copy(camera.quaternion);
  const glow = glowTexture(ctx, 96, 0.08);
  const shadow = gui.quads(1, glow, -240);
  shadow.rect(0, -198, -127, 396, 254);
  shadow.color(0, '#1D0F27', 0.9);
  shadow.commit();
  shadow.object.renderOrder = -8;
  const heart = gui.quads(2, glow, 300);
  heart.color(0, light);
  heart.color(1, core);
  heart.object.renderOrder = 4;
  const beams = [-0.86, -0.42, 0, 0.42, 0.86].map((angle, i) => {
    const narrow = i % 2 !== 0;
    const beam = lightBeam(ctx, {
      width: narrow ? 48 : 115, height: narrow ? 361 : 308, color: narrow ? '#FFFBE4' : core,
      shape: { base: narrow ? 0.96 : 0.74, falloff: 1.06, soft: 0.8 },
    });
    beam.mesh.position.set(angle * 36, mouth, 285);
    beam.mesh.rotation.z = -angle * (layout.second ? 0.76 : 1);
    beam.mesh.renderOrder = 3;
    gui.root.add(beam.mesh);
    return beam;
  });

  const count = bool(params.particles, true) ? SPARKS.count : 0;
  const random = ctx.random('chest:' + num(params.seed, 18));
  const sparks = Array.from({ length: count }, (_, i) => ({
    angle: random.range(-SPARKS.fan, SPARKS.fan) * Math.PI,
    radius: random.range(...SPARKS.radius),
    size: random.range(...SPARKS.size),
    delay: random.range(...SPARKS.delay),
    phase: random.next() * 2 * Math.PI,
    glint: i % SPARKS.glintEvery === 0,
  }));
  const dots = gui.quads(2 * count, null, 340);
  const halos = gui.quads(count, glow, 339);
  dots.object.renderOrder = 6;
  halos.object.renderOrder = 5;
  dots.object.visible = halos.object.visible = count > 0;
  return {
    billboard: gui.root,
    update(frame: ChestFrame) {
      const { spread, age, flash, light: intensity } = frame;
      flood.mesh.visible = frame.visible && spread > 0;
      uniforms.uSpread.value = spread;
      uniforms.uAge.value = age;
      shadow.setOpacity(frame.floor);
      const size = 270 + flash * 180;
      heart.rect(0, -size * 0.67, -mouth - size * 0.5, size * 1.34, size);
      heart.rect(1, -size * 0.39, -mouth - size * 0.23, size * 0.78, size * 0.46);
      heart.setOpacity(intensity * (0.67 + 0.33 * flash));
      heart.commit();
      for (const beam of beams) {
        beam.setReach(Math.min(1.02, frame.burst * 4) * (1 - frame.exit));
        beam.setOpacity(intensity * (0.62 + flash * 0.38));
      }
      sparks.forEach((spark, i) => {
        const u = Math.max(0, frame.burst - spark.delay) / (1 - spark.delay);
        const phase = spark.phase + age * SPARKS.pulse;
        const r = spark.radius * (2 * u - u * u) * (1 - frame.exit);
        const x = r * Math.sin(spark.angle);
        const y = mouth + r * Math.cos(spark.angle) - SPARKS.gravity * u * u + SPARKS.drift * Math.sin(phase) * u;
        const dim = 1 - Math.cos(phase);
        const s = spark.size * (1 - SPARKS.sizePulse * dim);
        const a = intensity * Math.min(1, u / SPARKS.fadeIn) * (1 - SPARKS.alphaPulse * dim);
        const h = SPARKS.haloSize * s;
        halos.rect(i, x - h / 2, -y - h / 2, h, h);
        halos.color(i, light, SPARKS.haloAlpha * a);
        const w = spark.glint ? SPARKS.glintLength * s : s;
        const d = spark.glint ? SPARKS.glintWidth * s : s;
        dots.rect(i * 2, x - d / 2, -y - w / 2, d, w);
        dots.color(i * 2, spark.glint ? SPARKS.white : core, a);
        if (spark.glint) {
          dots.rect(i * 2 + 1, x - w / 2, -y - d / 2, w, d);
          dots.color(i * 2 + 1, SPARKS.white, a);
        }
      });
      dots.commit();
      halos.commit();
    },
    dispose() {
      ctx.scene.remove(flood.mesh);
      flood.dispose();
      for (const beam of beams) {
        beam.mesh.geometry.dispose();
        const materials = Array.isArray(beam.mesh.material) ? beam.mesh.material : [beam.mesh.material];
        for (const material of materials) material.dispose();
      }
      for (const batch of [dots, halos, heart, shadow]) batch.dispose();
      glow.dispose();
    },
  };
}
