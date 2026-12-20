import type { FontStyle, SetupContext, TemplateModule } from '@allay/template-sdk';
import { countLabel } from '../../_lib/src/count-label';
import { frameTime } from '../../_lib/src/digit-slots';
import { fontOf, num, str, textAtScale } from '../../_lib/src/gui-kit';
import { refDurations, refFrameAt, timeAtRef } from '../../_lib/src/ref-track';
import { overlayWindows } from '../../_lib/src/timing';
import { amountAt, crashAt, SEG, stockAt } from './layout';

// 同行共享墨迹框，保留 1 的左右留白和负号相对数字的基线。
function amountAtlas(ctx: SetupContext, font: FontStyle) {
  const { THREE } = ctx;
  const glyphs = Array.from('0123456789-$', (text) =>
    ctx.text.rasterize({ text, font, size: 10, cells: 2 }),
  );
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = 0;
  let y1 = 0;
  for (const glyph of glyphs) {
    glyph.data.forEach((ink, i) => {
      if (!ink) return;
      const x = i % glyph.width;
      const y = Math.floor(i / glyph.width);
      x0 = Math.min(x0, x);
      y0 = Math.min(y0, y);
      x1 = Math.max(x1, x + 1);
      y1 = Math.max(y1, y + 1);
    });
  }
  const width = Math.max(1, x1 - x0);
  const height = Math.max(1, y1 - y0);
  const pixels = new Uint8Array(width * height * glyphs.length * 4);
  glyphs.forEach((glyph, index) => {
    glyph.data.forEach((ink, i) => {
      if (!ink) return;
      const x = i % glyph.width - x0;
      const y = Math.floor(i / glyph.width) - y0;
      pixels[4 * ((y * glyphs.length + index) * width + x)] = 255;
    });
  });
  const atlas = new THREE.DataTexture(pixels, width * glyphs.length, height, THREE.RGBAFormat);
  atlas.minFilter = atlas.magFilter = THREE.NearestFilter;
  atlas.needsUpdate = true;
  return atlas;
}

