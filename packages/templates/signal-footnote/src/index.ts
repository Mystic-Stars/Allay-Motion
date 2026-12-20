import type { FontStyle, SetupContext, TemplateModule } from '@allay/template-sdk';
import { enchantmentFont } from '../../_lib/src/enchantment-book';
import { bool, fontOf, num, str } from '../../_lib/src/gui-kit';
import { recipeClock } from '../../_lib/src/recipe-grid';
import { GLSL_COMPOSITE, linearColor, shaderQuad } from '../../_lib/src/shader-kit';
import { blurAlpha } from '../../_lib/src/soft-silhouette';
import { CUES, SEG, lineWidth, sample, trackingAt } from './layout';

// 红通道保留原始字形，绿通道只存该行墨迹的高斯卷积。字框排除排版尾距。
function inkMap(ctx: SetupContext, text: string, font: FontStyle, radius: number) {
  const bmp = ctx.text.rasterize({ text, size: 2, cells: 2, font });
  let left = bmp.width;
  let right = 0;
  let top = bmp.height;
  let bottom = 0;
  for (let i = 0; i < bmp.data.length; i++) {
    if (!bmp.data[i]) continue;
    const x = i % bmp.width;
    const y = Math.floor(i / bmp.width);
    left = Math.min(left, x);
    right = Math.max(right, x + 1);
    top = Math.min(top, y);
    bottom = Math.max(bottom, y + 1);
  }
  const width = Math.max(1, right - left);
  const height = Math.max(1, bottom - top);
  const alpha = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (bmp.data[(top + y) * bmp.width + left + x]) alpha[y * width + x] = 255;
    }
  }
  const pad = Math.ceil(1.5 * radius) + 1;
  const stride = width + pad * 2;
  const rows = height + pad * 2;
  const data = new Uint8Array(stride * rows * 4);
  if (radius > 0) {
    const glow = blurAlpha(alpha, width, height, pad, radius);
    for (let i = 0; i < glow.length; i++) data[i * 4 + 1] = Math.round(255 * glow[i]!);
  }
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) data[4 * ((y + pad) * stride + pad + x)] = alpha[y * width + x]!;
  }
  const texture = new ctx.THREE.DataTexture(data, stride, rows, ctx.THREE.RGBAFormat);
  texture.minFilter = texture.magFilter = ctx.THREE.LinearFilter;
  texture.needsUpdate = true;
  return { texture, width: right - left > 0 ? width : 0, scaleX: stride / width, scaleY: rows / height };
}

const template: TemplateModule = {
  async setup(ctx) {
    const { params } = ctx;
    const clock = recipeClock(ctx, SEG);
    for (const cue of CUES) clock.cue(cue);
    const font = fontOf(params.font);
    const accent = fontOf(params.accentFont);
    const rune = fontOf(params.runeFont);
    const resolved = await enchantmentFont(ctx, rune);
    const runeFont = resolved.family === rune.family ? resolved : { ...rune, family: 'minecraft:default' };
    const word = str(params.second, '').trim();
    const first = inkMap(ctx, str(params.first, '').trim(), font, 20);
    const second = inkMap(ctx, word, accent, 13);
    const runes = inkMap(ctx, word.toLowerCase(), runeFont, 0);
    const face = { value: first.texture };
    const size = { value: new ctx.THREE.Vector2() };
    const runeSize = { value: new ctx.THREE.Vector2() };
    const tracking = { value: new ctx.THREE.Vector2() };
    const center = { value: 0 };
    const echo = { value: 0 };
    const emphasis = { value: false };
    const shadow = { value: true };
    const italic = { value: false };
    const low = bool(params.low, false);
    const sheet = shaderQuad(ctx, {
      fragment,
      uniforms: {
        face, size, runeSize, tracking, center, echo, emphasis, shadow, italic,
        runes: { value: runes.texture },
        offset: { value: num(params.offset, 6) / 6 },
        ink: { value: linearColor(ctx, params.ink, '#EC17F5') },
        solidBackdrop: { value: bool(params.solidBackdrop, false) },
        backdropColor: { value: linearColor(ctx, params.backdropColor, '#0B0C0A') },
      },
    });
    return {
      duration: clock.duration,
      cutTime: null,
      update(t) {
        const { visible, f, frame } = clock.sample(t);
        const state = sample(f, Math.round(frame));
        const line = state.second ? second : first;
        const style = state.second ? accent : font;
        sheet.mesh.visible = visible && line.width > 0;
        emphasis.value = state.second;
        shadow.value = style.shadow !== false;
        italic.value = !!style.italic;
        center.value = state.center - 180 + (low ? 99 : 0);
        face.value = line.texture;
        const width = lineWidth(line.width, state.width, state.second ? 82 : 130);
        const { shift, trim } = trackingAt(f, state.second);
        const span = Math.max(1, width - trim);
        tracking.value.set(span, shift * span / state.width);
        const height = state.second ? Math.min(38, state.height + .35) : state.height;
        size.value.set(span * line.scaleX, height * line.scaleY);
        const expansion = state.runeWidth / state.width;
        runeSize.value.set(width * expansion * runes.scaleX, state.height * expansion * runes.scaleY);
        echo.value = state.echo;
      },
      dispose() {
        ctx.scene.remove(sheet.mesh);
        sheet.dispose();
        first.texture.dispose();
        second.texture.dispose();
        runes.texture.dispose();
      },
    };
  },
};
export default template;

