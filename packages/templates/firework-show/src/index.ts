// 096 烟花 allay.builtin.firework-show（docs/templates/firework-show.md）。叠加层。
// 几枚火箭（item/firework_rocket）拖着火星从画面下边升空，在空中炸成小球、大球、星形、苦力怕脸或迸裂形：
// 火星（particle/spark_7…0，按年龄换图）带阻力和重力飞散，可以带拖尾、闪烁、渐变色；炸开的那一下有一团闪光（particle/flash）。
// 每颗火星的出生、方向、颜色在 setup 里用 ctx.random 定好，位置在顶点着色器里按 t 的闭式算（_lib/particle-sprites）。
// 只用公开的模板接口：THREE 从 ctx 拿，只从 template-sdk 做类型导入（docs/04-templates.md 4.9）。
import type { SetupContext, TemplateInstance, TemplateModule } from '@allay/template-sdk';
import { sampleIndices } from '../../_lib/src/cues';
import { bool, num, rgbOf, str } from '../../_lib/src/gui-kit';
import { cuePosition, FALLBACK_DISC, FALLBACK_SQUARE, GLSL_AGE_FRAME, spriteFrames, spriteParticles } from '../../_lib/src/particle-sprites';
import { overlayWindows } from '../../_lib/src/timing';
import { budgetScale, launchTimes, rocketRise, SHAPE_COUNT, SHAPE_SPEED, shapeDirections, SHAPES, SPARK_DRAG, SPARK_LIFE, TRAIL_LIFE, TRAIL_TAUS, type Shape } from './layout';

/** 火星和火箭尾焰加起来最多这么多个实例（另有火箭、闪光各一发一个） */
const BUDGET = 4600;

const SPARK_MOTION = /* glsl */ `
${GLSL_AGE_FRAME}
attribute vec4 aA;
attribute vec4 aB;
attribute vec4 aC;
attribute vec4 aD;
uniform float uDrag;
uniform float uGravity;
uniform float uEnd;
uniform float uTrailLife;
vec2 sparkOffset(float s, vec2 v) {
  float k = uDrag;
  float e = (1.0 - exp(-k * s)) / k;
  return vec2(v.x * e, v.y * e - uGravity * (s - e) / k);
}
bool particle(out Particle p) {
  float tau = aB.w;
  float life = aA.w;
  float s;
  float alpha;
  float frameAge;
  if (tau > 0.0) {
    // 拖尾的残影：火星在年龄 tau 时留下的一颗，原地慢慢落下、淡掉
    s = uTime - (aA.z + tau);
    if (s < 0.0 || s > uTrailLife) return false;
    p.pos = aA.xy + sparkOffset(tau, aB.xy) - vec2(0.0, 0.5 * uGravity * s * s);
    p.size = aB.z * 0.8;
    alpha = 0.7 * (1.0 - s / uTrailLife);
    frameAge = (tau + s) / life;
  } else {
    s = uTime - aA.z;
    if (s < 0.0 || s > life) return false;
    float f = s / life;
    p.pos = aA.xy + sparkOffset(s, aB.xy);
    p.size = aB.z;
    // 寿命过半之后淡掉（游戏里的火星），闪烁的每 3 刻一明一暗（layout.ts 的 twinkleHidden）
    alpha = f < 0.5 ? 1.0 : 1.0 - (f - 0.5) * 2.0;
    if (aC.w > 0.5 && s * 20.0 >= life * 20.0 / 3.0 && mod(floor((s * 20.0 + life * 20.0) / 3.0), 2.0) < 0.5) alpha = 0.0;
    frameAge = f;
  }
  // 渐变色：寿命过半之后往渐变色走（layout.ts 的 fadeMix）
  float fm = aD.w * clamp((frameAge - 0.5) / 0.3, 0.0, 1.0);
  p.tint = mix(aC.rgb, aD.rgb, fm);
  p.frame = ageFrame(frameAge, 8.0);
  p.alpha = alpha * clamp((uEnd - uTime) / 0.15, 0.0, 1.0);
  return true;
}
`;

const ROCKET_MOTION = /* glsl */ `
attribute vec4 aA;
attribute vec4 aB;
uniform vec3 uTint;
bool particle(out Particle p) {
  float s = uTime - aA.z;
  if (s < 0.0 || s > aA.w) return false;
  float u = s / aA.w;
  // 越飞越快（layout.ts 的 rocketRise），横向略漂
  float r = (u + u * u) * 0.5;
  p.pos = vec2(mix(aA.x, aB.x, u * u), mix(aA.y, aB.y, r));
  p.size = aB.z;
  // 物品图标的火箭头朝右上，转 45° 朝上
  p.rot = 0.7853981634;
  p.tint = uTint;
  return true;
}
`;

