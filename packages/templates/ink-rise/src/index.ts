import type { FontStyle, SetupContext, TemplateModule } from '@allay/template-sdk';
import { fontOf, num, str } from '../../_lib/src/gui-kit';
import { recipeClock } from '../../_lib/src/recipe-grid';
import { GLSL_COMPOSITE, linearColor, shaderQuad } from '../../_lib/src/shader-kit';
import { CUES, SEG, glyphPose, lineWidth, sample } from './layout';

// 每个字素按实际笔画裁出独立字形。保留基线之上的留白，避免小写字母被拉高。
function layoutText(ctx: SetupContext, text: string, font: FontStyle) {
  const segments = new Intl.Segmenter('en', { granularity: 'grapheme' }).segment(text);
  const glyphs = [];
  let cursor = 0;
  let count = 0;
  let bottom = 0;
  for (const { segment } of segments) {
    const index = count++;
    if (!segment.trim()) {
      cursor += 4;
      continue;
    }
    const bmp = ctx.text.rasterize({ text: segment, size: 2, cells: 2, font });
    const first = bmp.data.indexOf(1);
    if (first < 0) continue;
    let left = bmp.width;
    let right = 0;
    for (let i = first; i < bmp.data.length; i++) {
      if (!bmp.data[i]) continue;
      left = Math.min(left, i % bmp.width);
      right = Math.max(right, i % bmp.width + 1);
    }
    const top = Math.floor(first / bmp.width);
    const end = Math.floor(bmp.data.lastIndexOf(1) / bmp.width) + 1;
    const width = right - left;
    const height = end - top;
    const stride = width + 6;
    const rows = height + 6;
    const data = new Uint8Array(stride * rows * 4);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        if (bmp.data[(top + y) * bmp.width + left + x]) data[4 * ((y + 3) * stride + x + 3)] = 255;
      }
    }
    const texture = new ctx.THREE.DataTexture(data, stride, rows, ctx.THREE.RGBAFormat);
    texture.magFilter = texture.minFilter = ctx.THREE.LinearFilter;
    texture.needsUpdate = true;
    glyphs.push({
      index, texture,
      x: cursor + width / 4,
      y: (top + end) / 4,
      width: stride / 2,
      height: rows / 2,
    });
    bottom = Math.max(bottom, end / 2);
    cursor += width / 2 + 1;
  }
  return { glyphs, count, bottom, cells: Math.max(0, cursor - 1) };
}

const template: TemplateModule = {
  setup(ctx) {
    const { params, stage, THREE } = ctx;
    const clock = recipeClock(ctx, SEG);
    for (const cue of CUES) clock.cue(cue);
    const font = fontOf(params.font);
    const line = layoutText(ctx, str(params.line, '').trim(), font);
    const unit = Math.min(stage.width / 640, stage.height / 360);
    const pixel = lineWidth(line.cells) / Math.max(1, line.cells);
    const fit = pixel / 5.29;
    const lift = num(params.lift, 14);
    const sweepScale = Math.max(1, line.cells / 69);
    const shine = { value: 0 };
    const palette = {
      bottom: { value: linearColor(ctx, params.bottom, '#EF9007') },
      top: { value: linearColor(ctx, params.top, '#F1B808') },
      shadow: { value: font.shadow !== false },
      italic: { value: !!font.italic },
    };
    const letters = line.glyphs.map(glyph => {
      const center = { value: new THREE.Vector2() };
      const size = { value: new THREE.Vector2() };
      const tint = { value: 0 };
      const alpha = { value: 0 };
      const plane = shaderQuad(ctx, {
        fragment,
        width: 1,
        height: 1,
        uniforms: {
          ...palette, shine, center, size, tint, alpha,
          letter: { value: glyph.texture },
        },
      });
      return { plane, glyph, center, size, tint, alpha };
    });
    return {
      duration: clock.duration,
      cutTime: null,
      update(t) {
        const { visible, f } = clock.sample(t);
        const state = sample(f);
        shine.value = (state.shine - 320) * sweepScale;
        for (const part of letters) {
          const { plane, glyph, center, size, tint, alpha } = part;
          const pose = glyphPose(f, glyph.index, line.count, lift);
          plane.mesh.visible = visible && pose.alpha > 0;
          const scale = pixel * pose.scale;
          const height = scale * pose.heightFactor;
          const x = (glyph.x - line.cells / 2) * pixel + (state.drift + pose.dx) * fit;
          const y = (15.8 + pose.dy) * fit + (glyph.y - line.bottom) * height;
          center.value.set(x / fit, y / fit);
          size.value.set(glyph.width * scale / fit, glyph.height * height / fit);
          alpha.value = pose.alpha;
          tint.value = pose.tint;
          plane.mesh.position.set(x * unit, -y * unit, 0);
          plane.mesh.scale.set(glyph.width * scale * unit, glyph.height * height * unit, 1);
        }
      },
      dispose() {
        for (const { plane, glyph } of letters) {
          ctx.scene.remove(plane.mesh);
          plane.dispose();
          glyph.texture.dispose();
        }
      },
    };
  },
};
export default template;

const fragment = /* glsl */ `
${GLSL_COMPOSITE}
varying vec2 vUv;
uniform sampler2D letter;
uniform vec2 center, size;
uniform vec3 top, bottom;
uniform bool shadow, italic;
uniform float shine, tint, alpha;

// 单元内部保持平直，按投影像素宽度滤边。极小的字格至多混合相邻两格。
float mask(vec2 uv) {
  vec2 dim = vec2(textureSize(letter, 0));
  vec2 q = uv * dim - .5;
  vec2 footprint = clamp(.55 * dim / max(size, vec2(1.)), vec2(.025), vec2(.5));
  vec2 weight = smoothstep(.5 - footprint, .5 + footprint, fract(q));
  return texture2D(letter, (floor(q) + weight + .5) / dim).r;
}

void main() {
  vec2 uv = vec2(vUv.x, 1. - vUv.y);
  vec2 p = center + (uv - .5) * size;
  if (italic) uv.x += .18 * (uv.y - .5);
  vec2 cell = 1. / vec2(textureSize(letter, 0));
  float body = mask(uv);
  vec4 layer = vec4(0.);
  if (shadow) {
    float foot = mask(uv - cell * vec2(.3, 1.4));
    layer = pm(bottom * .028, .2 * foot);
  }
  if (body > 0.) {
    float fill = clamp((16. - p.y) / 32., 0., 1.) * tint;
    vec3 base = mix(bottom, top, fill);
    // 顶边有三层窄亮面，左边稍窄。逐笔求边沿，孔洞也有受光面。
    float upper = .6 * (1. - mask(uv - vec2(0., .56) * cell))
                + .29 * (1. - mask(uv - vec2(0., .86) * cell))
                + .11 * (1. - mask(uv - vec2(0., 1.21) * cell));
    float left = .71 * (1. - mask(uv - vec2(.52, 0.) * cell))
               + .19 * (1. - mask(uv - vec2(.91, 0.) * cell));
    float bevel = max(upper, left) * tint;
    vec3 rim = min(vec3(1.), base * 2.18 + vec3(.16));
    vec3 color = mix(base, rim, bevel);
    float distanceToStripe = abs(p.x - .41 * p.y - shine);
    float stripe = 1. - smoothstep(14., 17., distanceToStripe);
    vec3 glint = min(vec3(1.), base * 2.2 + vec3(.32 + .5 * bevel));
    color = mix(color, glint, stripe);
    layer = over(pm(color, body), layer);
  }
  gl_FragColor = straight(layer * alpha);
  #include <colorspace_fragment>
}`;
