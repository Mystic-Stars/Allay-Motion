// 067 音波与黑暗 allay.builtin.sonic-darkness（docs/templates/sonic-darkness.md）。转场。
// 进入：监守者的音波环（particle/sonic_boom_0…15，按年龄换帧）从中心一圈圈冲出来；四周的黑暗跟着心跳一拍一拍向中间合拢，
// 剪辑点全黑。退出：黑暗跟着心跳一拍一拍退开。
// 黑暗是一块着色器四边形（边缘按噪声起伏），半径在 update(t) 里按心跳的阶梯算好；音波环是闭式粒子（_lib/particle-sprites）。
// 只用公开的模板接口：THREE 从 ctx 拿，只从 template-sdk 做类型导入（docs/04-templates.md 4.9）。
import type { SetupContext, TemplateInstance, TemplateModule } from '@allay/template-sdk';
import { sampleCues } from '../../_lib/src/cues';
import { num } from '../../_lib/src/gui-kit';
import { cuePosition, GLSL_AGE_FRAME, numberedIds, spriteFrames, spriteParticles } from '../../_lib/src/particle-sprites';
import { fitLife } from '../../_lib/src/shader-particles';
import { GLSL_COMMON, linearColor, shaderQuad, shaderSeed } from '../../_lib/src/shader-kit';
import { eased, transitionWindows } from '../../_lib/src/timing';
import { beatCount, beatSteps, beatThrob, darknessRadius, ringTimes } from './layout';

const DARK = /* glsl */ `
${GLSL_COMMON}
uniform float uR;
uniform float uSoft;
uniform float uThrob;
uniform vec3 uColor;
uniform float uSeed;
uniform float uTime;
varying vec2 vPos;
void main() {
  float d = length(vPos);
  // 边缘按角度和时间起伏（不超过边缘宽度的四分之一，剪辑点仍然全黑、首帧仍然全空）
  vec2 dir = d > 1e-3 ? vPos / d : vec2(1.0, 0.0);
  float w = (fbm(dir * 2.5 + vec2(uTime * 0.3, 0.0), uint(uSeed)) - 0.5) * 0.5 * uSoft;
  float x = clamp((d + w - (uR - uSoft)) / uSoft, 0.0, 1.0);
  float a = x * x * (3.0 - 2.0 * x) * (1.0 - 0.3 * uThrob);
  if (a <= 0.0) discard;
  gl_FragColor = vec4(uColor, a);
}
`;

const MOTION = /* glsl */ `
${GLSL_AGE_FRAME}
attribute vec4 aA;
attribute vec4 aB;
uniform vec3 uTint;
bool particle(out Particle p) {
  float s = uTime - aA.z;
  if (s < 0.0 || s > aA.w) return false;
  float f = s / aA.w;
  // 环从小冲到大，越到后面越慢；帧号按年龄走完 16 帧（游戏的音波粒子）
  p.pos = aA.xy;
  p.size = mix(aB.x, aB.y, 1.0 - (1.0 - f) * (1.0 - f));
  p.frame = ageFrame(f, 16.0);
  p.rot = aB.z;
  p.tint = uTint;
  return true;
}
`;

const RING_FALLBACK = /* glsl */ `float fallbackShape(vec2 uv, float frame) { float r = length(uv - 0.5); return step(abs(r - 0.38), 0.035 + 0.01 * (15.0 - frame) / 15.0); }`;