const FLASH_MOTION = /* glsl */ `
attribute vec4 aA;
attribute vec4 aB;
bool particle(out Particle p) {
  float s = uTime - aA.z;
  if (s < 0.0 || s > aA.w) return false;
  // 游戏的闪光（4 刻）：大小 7.1·sin(x·π/4)，不透明度 0.6 − x/8，x 是刻数（layout.ts 的 flashAt）
  float x = s * 20.0;
  p.pos = aA.xy;
  p.size = aB.w * max(0.0, sin(x * 0.7853981634));
  p.alpha = max(0.0, 0.6 - x / 8.0);
  p.tint = aB.rgb;
  return true;
}
`;

const linear = (ctx: SetupContext, hex: string): [number, number, number] => {
  const c = new ctx.THREE.Color(hex);
  return [c.r, c.g, c.b];
};

const template: TemplateModule = {
  async setup(ctx: SetupContext): Promise<TemplateInstance> {
    const { THREE, stage, params } = ctx;
    const W = stage.width;
    const H = stage.height;
    const short = Math.min(W, H);
    const hold = num(params.hold, 2);
    const win = overlayWindows(stage.fps, num(params.inDuration, 0.1), hold, num(params.outDuration, 3.6));
    const end = win.out.end;
    const shells = Math.max(1, Math.round(num(params.shells, 5)));
    const shapeParam = str(params.shape, 'mixed');
    const R = num(params.burstSize, 0.2) * short;
    const sparkSize = num(params.sparkSize, 0.022) * short;
    const density = num(params.density, 1);
    const trail = bool(params.trail, true);
    const twinkle = bool(params.twinkle, false);
    const fade = bool(params.fade, true);
    const showRocket = bool(params.rocket, true);
    const flight = showRocket ? num(params.flightTime, 1) : 0;
    const gravity = num(params.gravity, 1) * R * 0.35;
    const colors = [rgbOf(params.color1, '#B3312C'), rgbOf(params.color2, '#41CD34'), rgbOf(params.color3, '#6689D3')].map((h) => linear(ctx, h));
    const fadeColor = linear(ctx, rgbOf(params.fadeColor, '#F0F0F0'));
    const rng = ctx.random('fireworks');
    const rand = () => rng.next();

    // 每一发：形状、发射点、爆炸点、颜色
    const launches = launchTimes(win.in.end, hold, shells);
    const order = rng.shuffle(Array.from({ length: shells }, (_, k) => k));
    const plan = launches.map((launch, k) => {
      const shape: Shape = SHAPES.find((v) => v === shapeParam) ?? SHAPES[k % SHAPES.length]!;
      const slot = order[k]!;
      const x1 = ((slot + 0.5 + 0.5 * (rand() - 0.5)) / shells - 0.5) * W * 0.76;
      const r = R * SHAPE_SPEED[shape];
      // 爆炸点：画面中线以上，整团火星不出顶边
      const top = H / 2 - r * 1.1 - sparkSize;
      const y1 = Math.min(top, H * (0.02 + 0.28 * rand()));
      const x0 = x1 - (rand() - 0.5) * W * 0.08;
      const y0 = -H / 2 - sparkSize;
      return { shape, launch, explode: launch + flight, x0, y0, x1, y1, color: colors[k % colors.length]!, r };
    });

    // 粒子预算：火星 ×（拖尾时 1 + 残影数）+ 火箭尾焰
    const trailCopies = trail ? TRAIL_TAUS.length : 0;
    const rocketTrail = showRocket ? 12 : 0;
    const planned = plan.reduce((n, s) => n + Math.round(SHAPE_COUNT[s.shape] * density) * (1 + trailCopies), 0) + rocketTrail * shells;
    const scale = budgetScale(planned, BUDGET);
    const perShell = plan.map((s) => Math.max(8, Math.floor(SHAPE_COUNT[s.shape] * density * scale)));
    const sparkCount = perShell.reduce((n, c) => n + c * (1 + trailCopies), 0) + rocketTrail * shells;

    const aA = new Float32Array(sparkCount * 4);
    const aB = new Float32Array(sparkCount * 4);
    const aC = new Float32Array(sparkCount * 4);
    const aD = new Float32Array(sparkCount * 4);
    let i = 0;
    const white = linear(ctx, '#FFF4E0');
    plan.forEach((s, k) => {
      const dirs = shapeDirections(s.shape, perShell[k]!, rand);
      for (const [dx, dy] of dirs) {
        const life = SPARK_LIFE[0] + (SPARK_LIFE[1] - SPARK_LIFE[0]) * rand();
        const birth = s.explode;
        const v = s.r * SPARK_DRAG;
        for (let c = 0; c <= trailCopies; c++, i++) {
          aA.set([s.x1, s.y1, birth, Math.max(0.05, Math.min(life, end - birth))], i * 4);
          aB.set([dx * v, dy * v, sparkSize * (0.85 + 0.3 * rand()), c === 0 ? 0 : TRAIL_TAUS[c - 1]!], i * 4);
          aC.set([...s.color, twinkle ? 1 : 0], i * 4);
          aD.set([...fadeColor, fade ? 1 : 0], i * 4);
        }
      }
      // 火箭的尾焰：沿升空的路线每隔一小段留一颗，往下掉、很快熄
      for (let q = 0; q < rocketTrail; q++, i++) {
        const u = (q + rand()) / rocketTrail;
        const x = s.x0 + (s.x1 - s.x0) * u * u;
        const y = s.y0 + (s.y1 - s.y0) * rocketRise(u);
        const birth = s.launch + u * flight;
        aA.set([x, y, birth, Math.max(0.05, Math.min(0.3 + 0.25 * rand(), end - birth))], i * 4);
        aB.set([(rand() - 0.5) * R * 0.3, -R * (0.2 + 0.3 * rand()), sparkSize * 0.7, 0], i * 4);
        aC.set([...white, 0], i * 4);
        aD.set([...white, 0], i * 4);
      }
    });

    const sparkFrames = await spriteFrames(ctx, [7, 6, 5, 4, 3, 2, 1, 0].map((n) => `minecraft:particle/spark_${n}`));
    const sparks = spriteParticles(ctx, {
      count: sparkCount,
      attributes: { aA: { size: 4, data: aA }, aB: { size: 4, data: aB }, aC: { size: 4, data: aC }, aD: { size: 4, data: aD } },
      motion: SPARK_MOTION,
      frames: sparkFrames,
      fallback: FALLBACK_SQUARE,
      uniforms: { uDrag: { value: SPARK_DRAG }, uGravity: { value: gravity }, uEnd: { value: end }, uTrailLife: { value: TRAIL_LIFE } },
      renderOrder: 1,
    });

    // 闪光：每发一个，颜色是这一发的颜色和白色各半
    const fA = new Float32Array(shells * 4);
    const fB = new Float32Array(shells * 4);
    plan.forEach((s, k) => {
      fA.set([s.x1, s.y1, s.explode, Math.min(0.2, Math.max(0.05, end - s.explode))], k * 4);
      fB.set([(s.color[0] + 1) / 2, (s.color[1] + 1) / 2, (s.color[2] + 1) / 2, s.r * 0.9], k * 4);
    });
    const flashes = spriteParticles(ctx, {
      count: shells,
      attributes: { aA: { size: 4, data: fA }, aB: { size: 4, data: fB } },
      motion: FLASH_MOTION,
      frames: await spriteFrames(ctx, ['minecraft:particle/flash']),
      fallback: FALLBACK_DISC,
      renderOrder: 2,
    });

    // 火箭
    let rockets: ReturnType<typeof spriteParticles> | null = null;
    if (showRocket) {
      const rocketTex = await spriteFrames(ctx, ['minecraft:item/firework_rocket']);
      const rA = new Float32Array(shells * 4);
      const rB = new Float32Array(shells * 4);
      plan.forEach((s, k) => {
        rA.set([s.x0, s.y0, s.launch, Math.max(0.05, flight)], k * 4);
        rB.set([s.x1, s.y1, sparkSize * 2.6, 0], k * 4);
      });
      rockets = spriteParticles(ctx, {
        count: shells,
        attributes: { aA: { size: 4, data: rA }, aB: { size: 4, data: rB } },
        motion: ROCKET_MOTION,
        frames: rocketTex,
        // 没有贴图时：火箭贴图的平均色 #9E5352 的细长条
        fallback: /* glsl */ `float fallbackShape(vec2 uv, float frame) { vec2 d = abs(uv - 0.5); return step(d.y, 0.12) * step(d.x, 0.42); }`,
        uniforms: { uTint: { value: rocketTex[0] ? new THREE.Color(1, 1, 1) : new THREE.Color('#9E5352') } },
        renderOrder: 3,
      });
    }

    // 声音：发射、爆炸（大球用大爆炸）、闪烁；每种最多 12 个
    const volume = num(params.volume, 0.8);
    const sound = (v: unknown) => (typeof v === 'string' ? v : null);
    const launchS = sound(params.launchSound);
    const blastS = sound(params.blastSound);
    const largeS = sound(params.largeBlastSound);
    const twinkleS = sound(params.twinkleSound);
    for (const k of sampleIndices(shells)) {
      const s = plan[k]!;
      if (showRocket) ctx.audio.cue(launchS, s.launch, { gain: volume, position: cuePosition(stage, s.x0, s.y0) });
      ctx.audio.cue(s.shape === 'largeBall' ? largeS : blastS, s.explode, { gain: volume, position: cuePosition(stage, s.x1, s.y1) });
      if (twinkle && s.explode + 0.8 < end) ctx.audio.cue(twinkleS, s.explode + 0.8, { gain: volume * 0.8, position: cuePosition(stage, s.x1, s.y1) });
    }

    return {
      duration: win.duration,
      cutTime: null,
      update(t: number) {
        sparks.setTime(t);
        flashes.setTime(t);
        rockets?.setTime(t);
      },
      dispose() {
        sparks.dispose();
        flashes.dispose();
        rockets?.dispose();
      },
    };
  },
};

export default template;
