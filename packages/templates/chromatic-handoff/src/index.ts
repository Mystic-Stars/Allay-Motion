import type { FontStyle, SetupContext, TemplateModule } from '@allay/template-sdk';
import { bool, fontOf, rgbOf, str } from '../../_lib/src/gui-kit';
import { recipeClock } from '../../_lib/src/recipe-grid';
import { linearColor, shaderQuad } from '../../_lib/src/shader-kit';
import { CUES, SEG, faceMetrics, fitLine, sample, spacing, srgbChannels } from './layout';

const backdropFragment = /* glsl */ `
varying vec2 vUv;
uniform vec2 uStage;
uniform float radius;
uniform vec3 backdropColor;
void main() {
  vec2 view = uStage / min(uStage.x / 640., uStage.y / 360.);
  vec2 p = (vUv - .5) * view * vec2(1., -1.);
  vec2 origin = vec2(2.4,6.6);
  float edge = radius * length(.5 * view + origin) / 372.5;
  float coverage = 1. - smoothstep(edge - .65, edge + .65, length(p - origin));
  float shade = 1. + .23 * (vUv.y - .5) - .19 * pow(2. * abs(vUv.x - .5), 2.);
  gl_FragColor = vec4(backdropColor * shade, coverage);
  #include <colorspace_fragment>
}`;

const glyphFragment = /* glsl */ `
varying vec2 vUv;
uniform sampler2D glyph;
uniform float centerX, span, alpha, tint, inset;
uniform bool cool, shadow, italic;
uniform vec2 gradient;
uniform vec3 fromColor, toColor, coolFrom, coolTo;
// 以半像素字格的实际投影计算边缘覆盖，避免线性采样把直角磨圆。
float stroke(vec2 uv, vec2 dim, vec2 footprint) {
  vec2 cell = uv * dim - .5;
  vec2 t = smoothstep(.5 - footprint, .5 + footprint, fract(cell));
  return texture2D(glyph, (floor(cell) + .5 + t) / dim).r;
}
void main() {
  vec2 uv = vec2(vUv.x, 1. - vUv.y);
  if (italic) uv.x += .18 * (uv.y - .5);
  float x = centerX + (vUv.x - .5) * span;
  float mixX = clamp((x - gradient.x) / (gradient.y - gradient.x), 0., 1.);
  vec3 rgb = cool ? mix(coolFrom, coolTo, mixX) : mix(vec3(.993), mix(fromColor, toColor, mixX), tint);
  // 原片的渐变按显示色插值，写入材质之前转换到线性空间。
  vec3 color = mix(rgb / 12.92, pow((rgb + .055) / 1.055, vec3(2.4)), step(.04045, rgb));
  vec2 dim = vec2(textureSize(glyph, 0));
  uv.x += (uv.x - .5) * (2. * inset / max(1., span));
  vec2 footprint = clamp(.54 * fwidth(uv) * dim, vec2(.035), vec2(.5));
  float body = stroke(uv, dim, footprint);
  float shade = shadow ? .65 * stroke(uv - vec2(.55,.85) / dim, dim, footprint) : 0.;
  float coverage = body + (1. - body) * shade;
  if (coverage <= .0001) discard;
  gl_FragColor = vec4(color * body / coverage, coverage * alpha);
  #include <colorspace_fragment>
}`;

