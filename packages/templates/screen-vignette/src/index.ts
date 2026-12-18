// 068 视野叠层 allay.builtin.screen-vignette（docs/templates/screen-vignette.md）。叠加层。
// 一张铺满画面的原版视野贴图出现、停留、退出：南瓜头（misc/pumpkinblur，拉伸到全屏）、细雪结霜（misc/powder_snow_outline，
// 拉伸到全屏）、暗角（misc/vignette，按贴图亮度压暗）、望远镜（misc/spyglass_scope，按短边放在中间的正方形、外面补黑）、
// 水下（misc/underwater，平铺、慢慢滚动）。各自的进入、退出照游戏里那件事的样子：南瓜从上面套下来、霜从四边往里结、
// 望远镜的视野框从 0.5 倍弹到 1.125 倍、水面从底下升上来。一个全屏着色器（_lib/shader-kit 的 shaderQuad）。
// 贴图缺失时画纯色的替代（暗角是径向渐变，别的是软边的框或纯色），不画像素图案。
// 只用公开的模板接口：THREE 从 ctx 拿，只从 template-sdk 做类型导入（docs/04-templates.md 4.9）。
import type { SetupContext, TemplateInstance, TemplateModule } from '@allay/template-sdk';
import { num, str } from '../../_lib/src/gui-kit';
import { fadeInOut } from '../../_lib/src/fade';
import { GLSL_COMMON, linearColor, optionalTexture, shaderQuad } from '../../_lib/src/shader-kit';
import { overlayWindows, progress } from '../../_lib/src/timing';
import { frostScale, KIND_INDEX, KINDS, pulseFactor, pumpkinOffset, SCOPE_START, scopeScale, scopeSide, TEXTURES, UNDERWATER_TILES, waterline, type VisionKind } from './layout';

const FRAGMENT = /* glsl */ `
${GLSL_COMMON}
uniform sampler2D uTex;
uniform float uHasTex;
uniform int uKind;
uniform float uAlpha;
uniform vec3 uTint;
uniform vec3 uShade;
uniform float uOffsetY;
uniform float uScale;
uniform float uSide;
uniform float uWater;
uniform float uWave;
uniform float uTime;
varying vec2 vPos;

/** 不平铺的双线性采样（边上夹住）：pumpkinblur、vignette 的 .mcmeta 写了 blur，游戏里是线性过滤；引擎缓存的贴图是最近邻、不能改 */
vec4 bilerpClamp(sampler2D tex, vec2 uv) {
  vec2 size = vec2(textureSize(tex, 0));
  vec2 q = uv * size - 0.5;
  vec2 i = floor(q);
  vec2 f = q - i;
  ivec2 a = ivec2(clamp(i, vec2(0.0), size - 1.0));
  ivec2 b = ivec2(clamp(i + 1.0, vec2(0.0), size - 1.0));
  vec4 c00 = texelFetch(tex, a, 0);
  vec4 c10 = texelFetch(tex, ivec2(b.x, a.y), 0);
  vec4 c01 = texelFetch(tex, ivec2(a.x, b.y), 0);
  vec4 c11 = texelFetch(tex, b, 0);
  return mix(mix(c00, c10, f.x), mix(c01, c11, f.x), f.y);
}
bool inside01(vec2 uv) { return uv.x >= 0.0 && uv.y >= 0.0 && uv.x <= 1.0 && uv.y <= 1.0; }
/** 到 0–1 方框边的最近距离（框外为 0） */
float edgeDist(vec2 uv) { return max(0.0, min(min(uv.x, 1.0 - uv.x), min(uv.y, 1.0 - uv.y))); }

vec4 pumpkin() {
  // 拉伸到全屏，戴上、摘下时整张图上下滑
  vec2 uv = (vPos - vec2(0.0, uOffsetY)) / uStage + 0.5;
  if (!inside01(uv)) return vec4(0.0);
  float a;
  if (uHasTex > 0.5) a = bilerpClamp(uTex, uv).a;
  else a = 1.0 - smoothstep(0.08, 0.2, edgeDist(uv)) * 0.97;
  return vec4(uShade, a * uAlpha);
}

vec4 powderSnow() {
  // 拉伸到全屏；uScale > 1 时图放大，霜还在画面外
  vec2 uv = (vPos / uStage) / uScale + 0.5;
  if (!inside01(uv)) return vec4(0.0);
  vec4 c;
  if (uHasTex > 0.5) c = texture2D(uTex, uv);
  else {
    // 没有贴图：四边一圈按噪声起伏的霜，颜色是贴图的平均色
    float d = edgeDist(uv) - 0.07 * fbm(uv * 9.0, 5u);
    c = vec4(vec3(0.216, 0.716, 0.855), step(d, 0.06));
  }
  return vec4(c.rgb * uTint, c.a * uAlpha);
}

vec4 vignette() {
  // 游戏：目标 × (1 − 贴图颜色)。这里画成 uShade 色、不透明度 = 贴图的亮度（sRGB 值）× 强度，压暗的效果相同
  vec2 uv = vPos / uStage + 0.5;
  float k;
  if (uHasTex > 0.5) k = pow(max(bilerpClamp(uTex, uv).r, 0.0), 1.0 / 2.2);
  else {
    // 没有贴图：径向渐变，中心 0、角上约 0.82（贴图读出来中心 0、角上 210）
    float r = length((uv - 0.5) * 2.0) / 1.41421;
    k = 0.82 * smoothstep(0.2, 1.0, r);
  }
  return vec4(uShade, clamp(k * uAlpha, 0.0, 1.0));
}

vec4 spyglass() {
  // 正方形视野框放在中间，边长 uSide；框外补黑
  vec2 uv = vPos / uSide + 0.5;
  if (!inside01(uv)) return vec4(0.0, 0.0, 0.0, uAlpha);
  vec4 c;
  if (uHasTex > 0.5) c = texture2D(uTex, uv);
  else {
    // 没有贴图：十六分之一宽的深色边框，里面透明
    c = vec4(vec3(0.05), step(edgeDist(uv), 1.0 / 16.0));
  }
  return vec4(c.rgb * uTint, c.a * uAlpha);
}

vec4 underwater() {
  // 水面以下：横竖各铺 4 遍（随画面宽高拉伸，同游戏），慢慢漂
  float surface = uWater + uWave * sin(vPos.x / uStage.x * 9.0 + uTime * 2.2) * 0.7 + uWave * 0.3 * sin(vPos.x / uStage.x * 23.0 - uTime * 3.1);
  float below = 1.0 - smoothstep(surface - 2.0, surface, vPos.y);
  if (below <= 0.0) return vec4(0.0);
  vec2 q = (vPos / uStage + 0.5) * ${UNDERWATER_TILES.toFixed(1)} + vec2(sin(uTime * 0.4) * 0.35 + uTime * 0.06, uTime * 0.04);
  vec4 c;
  if (uHasTex > 0.5) c = tileFrame(uTex, vec2(0.0), vec2(1.0), q);
  else c = vec4(vec3(0.024, 0.11, 1.0), 0.5 + 0.1 * vnoise(q * 4.0, 3u));
  return vec4(c.rgb * uTint, c.a * uAlpha * below);
}

void main() {
  vec4 c;
  if (uKind == 0) c = pumpkin();
  else if (uKind == 1) c = powderSnow();
  else if (uKind == 2) c = vignette();
  else if (uKind == 3) c = spyglass();
  else c = underwater();
  c.a = min(c.a, 1.0);
  if (c.a <= 0.0) discard;
  gl_FragColor = c;
}
`;