const graph = `varying vec2 p;
uniform float edge, opacity, stock, cursorY, wash, halo;
uniform vec4 heights;
uniform vec3 stroke;

// 金额先按原片字高投影，再沿右下方向挤出。每一位独立倾斜，标题仍为水平基线。
uniform sampler2D atlas;
uniform bool amountShadow;
uniform float digits[7], count, pitch, frame;
uniform vec3 face;
float glyph(vec2 pixel) {
  float slot = floor(pixel.x);
  if (slot < 0. || slot >= count) return 0.;
  float id = digits[int(slot)];
  vec2 q = vec2(fract(pixel.x), pixel.y) - 0.5;
  float phase = slot * 2.76 + sin(1.48 * slot + frame * 0.157) * 3.8;
  float angle = 0.035 * sin(phase);
  q = mat2(1., -angle, angle, 1.) * q;
  q.x += 0.011 * cos(frame * 0.29 + slot * 4.7);
  q.y += 0.009 * sin(frame * 0.32 + slot * 1.7);
  q.x /= 0.924;
  if (id == 10.) q.y *= 0.84;
  q += 0.5;
  if (min(q.x, q.y) < 0. || max(q.x, q.y) >= 1.) return 0.;
  return texture2D(atlas, vec2((id + q.x) / 12., q.y)).r;
}
vec3 amount(vec3 base) {
  float height = pitch * 1.063;
  vec2 center = vec2(320.5, 219. - pitch * 0.06 - height * 0.5);
  vec2 local = p - center;
  vec2 gap = max(abs(local) - vec2((count - 1.) * pitch * 0.5, 1.), 0.);
  float glow = exp(-dot(gap, gap) / (pitch * pitch * 0.95));
  base += max(face - vec3(64.), vec3(0.)) * glow * .36;
  base.gb *= 1. - .13 * glow * wash;
  vec2 uv = local / vec2(pitch, height) + vec2(count * 0.5, 0.5);
  if (uv.x < -0.04 || uv.x > count + 0.16 || abs(uv.y - 0.5) > 0.68) return base;
  vec2 offset = vec2(0.088, 0.094);
  float side = amountShadow ? max(max(glyph(uv - offset * .33), glyph(uv - offset * .67)), glyph(uv - offset)) : 0.;
  float blur = (0.46 + 0.9 * pow(abs(sin(uv.x * 2.2 + frame * 0.097)), 8.)) / pitch;
  vec2 stepUV = vec2(blur, blur * 0.77);
  float cover = (glyph(uv + stepUV) + glyph(uv - stepUV)
    + glyph(uv + vec2(stepUV.x, -stepUV.y)) + glyph(uv + vec2(-stepUV.x, stepUV.y))) * 0.25;
  // 在已有字形上扩少许墨迹，缓解高反差字面出现的针孔，保留数字内孔。
  cover = max(cover, .86 * glyph(uv));
  vec3 ink = face * mix(0.76, 1., smoothstep(0., 1.4, uv.x));
  return mix(mix(base, ink * 0.78, side), ink, cover);
}

// 线头在每段的切线方向截平，转角由相邻两段共同构成。
float segment(vec2 a, vec2 b) {
  vec2 v = b - a;
  float u = dot(p - a, v) / dot(v, v);
  float normal = length(p - a - v * clamp(u, 0., 1.)) - 3.56;
  if (edge >= b.x) return normal;
  return max(normal, (u - (edge - a.x) / v.x) * length(v));
}
float chart() {
  float d = 1000.;
  if (stock > 0.5) {
    for (int i = 0; i < 3; i++) {
      float x = 50. + 180. * float(i);
      if (edge >= x) d = min(d, segment(vec2(x, 296. - 232. * heights[i]), vec2(x + 180., 296. - 232. * heights[i + 1])));
    }
  } else {
    vec2 line[8];
    line[0] = vec2(-4.,57.);
    line[1] = vec2(124.4,55.95);
    line[2] = vec2(191.7,141.55);
    line[3] = vec2(240.,129.4);
    line[4] = vec2(299.,161.25);
    line[5] = vec2(368.,116.);
    line[6] = vec2(497.,247.3);
    line[7] = vec2(645.,336.2);
    for (int i = 0; i < 7; i++) {
      if (edge >= line[i].x) d = min(d, segment(line[i], line[i+1]));
    }
  }
  return d;
}

vec3 background() {
  // 柔焦底纹的横向明暗带和较宽的纵向起伏，叠加独立的细网格。
  float y = clamp(p.y, 0., 360.);
  float h = y / 360.;
  float band = 2.9 * cos(0.268 * y + 0.43 * sin(p.x * 0.071));
  float mottling = 2.8 * sin(0.027 * p.x - 0.47) + 2.1 * sin(0.084 * p.x + y * 0.107);
  float grey = 44. + 8. * exp(-pow(abs(y - 119.) / 54., 2.))
    - 4. * exp(-pow(abs(y - 290.) / 44., 2.)) + 6. * smoothstep(310., 340., y) + band + mottling;
  vec2 grid = abs(mod(p - vec2(320.15, 180.16) + vec2(37.75, 21.25), vec2(75.5, 42.5)) - vec2(37.75, 21.25));
  float stripe = 1. - smoothstep(0.08, 1.24, min(grid.x, grid.y));
  vec3 base = vec3(grey + 73. * stripe);
  float deep = wash * smoothstep(0.16, 1.05, h);
  base.gb *= 1. - vec2(0.88 - 0.29 * stripe) * deep;
  return base;
}
void main() {
  float d = chart();
  vec3 color = background();
  float glow = exp(-pow(max(0., d) / 37., 1.65));
  float strength = max(0., max(stroke.r, stroke.g) - 135.);
  float falloff = stock > .5 ? (stroke.g > stroke.r ? .22 : .52) : halo;
  vec3 spill = stroke.g > stroke.r ? vec3(14., 177., 1.) : vec3(stroke.r - 81., -27., -25.);
  color += spill * falloff * strength / 95. * glow;
  color = mix(color, stroke, 1. - smoothstep(-0.65, 0.65, d));
  if (stock > 0.5) {
    if (abs(p.y - 296.) < 0.65 && d > 4.) color = vec3(178.);
    if (length(p - vec2(edge, cursorY)) < 6.) color = vec3(255.);
  } else {
    color = amount(color);
  }
  vec3 srgb = clamp(color / 255., 0., 1.);
  vec3 linearRGB = mix(srgb / 12.92, pow((srgb + 0.055) / 1.055, vec3(2.4)), step(0.04045, srgb));
  gl_FragColor = vec4(linearRGB, opacity);
  #include <colorspace_fragment>
}`;

