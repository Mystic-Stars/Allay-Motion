// 065 浓烟 allay.builtin.smoke-rise（docs/templates/smoke-rise.md）。转场。
// 进入：营火的烟团（particle/big_smoke_0…11，每团出生时随机挑一张，同游戏）从画面下面一团团往上飘，越往后冒得越密；
//   烟团后面垫着一层不透明的“浓烟”（backing），上边按烟团的像素格起伏着往上升，进入阶段结束时盖满整个画面。
//   游戏里的烟是半透明的，剪辑点的完全不透明靠这层垫底保证（docs/template-catalog.md 第 2 节）。
// 退出：起风（wind），烟团被吹向一边、越吹越快并淡掉，垫底按噪声一块块被吹散（噪声跟着风走）；没有风时烟往上散开。
// 烟团的出生时刻、位置、贴图在 setup 里用 ctx.random 定好，位置在顶点着色器里按 t 的闭式算（_lib/particle-sprites）。
// 只用公开的模板接口：THREE 从 ctx 拿，只从 template-sdk 做类型导入（docs/04-templates.md 4.9）。
import type { SetupContext, TemplateInstance, TemplateModule } from '@allay/template-sdk';
import { bool, num } from '../../_lib/src/gui-kit';
import { FALLBACK_DISC, numberedIds, spriteFrames, spriteParticles } from '../../_lib/src/particle-sprites';
import { GLSL_COMMON, linearColor, outputPixel, shaderQuad, shaderSeed } from '../../_lib/src/shader-kit';
import { eased, progress, transitionWindows } from '../../_lib/src/timing';
import { backingEdge, dissolveThreshold, edgeAt, puffBirth, riseSpeed, windShift } from './layout';

/** 烟团贴图的平均色（对照过游戏文件，12 张的大致平均）：“烟色”参数是乘在它上面的目标色 */
const SMOKE_MEAN = '#7A756F';
/** 吹散的软边（噪声值） */
const SOFT = 0.08;

const MOTION = /* glsl */ `
attribute vec4 aA;
attribute vec4 aB;
uniform float uTravel;
uniform float uTop;
uniform float uShift;
uniform float uLift;
uniform float uFade;
uniform float uSignal;
uniform vec3 uTint;
bool particle(out Particle p) {
  float s = uTime - aA.z;
  if (s < 0.0) return false;
  float y = aA.y + aB.x * s + uLift;
  // 飘出画面上边的不画
  if (y - aB.y > uTop) return false;
  // 左右漂；起风后按各自的比例被吹走（离得近的、远的吹得不一样快）
  float x = aA.x + sin(s * 1.3 + aB.z) * aB.w + uShift * (0.7 + 0.6 * fract(aB.z * 7.13));
  p.pos = vec2(x, y);
  p.size = aB.y;
  p.frame = aA.w;
  p.tint = uTint;
  // layout.ts 的 puffAlpha：普通营火的烟后半程淡下去，信号烟不淡
  float a = s / uTravel;
  float base = uSignal > 0.5 ? 0.95 : 0.9 - 0.55 * clamp((a - 0.45) / 0.55, 0.0, 1.0);
  p.alpha = base * uFade;
  return true;
}
`;

const BACKING_FRAGMENT = /* glsl */ `
${GLSL_COMMON}
uniform float uLeaving;
uniform float uEdge;
uniform float uAmp;
uniform float uTexel;
uniform float uThreshold;
uniform float uSoft;
uniform vec2 uDrift;
uniform vec3 uColor;
uniform float uSeed;
varying vec2 vPos;
void main() {
  uint seed = uint(uSeed);
  // 按烟团贴图的像素分格，边是方的
  vec2 cell = floor(vPos / uTexel);
  vec2 cc = (cell + 0.5) * uTexel;
  float a = 1.0;
  if (uLeaving < 0.5) {
    // 上边：两层值噪声的起伏，按格取高度
    float w = vnoise(vec2(cell.x * 0.09, 0.5), seed) * 0.7 + vnoise(vec2(cell.x * 0.31, 3.5), seed ^ 0x2bu) * 0.3;
    float top = floor((uEdge + uAmp * (w * 2.0 - 1.0)) / uTexel) * uTexel;
    if (cc.y > top) discard;
  } else {
    // 吹散：噪声跟着风走，低于阈值的格子散了，阈值附近是软边
    float n = fbm((cc - uDrift) / (uTexel * 22.0), seed ^ 0x9du);
    a = smoothstep(uThreshold - uSoft, uThreshold + uSoft, n);
    if (a <= 0.0) discard;
  }
  // 浓烟的深浅：一层静止的噪声
  float shade = 0.86 + 0.28 * vnoise(cell * 0.12, seed ^ 0x51u);
  gl_FragColor = vec4(uColor * shade, a);
}
`;

