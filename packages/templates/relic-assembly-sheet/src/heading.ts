import type { FontStyle, SetupContext, TextBitmap } from '@allay/template-sdk';
import { GOLD_HEIGHT, headingAt } from './heading-motion';

// 小标题和大标题共用的窄体粗字，字高十格。每段为矩形的左、上、宽、高。
// 仅用于默认样式。用户选了其他字体或整行有未覆盖的字时，保留宿主整行的字体风格。
type Stroke = [number, number, number, number];
const strokes: Record<string, [number, ...Stroke[]]> = {
  C: [6, [0,0,3,10], [0,0,6,2], [0,8,6,2]],
  U: [7, [0,0,3,10], [4,0,3,10], [0,8,7,2]],
  S: [7, [0,0,7,2], [0,0,3,6], [0,4,7,2], [4,4,3,6], [0,8,7,2]],
  T: [7, [0,0,7,2], [2,0,3,10]],
  O: [7, [0,0,3,10], [4,0,3,10], [0,0,7,2], [0,8,7,2]],
  M: [10, [0,0,3,10], [7,0,3,10], [3,2,1,4], [6,2,1,4], [4,4,2,4]],
  E: [7, [0,0,3,10], [0,0,7,2], [0,4,6,2], [0,8,7,2]],
  X: [7, [0,0,3,4], [4,0,3,4], [2,3,3,4], [0,5,3,5], [4,5,3,5]],
  R: [6, [0,0,3,10], [0,0,6,2], [4,0,2,6], [0,4,6,2], [3,6,2,2], [4,8,2,2]],
  L: [6, [0,0,3,10], [0,8,6,2]],
  I: [7, [0,0,7,2], [2,0,3,10], [0,8,7,2]],
};

function block(char: string) {
  const [width, ...rects] = strokes[char]!;
  const data = new Uint8Array(width * 10);
  for (const [x, y, w, h] of rects) {
    for (let j = y; j < y + h; j++) data.fill(1, j * width + x, j * width + x + w);
  }
  return { width, height: 10, data };
}

// 内凹拐角和横竖笔相交处的亮度取决于附近有多少空白。分两次一维卷积，
// 得到周围的墨迹覆盖率。只用它计算斜面颜色，字腔和轮廓仍用原始点阵。
function kernel(sigma: number) {
  const radius = Math.ceil(3 * sigma);
  const weights = Array.from({ length: 2 * radius + 1 }, (_, i) => Math.exp(-.5 * ((i - radius) / sigma) ** 2));
  const total = weights.reduce((sum, v) => sum + v, 0);
  return weights.map(v => v / total);
}
const sigmaX = 2.08, sigmaY = 2.58;
const across = kernel(sigmaX), down = kernel(sigmaY);
// 空白比例每增加 4%，取一次黄光和白光的线性混色权重。
const yellow = [0, .09, .30, .45, .65, .75, .79, .89, .91, .94];
const white = [0, .026, .09, .146, .24, .304, .34, .45, .51, .60, .62, .68, .78, .84, .90, .94, 1];
function profile(weights: number[], blank: number) {
  const t = Math.max(0, 25 * blank);
  const i = Math.floor(t);
  if (i >= weights.length - 1) return Math.round(255 * weights[weights.length - 1]!);
  return Math.round(255 * (weights[i]! + (weights[i + 1]! - weights[i]!) * (t - i)));
}
function bevelMap(THREE: SetupContext['THREE'], bmp: TextBitmap) {
  const w = bmp.width * 4, h = bmp.height * 4;
  const data = new Uint8Array(w * h * 4);
  // 同一格内四条横线的输入相同，只算一次。
  const rows = new Float32Array(w * bmp.height);
  // 分别累加左右和上下的带符号权重，直笔两侧相消，拐角保留斜向受光。
  const slope = new Float32Array(rows.length);
  for (let y = 0; y < bmp.height; y++) for (let x = 0; x < w; x++) {
    let sum = 0, dx = 0;
    for (let i = 0; i < across.length; i++) {
      const u = x + i - (across.length - 1) / 2;
      if (u >= 0 && u < w && bmp.data[y * bmp.width + (u >> 2)]) {
        sum += across[i]!;
        dx += across[i]! * (u - x) / sigmaX;
      }
    }
    rows[y * w + x] = sum;
    slope[y * w + x] = dx;
  }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (!bmp.data[(y >> 2) * bmp.width + (x >> 2)]) continue;
    let sum = 0, diagonal = 0;
    for (let j = 0; j < down.length; j++) {
      const v = y + j - (down.length - 1) / 2;
      if (v >= 0 && v < h) {
        const i = (v >> 2) * w + x;
        sum += down[j]! * rows[i]!;
        diagonal += down[j]! * (v - y) / sigmaY * slope[i]!;
      }
    }
    const k = (y * w + x) * 4;
    const light = 1 - sum - .68 * diagonal;
    data[k] = profile(yellow, light);
    data[k + 1] = profile(white, light);
    data[k + 3] = 255;
  }
  const texture = new THREE.DataTexture(data, w, h, THREE.RGBAFormat);
  texture.minFilter = texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