const fragment = /* glsl */ `
${GLSL_COMPOSITE}
varying vec2 vUv;
uniform vec2 uStage, size, runeSize, tracking;
uniform sampler2D face, runes;
uniform vec3 ink, backdropColor;
uniform float offset, echo, center;
uniform bool solidBackdrop, emphasis, shadow, italic;

float stroke(vec2 p) {
  float x = 2. * p.x / tracking.x;
  p.x -= tracking.y * max(0., 1. - x*x);
  float value = texture2D(face, p / size + .5).r;
  return smoothstep(.27, .72, value);
}

float rune(vec2 p) {
  return smoothstep(.25, .75, texture2D(runes, p / runeSize + .5).r);
}

void main() {
  vec2 view = uStage / min(uStage.x / 640., uStage.y / 360.);
  vec2 p = (vUv - .5) * view * vec2(1.,-1.) - vec2(0.,center);
  if (italic) p.x += .22 * p.y;
  vec2 screen = vUv * 2. - 1.;
  float shade = 1. + .09 * screen.y - .61 * smoothstep(.95,1.45,length(screen));
  vec4 layer = solidBackdrop ? vec4(backdropColor * shade, 1.) : vec4(0.);
  vec3 color = emphasis ? ink : vec3(.98);
  if (shadow) {
    float haze = texture2D(face, p / size + .5).g;
    float glow = haze * (emphasis ? .123 : .087);
    if (!solidBackdrop) glow = max(0., 1.055 * pow(glow + .003, .416667) - .095);
    layer = over(pm(color, glow), layer);
  }
  if (emphasis && echo > .0 && offset > .0) {
    vec2 q = p + vec2(0., 1.5 * offset);
    float body = rune(q);
    float edge = abs(body - rune(q + vec2(1.2, 1.2))) + abs(body - rune(q - vec2(1.2, 1.2)));
    float strength = echo * min(offset, 1.5);
    // 透明叠加的轮廓在显示色空间里与深底混合，实底则在线性空间合成。
    vec2 weight = solidBackdrop ? vec2(.012, .056) : vec2(.054, .21);
    layer = over(pm(ink, dot(weight, vec2(body, min(1., edge))) * strength), layer);
  }
  if (shadow) layer = over(pm(vec3(0.), .46 * stroke(p - vec2(1.5,3.))), layer);
  float coverage = stroke(p);
  if (emphasis) {
    float rim = 1. - min(stroke(p + vec2(.92)), stroke(p - vec2(.92)));
    color = mix(ink, vec3(1.), rim * .15);
  } else {
    vec2 delta = vec2(offset * 1.5, 0.);
    layer = over(pm(vec3(.006,.4,.55), .55 * stroke(p + delta)), layer);
    layer = over(pm(vec3(.5,.005,.022), .55 * stroke(p - delta)), layer);
  }
  layer = over(pm(color, coverage), layer);
  gl_FragColor = straight(layer);
  #include <colorspace_fragment>
}`;
