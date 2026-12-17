// 058 雨雪 allay.builtin.precipitation（docs/templates/precipitation.md）。叠加层。
// 雨或雪按列滚动落下：游戏里 renderSnowAndRain 在玩家周围每一格立一块面向镜头的竖条，贴 environment/rain（或 snow），
// 每列按自己的速度滚动贴图。这里把画面切成一列列的竖条（远近几层，远的窄、淡），在一个全屏着色器里按 t 算每列的滚动；
// 雨落到底部的地面上溅起水花（游戏里的 rain 粒子，particle/splash_0…3），用 _lib/particle-sprites 的闭式粒子画。
// 进入时雨的前沿一列列从顶上落下来，退出时雨停、最后一截雨丝落出画面；雪是一列列淡入淡出。
// 只用公开的模板接口：THREE 从 ctx 拿，只从 template-sdk 做类型导入（docs/04-templates.md 4.9）。
import type { SetupContext, TemplateInstance, TemplateModule } from '@allay/template-sdk';
import { sampleCues } from '../../_lib/src/cues';
import { num, str } from '../../_lib/src/gui-kit';
import { cuePosition, spriteFrames, spriteParticles, type SpriteParticles } from '../../_lib/src/particle-sprites';
import { GLSL_COMMON, linearColor, optionalTexture, shaderQuad, shaderSeed } from '../../_lib/src/shader-kit';
import { fitLife } from '../../_lib/src/shader-particles';
import { overlayWindows, progress } from '../../_lib/src/timing';
import { intensityMix, KINDS, PROFILES, rainCueTimes, SPLASH_GRAVITY, SPLASH_SIZE, SPLASH_VY, splashCount, splashHop, windTilt, type PrecipKind } from './layout';

const FRAGMENT = /* glsl */ `
${GLSL_COMMON}
uniform sampler2D uTex;
uniform float uHasTex;
uniform float uSnow;
uniform float uTime;
uniform float uLayers;
uniform float uWidth;
uniform float uTilt;
uniform float uRepeats;
uniform vec2 uJitter;
uniform float uDrift;
uniform float uDensity;
uniform float uAlpha;
uniform vec3 uTint;
uniform vec3 uFallback;
uniform float uSeed;
uniform float uIn;
uniform float uOut;
varying vec2 vPos;

/** 没有贴图时：每格（一个列宽、四个列宽高）里几道雨丝或几片雪花，纯色 */
vec4 fallbackAt(vec2 q, uint seed) {
  ivec2 cell = ivec2(floor(q));
  vec2 f = fract(q);
  float a = 0.0;
  for (int k = 0; k < 4; k++) {
    uint s = seed + uint(k) * 31u;
    float cx = rand2(cell, s);
    float cy = rand2(cell, s + 7u);
    if (uSnow > 0.5) {
      // 雪花：3 × 3 纹素的小方块（一格 64 纹素宽、256 纹素高）
      vec2 d = abs(f - vec2(cx, cy)) * vec2(64.0, 256.0);
      a = max(a, step(max(d.x, d.y), 1.5));
    } else {
      // 雨丝：1 纹素宽、20 纹素长
      float dx = abs(f.x - cx) * 64.0;
      float dy = abs(fract(f.y - cy + 0.5) - 0.5) * 256.0;
      a = max(a, step(dx, 0.5) * step(dy, 10.0) * 0.8);
    }
  }
  return vec4(uFallback, a);
}

/** 第 l 层（0 最近）在 p 处的颜色（预乘） */
vec4 layerAt(int l, vec2 p) {
  float depth = uLayers > 1.0 ? float(l) / (uLayers - 1.0) : 0.0;
  float w = uWidth * pow(0.55, float(l));
  uint seed = uint(uSeed) + uint(l) * 101u;
  // 斜着落：沿雨丝的方向错切；各层错开一点，列的边不对齐
  float x = (p.x - p.y * uTilt) / w + float(l) * 0.37;
  int c = int(floor(x));
  if (rand1(c, seed + 2u) > uDensity) return vec4(0.0);
  float h1 = rand1(c, seed);
  float h2 = rand1(c, seed + 1u);
  float h4 = rand1(c, seed + 3u);
  float h5 = rand1(c, seed + 4u);
  // 这一列的前沿、尾巴走了多少（layout.ts 的 columnFront）
  float fin = clamp((uIn - h4 * 0.5) / 0.5, 0.0, 1.0);
  float fout = clamp((uOut - h5 * 0.5) / 0.5, 0.0, 1.0);
  float vis = 1.0;
  float top = uStage.y * 0.5;
  if (uSnow > 0.5) {
    vis = fin * (1.0 - fout);
  } else {
    // 雨：前沿从顶上落下来，看得见的是前沿以上；雨停时尾巴从顶上落下去，看得见的是尾巴以下（layout.ts 的 frontY）
    if (p.y <= top - fin * (uStage.y + 2.0)) return vec4(0.0);
    if (p.y >= top - fout * (uStage.y + 2.0)) return vec4(0.0);
  }
  if (vis <= 0.0) return vec4(0.0);
  float speed = uRepeats * mix(uJitter.x, uJitter.y, h1);
  // 贴图一格宽、四格高；t 增大时取样往上走，画面里的雨往下落
  vec2 q = vec2(x + uTime * uDrift * (h5 * 2.0 - 1.0), p.y / (4.0 * w) + uTime * speed + h2);
  vec4 tex = uHasTex > 0.5 ? tileFrame(uTex, vec2(0.0), vec2(1.0), q) : fallbackAt(q, seed + 9u);
  float a = tex.a * (1.0 - 0.6 * depth) * uAlpha * vis;
  return pm(tex.rgb * uTint, a);
}

void main() {
  vec4 col = vec4(0.0);
  // 远的先画，近的盖在上面
  for (int l = 3; l >= 0; l--) {
    if (float(l) >= uLayers) continue;
    col = over(layerAt(l, vPos), col);
  }
  if (col.a <= 0.0) discard;
  gl_FragColor = straight(col);
}
`;

