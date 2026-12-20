import type { FontStyle, SetupContext, TemplateModule } from '@allay/template-sdk';
import { bool, fontOf, num, str } from '../../_lib/src/gui-kit';
import { recipeClock } from '../../_lib/src/recipe-grid';
import { GLSL_COMPOSITE, linearColor, shaderQuad } from '../../_lib/src/shader-kit';
import { CUES, SEG, advance, entry, inkSize, sample } from './layout';

// 以半个字体像素为一格。红通道是笔画，绿、蓝通道逐列保存该字的起落时刻。
function buildLine(ctx: SetupContext, text: string, font: FontStyle, title: boolean) {
  const segments = new Intl.Segmenter('en', { granularity: 'grapheme' }).segment(text);
  const chars = Array.from(segments, ({ segment }) => segment);
  const count = chars.filter(char => char.trim()).length;
  const spread = title && !font.family.startsWith('user:') ? 4 : 0;
  let cursor = 0;
  let rank = 0;
  let top = Infinity;
  let bottom = 0;
  let right = 0;
  const glyphs = chars.map(char => {
    const bitmap = ctx.text.rasterize({ text: char, font, cells: 2, size: 2 });
    const x = cursor;
    const first = bitmap.data.indexOf(1);
    cursor += advance(bitmap.width, !char.trim(), spread);
    if (first < 0) return null;
    const { start, end } = entry(rank++, count);
    top = Math.min(top, Math.floor(first / bitmap.width));
    bottom = Math.max(bottom, Math.floor(bitmap.data.lastIndexOf(1) / bitmap.width) + 1);
    for (let i = first; i < bitmap.data.length; i++) {
      if (bitmap.data[i]) right = Math.max(right, x + i % bitmap.width + 1 + spread);
    }
    return { x, bitmap, start, end };
  });
  const width = Math.max(1, right);
  const height = Math.max(1, bottom - top);
  const data = new Uint8Array(width * height * 4);
  for (const glyph of glyphs) {
    if (!glyph) continue;
    const { x, bitmap, start, end } = glyph;
    for (let i = 0; i < bitmap.width + spread; i++) {
      const column = x + i;
      if (column >= width) break;
      data[column * 4 + 1] = Math.round(start * 10);
      data[column * 4 + 2] = Math.round(end * 10);
      if (i >= bitmap.width) continue;
      for (let y = 0; y < height; y++) {
        if (!bitmap.data[(y + top) * bitmap.width + i]) continue;
        for (let dx = 0; dx <= spread; dx++) data[(y * width + column + dx) * 4] = 255;
      }
    }
  }
  const texture = new ctx.THREE.DataTexture(data, width, height, ctx.THREE.RGBAFormat);
  texture.needsUpdate = true;
  return { texture, width: right };
}

const template: TemplateModule = {
  setup(ctx) {
    const { params } = ctx;
    const clock = recipeClock(ctx, SEG);
    for (const frame of CUES) clock.cue(frame);
    const font = fontOf(params.font);
    const chapter = bool(params.showChapter, false) ? String(num(params.chapter, 1)) + '  ' : '';
    const intro = buildLine(ctx, str(params.subtitle, '').trim(), font, false);
    const title = buildLine(ctx, (chapter + str(params.headline, '')).trim(), font, true);
    const letters = { value: intro.texture };
    const size = { value: new ctx.THREE.Vector2() };
    const wipe = { value: new ctx.THREE.Vector2() };
    const second = { value: false };
    const time = { value: 0 };
    const solidBackdrop = bool(params.solidBackdrop, true);
    const sheet = shaderQuad(ctx, {
      fragment,
      uniforms: {
        letters, size, wipe, second, time,
        fringe: { value: num(params.offset, 12) / 12 },
        ink: { value: linearColor(ctx, params.ink, '#92FF58') },
        solidBackdrop: { value: solidBackdrop },
        backdropColor: { value: linearColor(ctx, params.backdropColor, '#0B0C0A') },
        shadow: { value: font.shadow !== false },
        italic: { value: !!font.italic },
      },
    });
    return {
      duration: clock.duration,
      cutTime: null,
      update(t) {
        const { f, frame, visible } = clock.sample(t);
        const state = sample(f, Math.round(frame));
        const line = state.second ? title : intro;
        sheet.mesh.visible = visible && state.edge + state.softness > 0 && (line.width > 0 || solidBackdrop);
        time.value = f;
        second.value = state.second;
        letters.value = line.texture;
        const ink = inkSize(line.width, state);
        size.value.set(ink.width, ink.height);
        wipe.value.set(state.edge, state.softness);
      },
      dispose() {
        ctx.scene.remove(sheet.mesh);
        sheet.dispose();
        intro.texture.dispose();
        title.texture.dispose();
      },
    };
  },
};
export default template;