const template: TemplateModule = {
  async setup(ctx: SetupContext): Promise<TemplateInstance> {
    const { THREE, stage, params } = ctx;
    const W = stage.width;
    const H = stage.height;
    const short = Math.min(W, H);
    const inDuration = num(params.inDuration, 1.2);
    const win = transitionWindows(stage.fps, inDuration, num(params.hold, 0.3), num(params.outDuration, 1.2));
    const ease = ctx.ease.from(params.easing);
    const signal = bool(params.signal, false);
    const wind = num(params.wind, 0.6);
    const volume = num(params.volume, 0.8);
    const px = outputPixel(stage);

    // 烟团：16 × 16 的贴图，边长 size；位置吸附到贴图的像素格上
    const size = num(params.puffSize, 0.22) * short;
    const texel = size / 16;
    const frames = await spriteFrames(ctx, numberedIds('big_smoke_', 12));
    const textured = frames.some((f) => f !== null);
    // 烟色：有贴图时乘在贴图上（贴图本身是灰的，除以它的平均色，默认值就是原样）；没有贴图时直接是这个颜色
    const target = linearColor(ctx, params.color, SMOKE_MEAN);
    const mean = linearColor(ctx, SMOKE_MEAN, SMOKE_MEAN);
    const tint = textured ? new THREE.Color(target.r / mean.r, target.g / mean.g, target.b / mean.b) : target;

    const count = Math.max(1, Math.round(num(params.density, 260)));
    const speed = riseSpeed(H, win.in.end - win.in.start, signal);
    const travel = (H + size) / speed;
    const rng = ctx.random('puffs');
    const aA = new Float32Array(count * 4);
    const aB = new Float32Array(count * 4);
    // 出生时刻排在进入开始到退出开始之间：剪辑点前后还在冒
    const span = win.out.start - win.in.start;
    // 信号烟：几根直直往上的烟柱（一排营火）；普通的：满宽随机
    const columns = Math.max(3, Math.round(W / (size * 2.2)));
    for (let i = 0; i < count; i++) {
      const birth = puffBirth(rng.next(), win.in.start, span);
      const s = size * (0.8 + 0.5 * rng.next());
      let x: number;
      if (signal) {
        const c = Math.floor(rng.next() * columns);
        x = -W / 2 + ((c + 0.5) * W) / columns + (rng.next() - 0.5) * size * 0.6;
      } else {
        x = (rng.next() - 0.5) * (W + s);
      }
      const frame = Math.min(11, Math.floor(rng.next() * 12));
      aA.set([x, -H / 2 - s * 0.6, birth, frame], i * 4);
      aB.set([speed * (0.85 + 0.3 * rng.next()), s, rng.next() * Math.PI * 2, (signal ? 0.08 : 0.35) * size * rng.next()], i * 4);
    }
    const pu = {
      uTravel: { value: travel },
      uTop: { value: H / 2 },
      uShift: { value: 0 },
      uLift: { value: 0 },
      uFade: { value: 1 },
      uSignal: { value: signal ? 1 : 0 },
      uTint: { value: tint },
    };
    const puffs = spriteParticles(ctx, {
      count,
      attributes: { aA: { size: 4, data: aA }, aB: { size: 4, data: aB } },
      motion: MOTION,
      frames,
      fallback: FALLBACK_DISC,
      uniforms: pu,
      snap: texel,
      renderOrder: 1,
    });

    // 垫底：上边起伏的幅度约一团烟高，再留几个输出像素，首末帧和剪辑点不靠浮点凑巧
    const amp = size * 0.8;
    const edge = backingEdge(H, amp, 4 * px + texel);
    const bu = {
      uLeaving: { value: 0 },
      uEdge: { value: edge.from },
      uAmp: { value: amp },
      uTexel: { value: texel },
      uThreshold: { value: -SOFT },
      uSoft: { value: SOFT },
      uDrift: { value: new THREE.Vector2(0, 0) },
      uColor: { value: linearColor(ctx, params.backing, '#5E5A56') },
      uSeed: { value: shaderSeed(params.seed) },
    };
    const backing = shaderQuad(ctx, { fragment: BACKING_FRAGMENT, uniforms: bu, renderOrder: 0 });

    if (typeof params.riseSound === 'string') ctx.audio.cue(params.riseSound, win.in.start, { gain: volume });
    if (typeof params.sound === 'string') ctx.audio.cue(params.sound, win.out.start, { gain: volume });

    return {
      duration: win.duration,
      cutTime: win.cutTime,
      update(t: number) {
        puffs.setTime(t);
        if (t <= win.cutTime) {
          const p = eased(t, win.in, ease);
          bu.uLeaving.value = 0;
          bu.uEdge.value = edgeAt(p, edge);
          backing.mesh.visible = p > 0;
          pu.uShift.value = 0;
          pu.uLift.value = 0;
          pu.uFade.value = 1;
        } else {
          const q = progress(t, win.out);
          const shift = windShift(q, wind, W);
          // 没有风时往上散；有风时也带一点上升
          const lift = H * (0.25 + 0.5 * (1 - Math.min(1, Math.abs(wind)))) * q * q;
          bu.uLeaving.value = 1;
          bu.uThreshold.value = dissolveThreshold(q, SOFT);
          bu.uDrift.value.set(shift, lift);
          backing.mesh.visible = q < 1;
          pu.uShift.value = shift;
          pu.uLift.value = lift;
          pu.uFade.value = 1 - q;
        }
      },
      dispose() {
        puffs.dispose();
        backing.dispose();
      },
    };
  },
};

export default template;
