// D006 传送 allay.builtin.dungeons-portal-warp（docs/templates/dungeons-portal-warp.md）。转场：
// 画面下方中央地上的传送光圈亮起（俯视压扁的椭圆，带一圈刻纹），光柱升起、方块光点往上飘；旋涡从光圈卷起、一边收紧一边铺满画面
// （剪辑点前后全不透明）；退出时旋涡从中间散开。整个画面是一个全屏着色器，每个量都是 t 的闭式函数。只用公开的模板接口。
import type { SetupContext, TemplateInstance, TemplateModule } from '@allay/template-sdk';
import { transitionWindows } from '../../_lib/src/timing';
import { GLSL_COMMON, linearColor, outputPixel, shaderQuad } from '../../_lib/src/shader-kit';
import { num } from '../../_lib/src/gui-kit';
import { FEATHER, holeRadius, RING_FLAT, RING_R, RING_Y, swirlCenter, swirlRadius, warpAt } from './layout';

const FRAGMENT = /* glsl */ `
${GLSL_COMMON}
uniform float uCharge;
uniform float uPillar;
uniform float uRadius;
uniform float uHole;
uniform vec2 uCenter;
uniform vec2 uRingC;
uniform float uRingR;
uniform float uFlat;
uniform float uTime;
uniform float uSwirl;
uniform float uFeather;
uniform float uParticles;
uniform float uSeed;
uniform vec3 uInner;
uniform vec3 uOuter;
uniform vec3 uDeep;
varying vec2 vPos;

void main() {
  vec2 p = vPos;
  float H = uStage.y;

  // ---- 旋涡：对数螺旋的明暗带，中心亮；半径内不透明，退出时中间开洞
  vec2 s = p - uCenter;
  float d = length(s);
  float ang = atan(s.y, s.x);
  float spin = uTime * uSwirl;
  float bands = 0.5 + 0.5 * sin(ang * 3.0 + log(d + 0.02 * H) * 7.0 - spin);
  float fine = 0.5 + 0.5 * sin(ang * 7.0 + log(d + 0.02 * H) * 13.0 - spin * 1.6);
  vec3 sc = mix(uDeep, uOuter, bands * 0.75 + fine * 0.15);
  sc = mix(sc, uInner, exp(-d / (0.16 * H)) * 0.9);
  float swA = 1.0 - smoothstep(uRadius - uFeather, uRadius, d);
  swA *= smoothstep(uHole, uHole + uFeather, d);
  vec4 col = pm(sc, swA);

  // ---- 地上的光圈：压扁的椭圆，外圈亮、里圈一道细圈，中间淡淡的光；外圈有 16 段刻纹在慢慢转
  vec2 q = p - uRingC;
  q.y /= uFlat;
  float rd = length(q) / uRingR;
  float qa = atan(q.y, q.x) / 6.2831853;
  float ticks = 0.65 + 0.35 * step(0.5, fract(qa * 16.0 + uTime * 0.25));
  float ring = exp(-pow((rd - 1.0) / 0.07, 2.0)) * ticks + 0.55 * exp(-pow((rd - 0.74) / 0.035, 2.0));
  float disk = (1.0 - smoothstep(0.0, 1.0, rd)) * 0.35;
  float ringA = uCharge * clamp(ring + disk, 0.0, 1.0);

  // ---- 光柱：从光圈中心往上，中间亮、两边按高斯落下，顶上淡出
  float px = (p.x - uRingC.x) / (uRingR * 0.62);
  float py = (p.y - uRingC.y) / max(uPillar * H, 1.0);
  float pillarA = uCharge * exp(-px * px * 2.2) * step(0.0, py) * (1.0 - smoothstep(0.55, 1.0, py)) * 0.8;
  float core = exp(-px * px * 14.0);

  // ---- 往上飘的方块光点：按列散列，每列一颗，循环上升
  float cell = 0.018 * H;
  float pa = 0.0;
  if (uParticles > 0.0) {
    float col0 = floor((p.x - uRingC.x) / cell);
    for (int k = -1; k <= 1; k++) {
      float c = col0 + float(k);
      if (abs(c) * cell > uRingR * 0.9) continue;
      uint h = hashU(uint(int(c) + 4096) * 747796405u + uint(uSeed));
      float r1 = float(h & 1023u) / 1023.0;
      float r2 = float((h >> 10) & 1023u) / 1023.0;
      if (r2 > uParticles) continue;
      float speed = 0.18 + 0.22 * r1;
      float y = fract(r2 * 7.0 + uTime * speed) * 0.55 * H;
      vec2 cpos = vec2(uRingC.x + (c + 0.5) * cell, uRingC.y + y);
      vec2 dd = abs(p - cpos);
      float sz = cell * (0.22 + 0.18 * r1) * (1.0 - y / (0.55 * H));
      pa = max(pa, step(max(dd.x, dd.y), sz) * (1.0 - y / (0.55 * H)));
    }
  }
  float lightA = clamp(max(max(ringA, pillarA), pa * uCharge), 0.0, 1.0);
  vec3 lc = mix(uInner, vec3(1.0), max(core * pillarA, pa) * 0.8);
  col = over(pm(lc, lightA), col);
  if (col.a <= 0.0) discard;
  gl_FragColor = straight(col);
}
`;