// 逐字取半像素墨迹。共享同一行的基线，句点按原片保留方形点阵。
function typeset(ctx: SetupContext, text: string, font: FontStyle) {
  const letters = new Intl.Segmenter('en', { granularity: 'grapheme' }).segment(text);
  let spaces = 0;
  let top = Infinity;
  let bottom = 0;
  let body = 0;
  const glyphs = [];
  for (const { segment } of letters) {
    if (!segment.trim()) {
      spaces++;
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
    const width = right - left;
    const start = Math.floor(first / bmp.width);
    const end = Math.floor(bmp.data.lastIndexOf(1) / bmp.width) + 1;
    const height = segment === '.' ? Math.max(width, end - start) : end - start;
    const stride = width + 4;
    const pixels = new Uint8Array(stride * (height + 4) * 4);
    for (let y = 0; y < height; y++) {
      const source = Math.max(start, end - height + y);
      for (let x = 0; x < width; x++) {
        if (bmp.data[source * bmp.width + left + x]) pixels[4 * ((y + 2) * stride + x + 2)] = 255;
      }
    }
    const texture = new ctx.THREE.DataTexture(pixels, stride, height + 4, ctx.THREE.RGBAFormat);
    texture.magFilter = texture.minFilter = ctx.THREE.LinearFilter;
    texture.needsUpdate = true;
    glyphs.push({ texture, width, height, x: body + width / 2, y: end - height / 2, spaces });
    top = Math.min(top, end - height);
    bottom = Math.max(bottom, end);
    body += width;
  }
  return { glyphs, body, spaces, top, height: Math.max(1, bottom - top) };
}

function createLine(ctx: SetupContext, text: string, font: FontStyle, second: boolean) {
  const line = typeset(ctx, text, font);
  const { stage, params, THREE } = ctx;
  const unit = Math.min(stage.width / 640, stage.height / 360);
  const gradient = { value: new THREE.Vector2() };
  const tint = { value: 0 };
  const inset = { value: 0 };
  const echo = { value: 0 };
  const palette = {
    fromColor: { value: new THREE.Vector3(...srgbChannels(rgbOf(params.fromColor, '#FD00E8'))) },
    toColor: { value: new THREE.Vector3(...srgbChannels(rgbOf(params.toColor, '#3C00FC'))) },
    coolFrom: { value: new THREE.Vector3(...srgbChannels(rgbOf(params.coolFrom, '#FDFDFC'))) },
    coolTo: { value: new THREE.Vector3(...srgbChannels(rgbOf(params.coolTo, '#657599'))) },
  };
  const parts = line.glyphs.flatMap((letter, index) => {
    const layers = second ? [false] : [true, false];
    return layers.map(ghost => {
      const centerX = { value: 0 };
      const span = { value: 0 };
      const plane = shaderQuad(ctx, {
        fragment: glyphFragment,
        width: 1,
        height: 1,
        renderOrder: ghost ? 1 : 2,
        uniforms: {
          ...palette, gradient, tint, inset, centerX, span,
          cool: { value: second },
          glyph: { value: letter.texture },
          alpha: ghost ? echo : { value: 1 },
          shadow: { value: !ghost && font.shadow !== false },
          italic: { value: !!font.italic },
        },
      });
      return { letter, index, ghost, centerX, span, plane };
    });
  });
  return {
    update(state: ReturnType<typeof sample>, f: number) {
      const visible = state.second === second && state.height > 0;
      for (const part of parts) part.plane.mesh.visible = visible && (!part.ghost || state.echo > 0);
      if (!visible) return;
      const { pixel, gap, space } = spacing(second, state.width, state.height);
      const width = line.body * pixel / 2 + (line.glyphs.length - 1) * gap + line.spaces * space;
      const fit = fitLine(width, second ? 431 : 516);
      const metrics = faceMetrics(f, second);
      inset.value = metrics.inset * fit;
      if (second) gradient.value.set(112 + metrics.coolShift, 510 + metrics.coolShift);
      else gradient.value.set(state.start, state.end);
      tint.value = state.tint;
      echo.value = state.echo;
      for (const part of parts) {
        const { letter, index, ghost, plane } = part;
        const zoom = fit * (ghost ? 1.59 : 1);
        const x = letter.x * pixel / 2 + index * gap + letter.spaces * space - width / 2;
        const y = (letter.y - line.top) / line.height - .5;
        const cx = state.x + x * zoom - (ghost ? 1.6 : 0);
        const cy = state.y + y * state.height * zoom - (ghost ? 1.8 : 0);
        const w = (letter.width + 4) * pixel * zoom / 2;
        const h = (letter.height + 4) / line.height * state.height * zoom;
        part.centerX.value = cx;
        part.span.value = w;
        plane.mesh.position.set((cx - 320) * unit, (180 - cy) * unit, 0);
        plane.mesh.scale.set(w * unit, h * unit, 1);
      }
    },
    dispose() {
      for (const { plane } of parts) {
        ctx.scene.remove(plane.mesh);
        plane.dispose();
      }
      for (const letter of line.glyphs) letter.texture.dispose();
    },
  };
}

const template: TemplateModule = {
  setup(ctx) {
    const { params } = ctx;
    const clock = recipeClock(ctx, SEG);
    for (const cue of CUES) clock.cue(cue);
    const solid = bool(params.solidBackdrop, true);
    const radius = { value: 0 };
    const iris = shaderQuad(ctx, {
      fragment: backdropFragment,
      uniforms: { radius, backdropColor: { value: linearColor(ctx, params.backdropColor, '#0B0B09') } },
    });
    const first = createLine(ctx, str(params.first, '').trim(), fontOf(params.font), false);
    const second = createLine(ctx, str(params.second, '').trim(), fontOf(params.secondFont), true);
    return {
      duration: clock.duration,
      cutTime: null,
      update(t) {
        const { visible, f, frame } = clock.sample(t);
        const state = sample(f, Math.round(frame));
        iris.mesh.visible = visible && solid && state.radius > 0;
        radius.value = state.radius;
        if (!visible) state.height = 0;
        first.update(state, f);
        second.update(state, f);
      },
      dispose() {
        first.dispose();
        second.dispose();
        ctx.scene.remove(iris.mesh);
        iris.dispose();
      },
    };
  },
};
export default template;