const template: TemplateModule = {
  async setup(ctx: SetupContext): Promise<TemplateInstance> {
    const { stage, params } = ctx;
    const kindParam = str(params.kind, 'spyglass');
    const kind: VisionKind = KINDS.find((v) => v === kindParam) ?? 'spyglass';
    const inDuration = num(params.inDuration, 0.3);
    const hold = num(params.hold, 2.5);
    const outDuration = num(params.outDuration, 0.4);
    const win = overlayWindows(stage.fps, inDuration, hold, outDuration);
    const ease = ctx.ease.from(params.easing);
    const strength = num(params.strength, 1);
    const pulse = kind === 'vignette' || kind === 'powderSnow' ? num(params.pulse, 0) : 0;
    const period = num(params.pulsePeriod, 2);
    const scopeEnd = num(params.scopeSize, 1.125);
    const wave = stage.height * 0.012;

    const tex = await optionalTexture(ctx, [`minecraft:${TEXTURES[kind]}`]);
    const u = {
      uTex: { value: tex },
      uHasTex: { value: tex ? 1 : 0 },
      uKind: { value: KIND_INDEX[kind] },
      uAlpha: { value: 0 },
      uTint: { value: linearColor(ctx, params.tint, '#FFFFFF') },
      uShade: { value: linearColor(ctx, params.shade, '#000000') },
      uOffsetY: { value: 0 },
      uScale: { value: 1 },
      uSide: { value: scopeSide(stage.width, stage.height, SCOPE_START) },
      uWater: { value: 0 },
      uWave: { value: wave },
      uTime: { value: 0 },
    };
    const quad = shaderQuad(ctx, { fragment: FRAGMENT, uniforms: u });

    const volume = num(params.volume, 0.7);
    if (typeof params.sound === 'string') ctx.audio.cue(params.sound, win.in.start, { gain: volume });
    if (typeof params.outSound === 'string') ctx.audio.cue(params.outSound, win.out.start, { gain: volume });

    const eased = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : ease(x));
    return {
      duration: win.duration,
      cutTime: null,
      update(t: number) {
        const p = eased(progress(t, win.in));
        const q = eased(progress(t, win.out));
        const fade = fadeInOut(t, win);
        u.uTime.value = t;
        if (kind === 'pumpkin') {
          u.uOffsetY.value = pumpkinOffset(p, q, stage.height);
          u.uAlpha.value = strength * Math.min(1, fade * 2);
        } else if (kind === 'powderSnow') {
          u.uScale.value = frostScale(p, q);
          u.uAlpha.value = strength * fade * pulseFactor(t, pulse, period);
        } else if (kind === 'vignette') {
          u.uAlpha.value = strength * fade * pulseFactor(t, pulse, period);
        } else if (kind === 'spyglass') {
          // 进入：照游戏从 0.5 倍弹到 scopeSize；退出：缩回 0.5 倍、一起淡出（游戏里是一下子没了）
          const s = Math.max(0, t - win.in.start);
          const grow = scopeScale(s, scopeEnd);
          u.uSide.value = scopeSide(stage.width, stage.height, grow - (grow - SCOPE_START) * q);
          u.uAlpha.value = strength * fade;
        } else {
          u.uWater.value = waterline(p, q, stage.height, wave);
          u.uAlpha.value = strength;
        }
      },
      dispose() {
        quad.dispose();
      },
    };
  },
};

export default template;