const template: TemplateModule = {
  async setup(ctx: SetupContext): Promise<TemplateInstance> {
    const { stage, params, THREE } = ctx;
    const win = transitionWindows(stage.fps, num(params.inDuration, 1.6), num(params.hold, 0.3), num(params.outDuration, 0.8));
    const phases = { inStart: win.in.start, inEnd: win.in.end, outStart: win.out.start, outEnd: win.out.end };
    const px = outputPixel(stage);
    const u = {
      uCharge: { value: 0 },
      uPillar: { value: 0 },
      uRadius: { value: 0 },
      uHole: { value: -1 },
      uCenter: { value: new THREE.Vector2(0, RING_Y * stage.height) },
      uRingC: { value: new THREE.Vector2(0, RING_Y * stage.height) },
      uRingR: { value: RING_R * stage.height * num(params.ringSize, 1) },
      uFlat: { value: RING_FLAT },
      uTime: { value: 0 },
      uSwirl: { value: num(params.swirl, 3) },
      uFeather: { value: Math.max(FEATHER * stage.height, 3 * px) },
      uParticles: { value: Math.min(1, Math.max(0, num(params.particles, 0.6))) },
      uSeed: { value: Math.abs(Math.round(num(params.seed, 1))) % 100000 },
      uInner: { value: linearColor(ctx, params.color, '#9FD8FF') },
      uOuter: { value: linearColor(ctx, params.outerColor, '#6A4BD8') },
      uDeep: { value: linearColor(ctx, params.deepColor, '#1A1050') },
    };
    const quad = shaderQuad(ctx, { fragment: FRAGMENT, uniforms: u });

    const gain = num(params.volume, 0.8);
    if (typeof params.chargeSound === 'string') ctx.audio.cue(params.chargeSound, win.in.start, { gain });
    if (typeof params.warpSound === 'string') ctx.audio.cue(params.warpSound, win.in.start + (win.in.end - win.in.start) * 0.55, { gain });

    return {
      duration: win.duration,
      cutTime: win.cutTime,
      update(t: number) {
        const w = warpAt(t, phases);
        const c = swirlCenter(w.rise, stage);
        u.uCharge.value = w.charge;
        u.uPillar.value = w.pillar * 0.75;
        u.uCenter.value.set(c.x, c.y);
        // 还没开始卷时旋涡半径为 0（看不见）
        u.uRadius.value = w.fill > 0 ? swirlRadius(w.fill, stage, c) : 0;
        u.uHole.value = holeRadius(w.open, stage);
        u.uTime.value = t;
      },
      dispose() {
        quad.dispose();
      },
    };
  },
};

export default template;