// 水花：从地面上的一点往上蹦、落回地面就消失（layout.ts 的 splashHop）
const SPLASH_MOTION = /* glsl */ `
attribute vec4 aA;
attribute vec4 aB;
attribute vec4 aC;
bool particle(out Particle p) {
  float s = uTime - aA.z;
  if (s < 0.0 || s > aA.w) return false;
  // 贴图里的水滴在最下面两行：四边形的中心比落点高 0.35 个边长，水滴才在地面上
  p.pos = vec2(aA.x + aB.x * s, aA.y + aB.y * s - 0.5 * aB.w * s * s + aB.z * 0.35);
  p.size = aB.z;
  p.tint = aC.rgb;
  p.alpha = aC.w;
  return true;
}
`;
// 没有贴图时：落点附近一小滴
const SPLASH_FALLBACK = /* glsl */ `float fallbackShape(vec2 uv, float frame) { return step(length(uv - vec2(0.45, 0.15)), 0.1); }`;

const template: TemplateModule = {
  async setup(ctx: SetupContext): Promise<TemplateInstance> {
    const { THREE, stage, params } = ctx;
    const kindParam = str(params.kind, 'rain');
    const kind: PrecipKind = KINDS.find((v) => v === kindParam) ?? 'rain';
    const prof = PROFILES[kind];
    const inDuration = num(params.inDuration, 0.6);
    const hold = num(params.hold, 3);
    const outDuration = num(params.outDuration, 0.8);
    const win = overlayWindows(stage.fps, inDuration, hold, outDuration);
    const ease = ctx.ease.from(params.easing);
    const short = Math.min(stage.width, stage.height);
    const intensity = num(params.intensity, 0.8);
    const mix = intensityMix(intensity);
    const layers = Math.max(1, Math.min(4, Math.round(num(params.layers, 3))));
    const width = Math.max(4, num(params.scale, 0.45) * short);
    const tint = linearColor(ctx, params.tint, '#FFFFFF');

    const tex = await optionalTexture(ctx, [`minecraft:environment/${prof.texture}`]);
    const fallback = new THREE.Color(prof.fallbackColor);
    const u = {
      uTex: { value: tex },
      uHasTex: { value: tex ? 1 : 0 },
      uSnow: { value: kind === 'snow' ? 1 : 0 },
      uTime: { value: 0 },
      uLayers: { value: layers },
      uWidth: { value: width },
      uTilt: { value: windTilt(num(params.wind, 0.15)) },
      uRepeats: { value: prof.repeatsPerSecond * num(params.speed, 1) },
      uJitter: { value: new THREE.Vector2(prof.speedJitter[0], prof.speedJitter[1]) },
      uDrift: { value: prof.drift * num(params.speed, 1) },
      uDensity: { value: mix.density },
      uAlpha: { value: mix.alpha },
      uTint: { value: tint },
      uFallback: { value: fallback },
      uSeed: { value: shaderSeed(params.seed) },
      uIn: { value: 0 },
      uOut: { value: 0 },
    };
    const quad = shaderQuad(ctx, { fragment: FRAGMENT, uniforms: u });

    // 水花：只有雨有。每个水花出生时挑定一张图（游戏里 rain 粒子是 pickSprite），按图分成四组，每组一次绘制
    const splashes: SpriteParticles[] = [];
    const splashAmount = num(params.splashes, 1);
    const span = { from: win.in.start + inDuration * 0.5, to: win.out.start + outDuration * 0.5 };
    const n = kind === 'rain' ? splashCount(splashAmount, intensity, span.to - span.from) : 0;
    if (n > 0) {
      const frames = await spriteFrames(ctx, [0, 1, 2, 3].map((i) => `minecraft:particle/splash_${i}`));
      const groundH = num(params.ground, 0.22) * stage.height;
      const rng = ctx.random('splash');
      const groups: number[][][] = [[], [], [], []];
      for (let i = 0; i < n; i++) {
        const frame = Math.min(3, Math.floor(rng.next() * 4));
        // 落点：地面那一条里，越靠下越近（越大、越不透明）
        const r = rng.next();
        const near = 1 - r;
        const block = width * (0.45 + 0.55 * near);
        const x = (rng.next() - 0.5) * (stage.width + block);
        const y = -stage.height / 2 + r * groundH;
        const vy = SPLASH_VY[0] + (SPLASH_VY[1] - SPLASH_VY[0]) * rng.next();
        const vx = (rng.next() - 0.5) * 0.6;
        const size = (SPLASH_SIZE[0] + (SPLASH_SIZE[1] - SPLASH_SIZE[0]) * rng.next()) * block;
        const birth0 = span.from + (span.to - span.from) * rng.next();
        const { birth, life } = fitLife(birth0, splashHop(vy).airtime, win.in.start, win.out.end - 1 / stage.fps);
        groups[frame]!.push([x, y, birth, life, vx * block, vy * block, size, SPLASH_GRAVITY * block, 0.55 + 0.45 * near]);
      }
      const splashFallback = new THREE.Color('#204dcc');
      for (let f = 0; f < 4; f++) {
        const g = groups[f]!;
        if (g.length === 0) continue;
        const aA = new Float32Array(g.length * 4);
        const aB = new Float32Array(g.length * 4);
        const aC = new Float32Array(g.length * 4);
        const base = frames[f] ? new THREE.Color(1, 1, 1) : splashFallback;
        g.forEach((v, i) => {
          aA.set([v[0]!, v[1]!, v[2]!, v[3]!], i * 4);
          aB.set([v[4]!, v[5]!, v[6]!, v[7]!], i * 4);
          aC.set([base.r * tint.r, base.g * tint.g, base.b * tint.b, v[8]! * mix.alpha], i * 4);
        });
        splashes.push(
          spriteParticles(ctx, {
            count: g.length,
            attributes: { aA: { size: 4, data: aA }, aB: { size: 4, data: aB }, aC: { size: 4, data: aC } },
            motion: SPLASH_MOTION,
            frames: [frames[f] ?? null],
            fallback: SPLASH_FALLBACK,
            renderOrder: 1,
          }),
        );
      }
    }

    // 雨声：游戏里下雨时每隔几刻在附近一个落点放一次 weather.rain。这里在雨下着的时候每 0.9 秒一个，
    // 最多 12 个（多了均匀抽样），位置在画面底部随机的一点
    const sound = typeof params.sound === 'string' ? params.sound : null;
    const volume = num(params.volume, 0.5);
    if (sound) {
      const crng = ctx.random('cues');
      for (const at of sampleCues(rainCueTimes(win.in.start, win.out.start, 0.9))) {
        ctx.audio.cue(sound, at, { gain: volume, position: cuePosition(stage, (crng.next() - 0.5) * stage.width, -stage.height / 2) });
      }
    }

    return {
      duration: win.duration,
      cutTime: null,
      update(t: number) {
        const pIn = progress(t, win.in);
        const pOut = progress(t, win.out);
        u.uIn.value = pIn <= 0 ? 0 : pIn >= 1 ? 1 : ease(pIn);
        u.uOut.value = pOut <= 0 ? 0 : pOut >= 1 ? 1 : ease(pOut);
        u.uTime.value = t;
        for (const s of splashes) s.setTime(t);
      },
      dispose() {
        quad.dispose();
        for (const s of splashes) s.dispose();
      },
    };
  },
};

export default template;