const template: TemplateModule = {
  async setup(ctx: SetupContext): Promise<TemplateInstance> {
    const { THREE, stage, params } = ctx;
    const W = stage.width;
    const H = stage.height;
    const short = Math.min(W, H);
    const inDuration = num(params.inDuration, 1.6);
    const outDuration = num(params.outDuration, 1.2);
    const win = transitionWindows(stage.fps, inDuration, num(params.hold, 0.3), outDuration);
    const ease = ctx.ease.from(params.easing);
    const pulse = num(params.pulse, 2);
    const inLen = win.in.end - win.in.start;
    const outLen = win.out.end - win.out.start;
    const beatsIn = beatCount(inLen, pulse);
    const beatsOut = beatCount(outLen, pulse);
    const soft = num(params.softness, 0.25) * short;
    // 起点：整条渐变边（宽 soft，含往里四分之一 soft 的起伏）都在画面最远的角之外
    const r0 = Math.hypot(W / 2, H / 2) + soft * 1.3;

    const du = {
      uR: { value: r0 },
      uSoft: { value: soft },
      uThrob: { value: 0 },
      uColor: { value: linearColor(ctx, params.tint, '#000000') },
      uSeed: { value: shaderSeed(params.seed) },
      uTime: { value: 0 },
    };
    const dark = shaderQuad(ctx, { fragment: DARK, uniforms: du, renderOrder: 0 });

    // 音波环
    const times = ringTimes(win.in.start, inLen, beatsIn, num(params.rings, 3));
    const frames = await spriteFrames(ctx, numberedIds('sonic_boom_', 16));
    const ringSize = num(params.ringSize, 1.1) * short;
    const rng = ctx.random('rings');
    const n = times.length;
    const aA = new Float32Array(Math.max(1, n) * 4);
    const aB = new Float32Array(Math.max(1, n) * 4);
    for (let k = 0; k < n; k++) {
      const f = fitLife(times[k]!, 0.8, win.in.start, win.out.end);
      aA.set([0, 0, f.birth, f.life], k * 4);
      aB.set([ringSize * 0.12, ringSize * (0.9 + 0.2 * rng.next()), rng.next() * Math.PI * 2, 0], k * 4);
    }
    const rings =
      n > 0
        ? spriteParticles(ctx, {
            count: n,
            attributes: { aA: { size: 4, data: aA }, aB: { size: 4, data: aB } },
            motion: MOTION,
            frames,
            fallback: RING_FALLBACK,
            // 没有贴图时环是纯色的：音波贴图的平均色（#1CCDCC 一带，对照过游戏文件）；有贴图时不染色
            uniforms: { uTint: { value: frames.some((f) => f !== null) ? new THREE.Color(1, 1, 1) : new THREE.Color('#1CCDCC') } },
            renderOrder: 1,
          })
        : null;
    // 声音：每个环一声音波（最多 12 个），每一拍一声心跳（进入、退出合起来最多 12 个）
    const volume = num(params.volume, 0.8);
    const center = cuePosition(stage, 0, 0);
    const boom = typeof params.boomSound === 'string' ? params.boomSound : null;
    for (const t of sampleCues(times)) ctx.audio.cue(boom, t, { gain: volume, position: center });
    const heart = typeof params.heartbeatSound === 'string' ? params.heartbeatSound : null;
    const beatTimes = [
      ...Array.from({ length: beatsIn }, (_, k) => win.in.start + (k * inLen) / beatsIn),
      ...Array.from({ length: beatsOut }, (_, k) => win.out.start + (k * outLen) / beatsOut),
    ];
    for (const t of sampleCues(beatTimes)) ctx.audio.cue(heart, t, { gain: volume });

    return {
      duration: win.duration,
      cutTime: win.cutTime,
      update(t: number) {
        // 进入：拍子按缓动后的进度排；退出：倒过来
        const pin = eased(t, win.in, ease);
        const pout = eased(t, win.out, ease);
        const s = beatSteps(pin, beatsIn) * (1 - beatSteps(pout, beatsOut));
        du.uR.value = darknessRadius(s, r0, soft);
        du.uThrob.value = Math.max(beatThrob(pin, beatsIn), beatThrob(pout, beatsOut));
        du.uTime.value = t;
        dark.mesh.visible = s > 0;
        rings?.setTime(t);
      },
      dispose() {
        dark.dispose();
        rings?.dispose();
      },
    };
  },
};

export default template;
