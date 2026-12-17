// 063 粒子迸发 allay.builtin.particle-burst（docs/templates/particle-burst.md）。叠加层。
// 在一个点上迸出一团原版粒子：暴击、魔法暴击、爱心、村民生气或高兴、音符、伤害爱心、旋风。可以连着迸几次。
// 每个粒子的出生时刻、出生点、初速度在 setup 里用 ctx.random 定好，位置在顶点着色器里按 t 的闭式算（_lib/particle-sprites）。
// 只用公开的模板接口：THREE 从 ctx 拿，只从 template-sdk 做类型导入（docs/04-templates.md 4.9）。
import type { SetupContext, TemplateInstance, TemplateModule } from '@allay/template-sdk';
import { sampleIndices } from '../../_lib/src/cues';
import { num, str } from '../../_lib/src/gui-kit';
import { cuePosition, GLSL_AGE_FRAME, spriteFrames, spriteParticles } from '../../_lib/src/particle-sprites';
import { overlayWindows } from '../../_lib/src/timing';
import { burstTimes, KINDS, noteColor, noteRate, PROFILES, type BurstKind } from './layout';

const MOTION = /* glsl */ `
${GLSL_AGE_FRAME}
attribute vec4 aA;
attribute vec4 aB;
attribute vec4 aC;
uniform float uDrag;
uniform float uGravity;
uniform float uFrames;
uniform float uByAge;
uniform float uShrink;
uniform float uEnd;
bool particle(out Particle p) {
  float s = uTime - aA.z;
  if (s < 0.0 || s > aA.w) return false;
  // 带阻力和重力的闭式位移（layout.ts 的 burstOffset）
  float k = uDrag;
  float e = k > 1e-4 ? (1.0 - exp(-k * s)) / k : s;
  float gy = k > 1e-4 ? -uGravity * (s - e) / k : -0.5 * uGravity * s * s;
  p.pos = aA.xy + vec2(aB.x * e, aB.y * e + gy);
  float age = s / aA.w;
  p.size = aB.z * (1.0 - uShrink * age);
  p.frame = uByAge > 0.5 ? ageFrame(age, uFrames) : 0.0;
  p.tint = aC.rgb;
  // 叠加层的最后一帧之前全部消失：快到 uEnd 时淡掉（寿命本来就在 uEnd 之前结束的不受影响）
  p.alpha = clamp((uEnd - uTime) / 0.12, 0.0, 1.0);
  return true;
}
`;

const FALLBACKS: Record<'diamond' | 'disc' | 'ring', string> = {
  diamond: /* glsl */ `float fallbackShape(vec2 uv, float frame) { vec2 d = abs(uv - 0.5); return step(d.x + d.y, 0.5); }`,
  disc: /* glsl */ `float fallbackShape(vec2 uv, float frame) { return step(length(uv - 0.5), 0.45); }`,
  // 旋风：一圈随帧号变大、变淡的环
  ring: /* glsl */ `float fallbackShape(vec2 uv, float frame) { float r = length(uv - 0.5); float R = 0.18 + frame * 0.025; return step(abs(r - R), 0.05) * (1.0 - frame / 13.0); }`,
};

const hexToLinear = (ctx: SetupContext, hex: string): [number, number, number] => {
  const c = new ctx.THREE.Color(hex);
  return [c.r, c.g, c.b];
};