const template: TemplateModule = {
  async setup(ctx) {
    const { params, THREE, stage, scene } = ctx;
    const d = refDurations(SEG);
    const win = overlayWindows(stage.fps, num(params.inDuration, d.inDuration), num(params.hold, d.hold), num(params.outDuration, d.outDuration));
    const stock = params.stock === true;
    const loss = num(params.loss, 15122);
    const values = [num(params.open, 70), num(params.peak, 92), num(params.trough, 24), num(params.close, 38)] as const;
    const series = stockAt(0, values);
    const font = fontOf(params.font);
    const labelFont = fontOf(stock ? params.stockLabelFont : params.labelFont);
    const root = new THREE.Group();
    const unit = Math.min(stage.width / 640, stage.height / 360);
    root.scale.setScalar(unit);
    scene.add(root);

    // 金额图集只取正文墨迹，右下投影由材质绘制。库存模式直接用文字对象。
    const atlas = stock ? null : amountAtlas(ctx, font);
    const digits = new Float32Array(7);
    digits[0] = 10;
    digits[1] = 11;
    const uniforms = {
      cursorY: { value: 0 }, edge: { value: 0 }, opacity: { value: 0 },
      stock: { value: Number(stock) }, heights: { value: new THREE.Vector4(...series.heights) },
      atlas: { value: atlas }, amountShadow: { value: font.shadow ?? true },
      digits: { value: digits }, count: { value: 0 },
      pitch: { value: 0 }, frame: { value: 0 }, wash: { value: 0 }, halo: { value: 0 },
      stroke: { value: new THREE.Vector3() }, face: { value: new THREE.Vector3() },
    };
    const geometry = new THREE.PlaneGeometry(stage.width / unit, stage.height / unit);
    const material = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, uniforms,
      vertexShader: `varying vec2 p;
        void main() {
          p = vec2(position.x + 320., 180. - position.y);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
        }`,
      fragmentShader: graph,
    });
    root.add(new THREE.Mesh(geometry, material));
    const labelCtx: SetupContext = { ...ctx, text: { ...ctx.text, create: opts => textAtScale(ctx, opts, unit) } };
    const caption = (text: string, x: number, y: number, size: number) => {
      if (!text) return null;
      const t = labelCtx.text.create({ text, align: 'center', color: '#FFFFFF', font: labelFont, size });
      t.object.position.set(x, y, 4);
      t.object.scale.setScalar(Math.min(1, 510 / Math.max(1, t.width)));
      root.add(t.object);
      return t;
    };
    const title = caption(str(params.label, ''), 0, 152, 2);
    const zero = stock ? caption('0', -288, -116, 2.4) : null;
    const drop = stock && series.drop > 0 ? caption(`-${series.drop}`, 90, -140 + 232 * series.heights[2]!, 2.4) : null;
    const balance = stock ? countLabel(labelCtx, String(Math.max(...values)).length, font, 4.3, '#FFFFFF') : null;
    if (balance) {
      balance.group.position.set(0, -159, 2);
      root.add(balance.group);
    }
    if (typeof params.sound === 'string') {
      for (const f of stock ? [130] : [3, 9, 13, 35, 40, 45, 58, 63, 106, 114, 161, 166, 183, 188, 207, 279, 285]) {
        ctx.audio.cue(params.sound, timeAtRef(f, win, SEG), { gain: num(params.volume, 0.3) });
      }
    }
    return {
      duration: win.duration, cutTime: null,
      update(t) {
        const f = refFrameAt(t, win, SEG);
        const pose = crashAt(f, loss);
        root.visible = pose.alpha > 0 && Math.min(t, win.duration - t) * stage.fps > 0.5;
        if (!root.visible) return;
        const frame = refFrameAt(frameTime(t, stage.fps), win, SEG);
        uniforms.frame.value = f;
        uniforms.opacity.value = pose.alpha;
        uniforms.wash.value = pose.wash;
        uniforms.halo.value = pose.halo;
        if (stock) {
          const line = stockAt(f, values);
          const segment = Math.min(2, Math.floor(line.edge));
          const fall = values[segment + 1]! < values[segment]!;
          uniforms.stroke.value.set(fall ? 226 : 2, fall ? 39 : 252, fall ? 39 : 65);
          uniforms.edge.value = 50 + 180 * line.edge;
          uniforms.cursorY.value = 296 - 232 * line.height;
          balance?.show(stockAt(frame, values).amount, pose.alpha, 'center');
          zero?.setOpacity(pose.alpha);
          drop?.setOpacity(f >= 130 ? pose.alpha : 0);
        } else {
          const text = String(amountAt(frame, loss));
          for (let i = 0; i < text.length; i++) digits[i + 2] = Number(text[i]);
          uniforms.count.value = text.length + 2;
          uniforms.pitch.value = pose.pitch;
          uniforms.edge.value = pose.edge;
          uniforms.stroke.value.set(pose.stroke[0], pose.stroke[1], pose.stroke[2]);
          uniforms.face.value.set(pose.face[0], pose.face[1], pose.face[2]);
          if (title) {
            const scale = Math.min(pose.pitch / 65.9, 504 / Math.max(1, title.width));
            title.object.position.set(0.267 * pose.pitch, 180 - pose.captionY - scale, 4);
            title.object.scale.setScalar(scale);
          }
        }
        title?.setOpacity(pose.alpha);
      },
      dispose() {
        geometry.dispose();
        material.dispose();
        atlas?.dispose();
      },
    };
  },
};
export default template;