const fragment = /* glsl */ `
${GLSL_COMPOSITE}
varying vec2 vUv;
uniform vec2 uStage, size, wipe;
uniform sampler2D letters;
uniform bool solidBackdrop, second, shadow, italic;
uniform float fringe, time;
uniform vec3 ink, backdropColor;

float texel(ivec2 p, ivec2 dim) {
  if (any(lessThan(p, ivec2(0))) || any(greaterThanEqual(p, dim))) return 0.;
  return texelFetch(letters, p, 0).r;
}

// 只在笔画的边界做亚像素过滤，避免整行缩放时像素边跳动。
float mask(vec2 p) {
  ivec2 dim = textureSize(letters, 0);
  vec2 uv = p / size + .5;
  if (!second) {
    int column = clamp(int(uv.x * float(dim.x)), 0, dim.x - 1);
    vec2 beat = texelFetch(letters, ivec2(column, 0), 0).gb * 25.5;
    float progress = clamp((time - beat.x) / max(.1, beat.y - beat.x), 0., 1.);
    uv.y -= .82 * pow(1. - progress, 2.4);
    if (p.y > 20. || beat.y == 0. || time < beat.x - .15) return 0.;
  }
  vec2 q = uv * vec2(dim) - .5;
  ivec2 i = ivec2(floor(q));
  // 固定约一输出像素的过渡宽度，避免放大后的方角被线性过滤磨圆。
  vec2 halfPixel = clamp(.62 * fwidth(p) * vec2(dim) / size, vec2(.04), vec2(.5));
  vec2 k = smoothstep(.5 - halfPixel, .5 + halfPixel, fract(q));
  return mix(mix(texel(i, dim), texel(i + ivec2(1,0), dim), k.x),
             mix(texel(i + ivec2(0,1), dim), texel(i + ivec2(1), dim), k.x), k.y);
}

void main() {
  float alpha = 1. - smoothstep(wipe.x - wipe.y, wipe.x + wipe.y, vUv.x * 640.);
  if (alpha <= 0.) discard;
  vec2 view = uStage / min(uStage.x / 640., uStage.y / 360.);
  vec2 p = (vUv - .5) * view * vec2(1., -1.);
  p.x += .5 + (italic ? .22 * p.y : 0.);
  vec2 screen = 2. * vUv - 1.;
  float shade = 1. + .09 * screen.y - .66 * smoothstep(.94, 1.43, length(screen));
  vec4 layer = solidBackdrop ? vec4(backdropColor * shade, 1.) : vec4(0.);
  if (size.x > 0. && all(lessThan(abs(p), size * .5 + 12.))) {
    float a = mask(p);
    if (shadow) {
      float shadowMask = .7 * mask(p - vec2(3.,5.)) + .3 * mask(p - vec2(3.,6.5));
      layer = over(pm(vec3(0.), .83 * shadowMask), layer);
    }
    vec2 shift = vec2(1.65 * fringe, 0.);
    layer = over(pm(vec3(.005,.37,.54), .64 * mask(p + shift)), layer);
    layer = over(pm(vec3(.5,.001,.018), .58 * mask(p - shift)), layer);
    vec3 face = second ? ink : vec3(.978);
    if (second) {
      float bevel = .58 * (1. - mask(p - vec2(0.,1.3))) + .22 * (1. - mask(p - vec2(0.,2.5)));
      bevel += .13 * (1. - mask(p - vec2(1.6,0.)));
      face = mix(face, vec3(1.,1.,.71), bevel);
    }
    layer = over(pm(face, a), layer);
  }
  gl_FragColor = straight(layer * alpha);
  #include <colorspace_fragment>
}`;