const template: TemplateModule = {
  async setup(ctx: SetupContext): Promise<TemplateInstance> {
    const { THREE, stage, params } = ctx;
    const kindParam = str(params.kind, 'crit');
    const kind: BurstKind = KINDS.find((v) => v === kindParam) ?? 'crit';
    const prof = PROFILES[kind];
    const win = overlayWindows(stage.fps, num(params.inDuration, 0.1), num(params.hold, 0.9), num(params.outDuration, 0.6));
    const short = Math.min(stage.width, stage.height);
    const R = num(params.spread, 1) * short * 0.18;
    const size = num(params.size, 0.045) * short * prof.size;
    const gravity = num(params.gravity, 1);
    const perBurst = Math.max(1, Math.round(num(params.count, 20)));
    const times = burstTimes(win.in.end, num(params.hold, 0.9), num(params.repeat, 3));
    const ox = (num(params.originX, 0.5) - 0.5) * stage.width;
    const oy = (num(params.originY, 0.5) - 0.5) * stage.height;
    // 最后一帧之前全部死掉：寿命截在 uEnd（退出阶段的终点）
    const end = win.out.end;

    const frames = await spriteFrames(ctx, prof.textures.map((n) => `minecraft:particle/${n}`));
    const textured = frames.some((f) => f !== null);
    const fallbackTint = hexToLinear(ctx, prof.fallbackColor);

    const count = perBurst * times.length;
    const aA = new Float32Array(count * 4);
    const aB = new Float32Array(count * 4);
    const aC = new Float32Array(count * 4);
    const rng = ctx.random('burst');
    const pitches: number[] = [];
    for (let k = 0; k < times.length; k++) {
      for (let j = 0; j < perBurst; j++) {
        const i = k * perBurst + j;
        // 出生点：原点周围的一小团（爱心、音符这类本来就是在生物头顶附近随机冒出来的）
        const ja = rng.next() * Math.PI * 2;
        const jr = Math.sqrt(rng.next()) * prof.jitter * R;
        const x = ox + Math.cos(ja) * jr;
        const y = oy + Math.sin(ja) * jr * 0.6;
        // 初速度：均匀的方向（画面里看到的是球面方向投影到平面上，所以大小也随机），外加一点向上
        const a = rng.next() * Math.PI * 2;
        const v = (prof.speed[0] + (prof.speed[1] - prof.speed[0]) * rng.next()) * R;
        const life = prof.life[0] + (prof.life[1] - prof.life[0]) * rng.next();
        const birth = times[k]! + rng.next() * 0.04;
        aA.set([x, y, birth, Math.max(0.05, Math.min(life, end - birth))], i * 4);
        aB.set([Math.cos(a) * v, Math.sin(a) * v + prof.rise * R * (0.7 + 0.6 * rng.next()), size * (0.8 + 0.4 * rng.next()), rng.next()], i * 4);
        // 颜色：贴图是灰度的乘上游戏里的颜色；没有贴图时用贴图的平均色
        let tint: [number, number, number] = [1, 1, 1];
        const gray = 0.6 + 0.3 * rng.next();
        if (prof.tint === 'gray') tint = [gray, gray, gray];
        else if (prof.tint === 'magic') tint = [gray * 0.3, gray * 0.8, gray];
        else if (prof.tint === 'note') {
          const pitch = Math.floor(rng.next() * 25);
          pitches.push(pitch);
          const [nr, ng, nb] = noteColor(pitch);
          const c = new THREE.Color().setRGB(nr, ng, nb, THREE.SRGBColorSpace);
          tint = [c.r, c.g, c.b];
        }
        if (!textured && prof.tint !== 'note') tint = [tint[0] * fallbackTint[0], tint[1] * fallbackTint[1], tint[2] * fallbackTint[2]];
        aC.set([tint[0], tint[1], tint[2], 0], i * 4);
      }
    }

    const particles = spriteParticles(ctx, {
      count,
      attributes: { aA: { size: 4, data: aA }, aB: { size: 4, data: aB }, aC: { size: 4, data: aC } },
      motion: MOTION,
      frames,
      fallback: FALLBACKS[prof.fallback],
      luminanceAlpha: prof.additive,
      uniforms: {
        uDrag: { value: prof.drag },
        uGravity: { value: prof.gravity * gravity * R },
        uFrames: { value: prof.textures.length },
        uByAge: { value: prof.frames === 'age' ? 1 : 0 },
        uShrink: { value: prof.shrink },
        uEnd: { value: end },
      },
    });

    // 每次迸发一个声音（最多 12 个，多了均匀抽样），带位置；音符盒的声音按那一次第一颗音符的音高变调
    const sound = typeof params.sound === 'string' ? params.sound : null;
    const volume = num(params.volume, 0.8);
    const isNoteBlock = sound !== null && sound.startsWith('minecraft:block.note_block.');
    for (const k of sampleIndices(times.length)) {
      const pitch = pitches[k * perBurst];
      ctx.audio.cue(sound, times[k]!, { gain: volume, position: cuePosition(stage, ox, oy), ...(isNoteBlock && kind === 'note' && pitch !== undefined ? { rate: noteRate(pitch) } : {}) });
    }

    return {
      duration: win.duration,
      cutTime: null,
      update(t: number) {
        particles.setTime(t);
      },
      dispose() {
        particles.dispose();
      },
    };
  },
};

export default template;
