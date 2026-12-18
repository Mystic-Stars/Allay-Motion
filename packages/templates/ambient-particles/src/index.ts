// 062 环境粒子 allay.builtin.ambient-particles（docs/templates/ambient-particles.md）。叠加层。
// 一种生物群系的环境粒子在整个画面里飘：樱花花瓣转着摆着落下，灰烬、白灰、孢子悬浮着游走，萤火虫忽明忽暗，末地烛的星芒缩成点。
// 每个粒子一轮一轮地循环（寿命、相位在 setup 里定好），每轮的出生点按轮号散列重新取；位置在顶点着色器里按 t 的闭式算，
// 飘出画面的从对边绕回来，所以整段时间里画面上的粒子数差不多（_lib/particle-sprites）。远的小、慢、淡（depth）。
// 进入时粒子一个个出现，退出时一个个消失（各自的阈值），首末帧全透明。
// 只用公开的模板接口：THREE 从 ctx 拿，只从 template-sdk 做类型导入（docs/04-templates.md 4.9）。
import type { SetupContext, TemplateInstance, TemplateModule } from '@allay/template-sdk';
import { num, str } from '../../_lib/src/gui-kit';
import { GLSL_AGE_FRAME, spriteFrames, spriteParticles } from '../../_lib/src/particle-sprites';
import { GLSL_NOISE, linearColor, shaderSeed } from '../../_lib/src/shader-kit';
import { overlayWindows, progress } from '../../_lib/src/timing';
import { KINDS, PROFILES, type AmbientKind } from './layout';

const MOTION = /* glsl */ `
${GLSL_NOISE}
${GLSL_AGE_FRAME}
attribute vec4 aA;
attribute vec4 aB;
attribute vec4 aC;
attribute vec4 aD;
attribute vec4 aE;
uniform vec2 uHalf;
uniform float uMargin;
uniform float uSeed;
uniform float uSpeed;
uniform float uWind;
uniform float uSway;
uniform float uJitter;
uniform float uJitterW;
uniform float uDepth;
uniform vec2 uFade;
uniform float uFlicker;
uniform float uFrames;
uniform float uByAge;
uniform vec3 uFadeColor;
uniform float uHasFade;
uniform float uIn;
uniform float uOut;
bool particle(out Particle p) {
  // 第几轮、这一轮的年龄（layout.ts 的 cycleAt）
  float life = aA.x;
  float x = uTime / life + aA.y;
  float cyc = floor(x);
  float age = x - cyc;
  float m = age * life * uSpeed;
  // 这一轮的出生点：按粒子号和轮号散列，铺满画面和四周的余量
  uint sd = uint(aA.z) * 7919u + uint(uSeed);
  int k = int(cyc);
  vec2 box = uHalf + uMargin;
  vec2 start = (vec2(rand1(k, sd), rand1(k, sd + 1u)) - 0.5) * 2.0 * box;
  // 远近（layout.ts 的 depthScale）：远的小、慢、淡
  float dk = aA.w * uDepth;
  float sc = 1.0 - 0.65 * dk;
  vec2 d = vec2(uWind * m, -aB.x * m);
  d.x += uSway * (sin(aB.y * m + aB.z) - sin(aB.z));
  d += uJitter * vec2(sin(uJitterW * aE.x * m + aE.z) + 0.5 * sin(2.3 * uJitterW * m + aE.w), cos(uJitterW * aE.y * m + aE.w) + 0.5 * cos(1.7 * uJitterW * m + aE.z));
  vec2 pos = start + d * sc;
  // 飘出去的从对边绕回来（绕回发生在画面外的余量里）
  pos = mod(pos + box, 2.0 * box) - box;
  p.pos = pos;
  p.size = aD.x * sc;
  p.rot = aB.w * m;
  p.frame = uByAge > 0.5 ? ageFrame(age, uFrames) : aC.w;
  p.tint = uHasFade > 0.5 ? mix(aC.rgb, uFadeColor, smoothstep(0.5, 1.0, age)) : aC.rgb;
  // 寿命内淡入淡出（layout.ts 的 lifeAlpha）、远的淡、萤火虫忽明忽暗、整体一个个出现和消失（layout.ts 的 stagger）
  float a = min(uFade.x > 0.0 ? age / uFade.x : 1.0, uFade.y > 0.0 ? (1.0 - age) / uFade.y : 1.0);
  a = clamp(a, 0.0, 1.0) * (1.0 - 0.55 * dk);
  float fl = 0.5 + 0.5 * cos(aD.w * uTime + aE.z);
  a *= 1.0 - uFlicker * fl * fl;
  a *= clamp((uIn - 0.7 * aD.y) / 0.3, 0.0, 1.0) * clamp((1.0 - uOut - 0.7 * aD.z) / 0.3, 0.0, 1.0);
  p.alpha = a;
  return a > 0.0;
}
`;

// 没有贴图时的形状（纯色）：花瓣是圆片；点是四边形中间八分之一（generic_0 是 8 × 8 里的一个像素）；星芒是随帧号缩小的菱形
const FALLBACKS: Record<'petal' | 'dot' | 'star', string> = {
  petal: /* glsl */ `float fallbackShape(vec2 uv, float frame) { return step(length(uv - 0.5), 0.45); }`,
  dot: /* glsl */ `float fallbackShape(vec2 uv, float frame) { vec2 d = abs(uv - 0.5); return step(max(d.x, d.y), 0.0625); }`,
  star: /* glsl */ `float fallbackShape(vec2 uv, float frame) { vec2 d = abs(uv - 0.5); return step(d.x + d.y, 0.06 + 0.4 * (1.0 - frame / 7.0)); }`,
};
// 樱花贴图的平均色（cherry_0…11 在 #DF74AD 到 #F6B6DA 之间，对照过游戏文件）：没有贴图时花瓣用它
const CHERRY_FALLBACK = '#eb98c4';

