// C195 暗处低语。斜刷、字形和暗光在同一个字框里合成。
import type { TemplateModule } from '@allay/template-sdk';
import { bool, fontOf, num, str } from '../../_lib/src/gui-kit';
import { recipeClock } from '../../_lib/src/recipe-grid';
import { GLSL_COMMON, linearColor, shaderQuad } from '../../_lib/src/shader-kit';
import { lettering } from './brush';
import { CUES, SEG, sample } from './layout';

const template: TemplateModule = {
  setup(ctx) {
    const { params } = ctx;
    const clock = recipeClock(ctx, SEG);
    for (const frame of CUES) clock.cue(frame);
    const font = fontOf(params.font);
    const letters = lettering(ctx, str(params.line, '').trim(), font);
    if (!letters) return { duration: clock.duration, cutTime: null, update: () => undefined };
    const initial = sample(0);
    const rise = { value: initial.rise };
    const tear = { value: initial.tear };
    const scale = { value: initial.scale };
    const fade = { value: initial.fade };
    const drift = { value: initial.drift };
    const sheet = shaderQuad(ctx, {
      fragment,
      uniforms: {
        letters: { value: letters.texture },
        brush: { value: letters.brush },
        lineWidth: { value: letters.width },
        fit: { value: letters.fit },
        slant: { value: letters.brush ? 0 : font.italic ? .28 : .14 },
        fray: { value: num(params.fray, 3) },
        tone: { value: linearColor(ctx, params.tone, '#FF4947') },
        strip: { value: bool(params.strip, true) },
        shadow: { value: font.shadow !== false },
        rise, tear, scale, fade, drift,
      },
    });
    sheet.mesh.visible = false;
    return {
      duration: clock.duration,
      cutTime: null,
      update(t) {
        const { f, visible } = clock.sample(t);
        const state = sample(f, letters.width);
        sheet.mesh.visible = visible && state.rise > 0 && state.fade > 0;
        rise.value = state.rise;
        tear.value = state.tear;
        scale.value = state.scale;
        fade.value = state.fade;
        drift.value = state.drift;
      },
      dispose() {
        ctx.scene.remove(sheet.mesh);
        sheet.dispose();
        letters.texture.dispose();
      },
    };
  },
};
export default template;

const fragment = /* glsl */ `
${GLSL_COMMON}
varying vec2 vUv;
uniform sampler2D letters;
uniform bool strip, brush, shadow;
uniform float fray, lineWidth, fit, slant, rise, tear, scale, fade, drift;
uniform vec3 tone;
vec4 layer = vec4(0.);
void paint(vec3 c, float a) { layer = over(pm(c, clamp(a, 0., 1.)), layer); }

// 上下边各沿自己的噪声场移动。只在边缘计算粗缺口、细纤维和散点。
void backdrop(vec2 p) {
  p.y += 1.5;
  float openAmount = smoothstep(0., .54, rise);
  float depth = 101.5 * openAmount - abs(p.y);
  if (depth < -30.) return;
  float cover = 1.;
  if (depth < 30.) {
    vec2 q = p + vec2(13. * sign(p.y), 9.) * drift;
    float chips = 41. * (fbm(q / vec2(23., 15.), 31u) - .5);
    float fibers = 10. * (vnoise(q / 3., 17u) - .5) + 6. * (rand2(ivec2(floor(p * 1.5)), 3u) - .5);
    cover = smoothstep(-.65, .65, depth + (chips + fibers) * openAmount);
  }
  float cloud = vnoise(p / vec2(53., 28.), 53u) - .5;
  float grit = rand2(ivec2(floor(p)), 7u) - .5;
  paint(vec3(.008 + .003 * cloud + .0015 * grit), cover * (.95 + .012 * cloud) * openAmount * fade);
}

// 采样范围包含光晕余量。错边、擦除和亮边都在此范围内完成。
vec4 mask(vec2 p, float lod) {
  vec2 uv = p / vec2(textureSize(letters, 0)) + .5;
  if (any(lessThan(uv, vec2(0.))) || any(greaterThanEqual(uv, vec2(1.)))) return vec4(0.);
  return textureLod(letters, uv, lod);
}

void lettering(vec2 p) {
  p.y += 12. - 42. * (1. - rise);
  p.x += slant * p.y;
  vec2 box = vec2(textureSize(letters, 0));
  vec2 margins = .5 * box - abs(p);
  float bound = smoothstep(0., 15., min(margins.x, margins.y));
  if (bound <= 0.) return;
  // 左起写入、从末字擦退。读帧时光晕在两侧也保持完整。
  float x = p.x / box.x + .5;
  float reveal = 1. - smoothstep(-.12, .12, x - (1.24 * min(rise, fade) - .12));
  float opacity = bound * reveal * fade;
  if (opacity <= 0.) return;
  if (shadow) {
    float broad = mask(p, 4.9).g;
    float nearGlow = mask(p, 3.7).g;
    paint(tone * tone, (.24 * broad + .16 * nearGlow) * opacity);
  }
  // 错位只带起局部的薄边。底带、暗光与完整笔心不随错位跳动。
  float cluster = 1. - smoothstep(.04, .21, abs(p.x / lineWidth + .18 * sign(tear)));
  float split = rand1(int(floor(p.y / 3.)), 47u) - .5;
  float amount = min(1., fray / 3.) * fit;
  float grain = rand2(ivec2(floor(p * 1.7)), 19u) - .5;
  float tooth = vnoise(p * vec2(.74, .53), 29u) - .5;
  vec2 q = p + amount * vec2(1.6 * tooth, 1.1 * grain);
  float lod = brush ? 0. : .85 * fit;
  vec4 mark = mask(q, lod);
  if (fray > 0. && cluster > 0. && abs(tear) > 0.) {
    vec2 delta = vec2(3.2 * fray * tear * split * cluster * fit, 0.);
    mark = mix(mask(q + delta, lod), mark, smoothstep(.53, .84, mark.r));
  }
  if (mark.r <= 0.) return;
  float d = (mark.r - .5) * (brush ? 8. : 5.);
  // 距笔心相等的采样点属于同一根刷毛，提笔时露出细线和断墨。
  float strand = vnoise(vec2(mark.b * 44., dot(q, vec2(.09, .07))), 41u);
  float dry = brush ? (1. - mark.a) * (strand - .47) : 0.;
  d += amount * (1.9 * grain + 1.35 * tooth + 4.5 * dry);
  float body = smoothstep(-.6, .6, d);
  float rim = 1. - smoothstep(.1, 1.75, abs(d));
  float light = max(tone.r, max(tone.g, tone.b));
  vec3 ink = mix(tone, tone * tone, .14) * (.92 + .12 * tooth + .06 * grain);
  paint(mix(ink, vec3(light), .36), rim * opacity * (.58 + .52 * grain));
  paint(mix(ink, vec3(light), .24 * rim), body * opacity);
}
void main() {
  vec2 view = uStage / min(uStage.x / 640., uStage.y / 360.);
  vec2 p = (vUv - .5) * view * vec2(1., -1.);
  if (strip) backdrop(p);
  lettering(p / scale);
  gl_FragColor = straight(layer);
  #include <colorspace_fragment>
}`;