const shadowOpacity = .39;
const vertex = /* glsl */ `
varying vec2 q;
void main() {
  // 四周留出覆盖率过渡区，笔画本身的坐标不变。
  q = (vec2(uv.x, 1. - uv.y) - .5) * 1.12 + .5;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position.xy * 1.12, position.z, 1.);
}`;
const fragment = /* glsl */ `
varying vec2 q;
uniform sampler2D shape;
uniform vec3 face, rim, side;
uniform float opacity, faceHeight, depthOffset, shadowOffset;
uniform vec2 lightAxis;
// 字面和背层在同一像素内可能同时覆盖，按前后次序合成，不能让背层盖过浅色边缘。
float coverage(vec2 uv, float ink, vec2 span, float texel) {
  vec2 bounds = min(uv, 1. - uv) * span;
  float d = min(min(bounds.x, bounds.y), (ink - .5) * texel);
  return clamp(.5 + d, 0., 1.);
}
void main() {
  vec2 uv = vec2(q.x, q.y * (faceHeight + shadowOffset) / faceHeight);
  vec2 span = 1. / max(fwidth(uv), vec2(.00001));
  vec2 size = span / vec2(textureSize(shape, 0));
  float texel = max(1., min(size.x, size.y));
  vec2 base = uv - vec2(0., depthOffset / faceHeight);
  vec2 shadowUv = uv - vec2(0., shadowOffset / faceHeight);
  vec4 t = texture2D(shape, uv);
  float body = pow(coverage(uv, t.a, span, texel), 1.45);
  float backInk = texture2D(shape, base).a;
  float back = (1. - body) * pow(coverage(base, backInk, span, texel), 1.45);
  // 金字背层下方约 15 像素处投影变淡，第 19 像素处消失。每个样点单独判界，
  // 防止纹理寻址把最后一行笔画复制到字框外。采样间距用字面高度换算成 UV。
  float shadowInk = 0.;
  for (int i = -2; i <= 2; i++) {
    vec2 sampleUv = shadowUv + vec2(0., float(i) * 2. / faceHeight);
    shadowInk += coverage(sampleUv, texture2D(shape, sampleUv).a, span, texel);
  }
  float shadow = (1. - body - back) * shadowInk * (${shadowOpacity} / 5.);
  float a = body + back + shadow;
  if (a < .001) discard;
  vec3 bevel = t.rrg / max(t.a, .001);
  // 灯心偏左，字行两端的斜面更偏金色。白字的两种混色相同。
  float x = lightAxis.x + lightAxis.y * (uv.x - .5);
  float light = .07 - .28 * x * x;
  float edge = 1. - coverage(uv, t.a, span, texel);
  bevel.g = clamp(bevel.g * (1. + .61 * light) * (1. - .209 * edge), 0., 1.);
  bevel.b *= max(0., 1. + light) * (1. - .55 * edge);
  vec3 color = body * mix(face, rim, bevel) + back * side;
  gl_FragColor = vec4(color / a, opacity * a);
  #include <colorspace_fragment>
}`;