const template: TemplateModule = {
  async setup(ctx: SetupContext): Promise<TemplateInstance> {
    const { THREE, stage, params } = ctx;
    const kindParam = str(params.kind, 'cherry');
    const kind: AmbientKind = KINDS.find((v) => v === kindParam) ?? 'cherry';
    const prof = PROFILES[kind];
    const inDuration = num(params.inDuration, 0.8);
    const hold = num(params.hold, 4);
    const outDuration = num(params.outDuration, 0.8);
    const win = overlayWindows(stage.fps, inDuration, hold, outDuration);
    const short = Math.min(stage.width, stage.height);
    const count = Math.max(1, Math.round(num(params.count, prof.count)));
    const sizeMul = num(params.size, 1);
    const depth = num(params.depth, 0.6);
    const tint = linearColor(ctx, params.tint, '#FFFFFF');

    const frames = await spriteFrames(ctx, prof.textures.map((n) => `minecraft:particle/${n}`));
    const textured = frames.some((f) => f !== null);
    const fallbackTint = !textured && kind === 'cherry' ? new THREE.Color(CHERRY_FALLBACK) : new THREE.Color(1, 1, 1);
    const colors = prof.colors.map((hex) => new THREE.Color(hex));

    // 每个粒子的量；按远近排好（远的先画）
    const rng = ctx.random('ambient');
    const items = Array.from({ length: count }, (_, i) => {
      const r = () => rng.next();
      const z = r();
      const c = colors[Math.min(colors.length - 1, Math.floor(r() * colors.length))]!;
      const shade = prof.shadeMin + (1 - prof.shadeMin) * r();
      const spin = (prof.spin[0] + (prof.spin[1] - prof.spin[0]) * r()) * (r() < 0.5 ? -1 : 1);
      return {
        z,
        a: [prof.life[0] + (prof.life[1] - prof.life[0]) * r(), r(), i, z],
        b: [(prof.fall[0] + (prof.fall[1] - prof.fall[0]) * r()) * short, (prof.swayHz[0] + (prof.swayHz[1] - prof.swayHz[0]) * r()) * Math.PI * 2, r() * Math.PI * 2, spin],
        c: [c.r * shade * tint.r * fallbackTint.r, c.g * shade * tint.g * fallbackTint.g, c.b * shade * tint.b * fallbackTint.b, prof.frames === 'random' ? Math.min(prof.textures.length - 1, Math.floor(r() * prof.textures.length)) : 0],
        // 大小、出现和消失的阈值、闪烁的角频率（0.3–0.6 赫兹）
        d: [(prof.size[0] + (prof.size[1] - prof.size[0]) * r()) * short * sizeMul, r(), r(), (0.3 + 0.3 * r()) * Math.PI * 2],
        // 游走的两个频率倍数和两个相位
        e: [0.7 + 0.6 * r(), 0.7 + 0.6 * r(), r() * Math.PI * 2, r() * Math.PI * 2],
      };
    }).sort((p, q) => q.z - p.z);
    const pack = (key: 'a' | 'b' | 'c' | 'd' | 'e') => {
      const out = new Float32Array(count * 4);
      items.forEach((it, i) => out.set(it[key], i * 4));
      return out;
    };

    const maxSize = prof.size[1] * short * sizeMul;
    const uIn = { value: 0 };
    const uOut = { value: 0 };
    const particles = spriteParticles(ctx, {
      count,
      attributes: { aA: { size: 4, data: pack('a') }, aB: { size: 4, data: pack('b') }, aC: { size: 4, data: pack('c') }, aD: { size: 4, data: pack('d') }, aE: { size: 4, data: pack('e') } },
      motion: MOTION,
      frames,
      fallback: FALLBACKS[prof.fallback],
      uniforms: {
        uHalf: { value: new THREE.Vector2(stage.width / 2, stage.height / 2) },
        uMargin: { value: maxSize + (prof.sway + prof.jitter * 1.5) * short },
        uSeed: { value: shaderSeed(params.seed) },
        uSpeed: { value: num(params.speed, 1) },
        uWind: { value: num(params.wind, 0.2) * 0.12 * short },
        uSway: { value: prof.sway * short },
        uJitter: { value: prof.jitter * short },
        uJitterW: { value: prof.jitterHz * Math.PI * 2 },
        uDepth: { value: depth },
        uFade: { value: new THREE.Vector2(prof.fadeIn, prof.fadeOut) },
        uFlicker: { value: prof.flicker },
        uFrames: { value: prof.textures.length },
        uByAge: { value: prof.frames === 'age' ? 1 : 0 },
        uFadeColor: { value: prof.fadeColor ? (() => { const c = new THREE.Color(prof.fadeColor); return new THREE.Color(c.r * tint.r, c.g * tint.g, c.b * tint.b); })() : new THREE.Color(1, 1, 1) },
        uHasFade: { value: prof.fadeColor ? 1 : 0 },
        uIn,
        uOut,
      },
    });

    // 游戏里环境粒子本身没有声音（生物群系的环境音是另外放的、几 MB），默认留空；选了就在开头放一次
    if (typeof params.sound === 'string') ctx.audio.cue(params.sound, win.in.start, { gain: num(params.volume, 0.5) });

    return {
      duration: win.duration,
      cutTime: null,
      update(t: number) {
        uIn.value = progress(t, win.in);
        uOut.value = progress(t, win.out);
        particles.setTime(t);
      },
      dispose() {
        particles.dispose();
      },
    };
  },
};

export default template;