export function heading(ctx: SetupContext, text: string, font: FontStyle, small: boolean, color: string) {
  const { THREE } = ctx;
  const chars = Array.from(new Intl.Segmenter('en', { granularity: 'grapheme' }).segment(text), g => g.segment);
  // rasterize 只提供正文墨迹，斜体、下划线、描边和字体阴影需要由宿主画完整字层。
  const styled = font.italic || font.underline || font.outline || font.shadow;
  const custom = font.family === 'embedded:default' && !styled && !font.bold && !font.strikethrough
    && chars.every(c => c === ' ' || strokes[c]);
  // 以笔画交界处定位，三个 T 的横笔宽度均约 53.4，金字每格宽 7.63。
  const measured = custom && text === (small ? 'RELICS' : 'CUSTOM TEXT');
  const height = small ? 52 : GOLD_HEIGHT;
  // 第 44 帧金字还只有半高，背层下沿已比字面低约 23 像素。两层落差不随字面缩放。
  const depthOffset = small ? 15 : 23;
  const shadowOffset = small ? 25 : 38;
  const gap = small ? 7.5 : 13;
  const face = new THREE.Color(color);
  const side = new THREE.Color(color);
  const rim = new THREE.Color('#FFFFFF');
  if (!small) {
    face.g *= .796;
    face.b = Math.min(1, face.b * 1.25);
    rim.lerp(face, .30);
    rim.g += (1 - rim.g) * face.r;
    side.r *= .13;
    side.g *= .107;
    side.b *= .275;
    face.setRGB(face.r * .98, face.g * .995, face.b * .982);
    rim.r *= .995;
    side.r *= .98;
    side.g *= 1.017;
  } else {
    // 白字下沿向下 4–11 像素的背层中位色约为 (105, 102, 101)。
    side.r *= .141;
    side.g *= .133;
    side.b *= .13;
  }
  const root = new THREE.Group();
  let cursor = 0;
  function makeGlyph(char: string) {
    if (styled) {
      const draw = (tint: string, style: FontStyle) => ctx.text.create({
        text: char, size: height / 8, align: 'center', color: tint, font: style,
      });
      const plain = { ...font, shadow: false, outline: null };
      const front = draw(color, font), back = draw('#' + side.getHexString(), plain), shadow = draw('#000000', plain);
      const mesh = new THREE.Group();
      mesh.add(shadow.object, back.object, front.object);
      return {
        mesh, width: front.width, down: 0,
        pose(scale: number, fit: number, alpha: number) {
          for (const layer of [front, back, shadow]) layer.object.scale.set(fit * scale, scale, 1);
          back.object.position.set(0, -depthOffset, -1);
          shadow.object.position.set(0, -shadowOffset, -2);
          front.setOpacity(alpha);
          back.setOpacity(alpha);
          shadow.setOpacity(alpha * shadowOpacity);
        },
        // 宿主创建的文字由引擎随场景释放。
        dispose: undefined,
      };
    }
    const bmp = custom ? block(char) : ctx.text.rasterize({ text: char, size: height / 8, cells: 2, align: 'left', font });
    if (!bmp.width || !bmp.height) return null;
    const width = measured && small ? (root.children.length < 3 ? 30 : 35)
      : bmp.width * (custom ? (small ? 5 : 7.63) : height / bmp.height);
    const shape = bevelMap(THREE, bmp);
    const opacity = { value: 0 };
    const faceHeight = { value: height };
    const lightAxis = new THREE.Vector2();
    const geometry = new THREE.PlaneGeometry(width, height + shadowOffset);
    const material = new THREE.ShaderMaterial({
      uniforms: {
        shape: { value: shape }, opacity, face: { value: face }, rim: { value: rim }, side: { value: side },
        faceHeight, lightAxis: { value: lightAxis }, depthOffset: { value: depthOffset }, shadowOffset: { value: shadowOffset },
      },
      vertexShader: vertex, fragmentShader: fragment, transparent: true, depthWrite: false,
    });
    const mesh = new THREE.Mesh(geometry, material);
    return {
      mesh, width, down: shadowOffset / 2,
      pose(scale: number, fit: number, alpha: number, dx: number) {
        lightAxis.set((dx + 38) / 350, width * fit * scale / 350);
        opacity.value = alpha;
        faceHeight.value = height * scale;
        mesh.scale.set(fit * scale, (faceHeight.value + shadowOffset) / (height + shadowOffset), 1);
      },
      dispose() {
        geometry.dispose();
        material.dispose();
        shape.dispose();
      },
    };
  }
  const glyphs = chars.flatMap(char => {
    if (char === ' ') {
      cursor += small ? 13 : 18;
      return [];
    }
    const glyph = makeGlyph(char);
    if (!glyph) return [];
    root.add(glyph.mesh);
    const x = cursor + glyph.width / 2;
    cursor += glyph.width + gap;
    return [{ x, glyph }];
  });
  const width = Math.max(1, cursor - gap);
  const fit = measured ? 1 : Math.min(1, (small ? 240 : 678) / width);
  return {
    root,
    update(f: number) {
      glyphs.forEach(({ x, glyph }, i) => {
        const { mesh, down } = glyph;
        const p = headingAt(f, i, glyphs.length, small);
        mesh.visible = p.alpha > 0;
        const dx = measured ? p.cx - 960 + p.x : (x - width / 2 + p.x) * fit;
        glyph.pose(p.scale, fit, p.alpha, dx);
        mesh.rotation.z = p.angle;
        // 旋转中心在字面中央，平面向下延伸到投影末端。
        const dy = measured ? p.cy - (small ? 104 : 204) + p.y : p.y;
        mesh.position.set(dx + down * Math.sin(p.angle), -dy - down * Math.cos(p.angle), 0);
      });
    },
    dispose() {
      for (const { glyph } of glyphs) glyph.dispose?.();
    },
  };
}
