// 可裁切的位图字：用 ctx.text.rasterize 取一个字的墨，画成一张最近邻采样的小贴图，着色器里：
// 从上到下的渐变色、整体不透明度、世界坐标 y 低于 clipY 的部分不画（字从牌子下沿里升上来，C253 带签物堆；docs/templates/labelled-cache.md）。
// 笔画上下沿那一排字体像素提亮（edgeLight，往白色混），做出参考片那种斜面的感觉。
// 投影另画一份（偏移、深色），同样裁切。
import type { FontStyle, SetupContext } from '@allay/template-sdk';

type Group = InstanceType<SetupContext['THREE']['Group']>;

export interface ClipGlyph {
  /** 原点在字的内容框中心 */
  object: Group;
  /** 内容框（设计单位） */
  width: number;
  height: number;
  setOpacity(a: number): void;
  /** 世界坐标 y 低于它的部分不画 */
  setClipY(y: number): void;
  dispose(): void;
}

const VERTEX = /* glsl */ `
varying vec2 vUv;
varying float vWorldY;
void main() {
  vUv = uv;
  vec4 w = modelMatrix * vec4(position, 1.0);
  vWorldY = w.y;
  gl_Position = projectionMatrix * viewMatrix * w;
}
`;

const FRAGMENT = /* glsl */ `
uniform sampler2D map;
uniform vec3 uTop;
uniform vec3 uBottom;
uniform float uOpacity;
uniform float uClipY;
uniform float uEdge;
uniform float uBevelRows;
uniform float uWideEdge;
varying vec2 vUv;
varying float vWorldY;
void main() {
  if (vWorldY < uClipY) discard;
  vec4 t = texture2D(map, vUv);
  if (t.a < 0.01) discard;
  vec3 c = mix(uBottom, uTop, vUv.y);
  // 贴图 r 通道标出笔画上下沿的像素
  if (uBevelRows > 0.0) {
    // 仅在笔画外缘留一道亮边，细横线中间仍保留正文的饱和色。
    float y = fract(vUv.y * uBevelRows);
    float light = t.g * smoothstep(0.12, 0.97, y) + 0.28 * t.b * (1.0 - smoothstep(0.0, 0.48, y));
    if (uWideEdge > 0.5) {
      // 上沿两排采样格连成一条亮面，竖笔画的中段仍显示原色。
      light = t.g * mix(0.36, 1.0, y) + 0.36 * t.r * y + 0.12 * t.b * (1.0 - y);
    }
    c = mix(c, vec3(1.0), min(1.0, uEdge * light));
  } else {
    c = mix(c, vec3(1.0), uEdge * t.r);
  }
  // 半透明标记只编码外描边，最终输出仍是实色。
  if (t.a < 0.5) c = vec3(0.0);
  gl_FragColor = vec4(c, uOpacity);
  #include <colorspace_fragment>
}
`;

export interface ClipGlyphOptions {
  text: string;
  /** 一个字体像素多少设计单位 */
  size: number;
  font: FontStyle;
  /** 上沿、下沿的颜色（#RRGGBB） */
  top: string;
  bottom: string;
  /** 投影：颜色和偏移（字体像素，向右、向下）；null 不画 */
  shadow: { color: string; offset: number } | null;
  /** 笔画上下沿提亮多少（0–1，往白色混）；默认 0 */
  edgeLight?: number;
  /** 细分笔画上沿的高光，保留笔画内部的颜色 */
  bevel?: boolean;
  /** 斜面延伸到上沿下方第二排采样格 */
  wideEdge?: boolean;
  /** 在字面外增加一格黑色描边，不改变排版宽度。 */
  outline?: boolean;
  /** 每个字体像素的采样格数；不会改变设计字号 */
  cells?: 1 | 2;
  /** 笔画向右、向下各加粗几个字体像素（整数）；默认 0，内容框随之变大 */
  thicken?: number;
  /** 向下加粗几个字体像素；默认和 thicken 相同（字的缺口很窄时设 0，只横向加粗） */
  thickenY?: number;
}

export function clipGlyph(ctx: SetupContext, opts: ClipGlyphOptions): ClipGlyph {
  const { THREE } = ctx;
  const cells = opts.cells ?? 1;
  const bmp = ctx.text.rasterize({ cells, text: opts.text, size: opts.size, align: 'left', font: { ...opts.font, shadow: false } });
  const t = Math.max(0, Math.round(opts.thicken ?? 0));
  const ty = Math.max(0, Math.round(opts.thickenY ?? t));
  const bw = bmp.width, bh = bmp.height;
  const w = Math.max(1, bw + (bw ? t : 0));
  const h = Math.max(1, bh + (bh ? ty : 0));
  // 加粗：一个像素只要左上 t×ty 范围内有墨就算有墨
  const at = (x: number, y: number) => {
    for (let j = 0; j <= ty; j++) for (let i = 0; i <= t; i++) {
      const u = x - i, v = y - j;
      if (u >= 0 && v >= 0 && u < bw && v < bh && bmp.data[v * bw + u]) return 1;
    }
    return 0;
  };
  const pad = opts.outline ? 1 : 0;
  const tw = w + 2 * pad, th = h + 2 * pad;
  const data = new Uint8Array(tw * th * 4);
  for (let y = -pad; y < h + pad; y++) {
    for (let x = -pad; x < w + pad; x++) {
      // 位图第一行是顶部；贴图第 0 行在下面
      const k = ((h - 1 - y + pad) * tw + x + pad) * 4;
      const ink = at(x, y);
      const up = y > 0 ? at(x, y - 1) : 0;
      const down = y < h - 1 ? at(x, y + 1) : 0;
      const edge = opts.bevel && opts.wideEdge ? up && !at(x, y - 2) : !up || !down;
      data[k] = ink && edge ? 255 : 0;
      data[k + 1] = ink && !up ? 255 : 0;
      data[k + 2] = ink && !down ? 255 : 0;
      const border = pad && !ink && (up || down || at(x - 1, y) || at(x + 1, y));
      data[k + 3] = ink ? 255 : border ? 64 : 0;
    }
  }
  const tex = new THREE.DataTexture(data, tw, th, THREE.RGBAFormat);
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.needsUpdate = true;
  const width = w * opts.size / cells;
  const height = h * opts.size / cells;
  const geo = new THREE.PlaneGeometry(tw * opts.size / cells, th * opts.size / cells);
  const object = new THREE.Group();
  const mats: InstanceType<SetupContext['THREE']['ShaderMaterial']>[] = [];
  const make = (top: string, bottom: string, edge: number, dx: number, dy: number, z: number) => {
    const uniforms = {
      map: { value: tex },
      uTop: { value: new THREE.Color(top) },
      uBottom: { value: new THREE.Color(bottom) },
      uOpacity: { value: 1 },
      uClipY: { value: -1e9 },
      uEdge: { value: edge },
      uBevelRows: { value: opts.bevel ? th : 0 },
      uWideEdge: { value: opts.wideEdge ? 1 : 0 },
    };
    const mat = new THREE.ShaderMaterial({ uniforms, vertexShader: VERTEX, fragmentShader: FRAGMENT, transparent: true, depthWrite: false });
    mats.push(mat);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(dx, dy, z);
    object.add(mesh);
  };
  if (opts.shadow) make(opts.shadow.color, opts.shadow.color, 0, opts.shadow.offset * opts.size, -opts.shadow.offset * opts.size, -0.01);
  make(opts.top, opts.bottom, opts.edgeLight ?? 0, 0, 0, 0);
  return {
    object,
    width,
    height,
    setOpacity(a) {
      for (const m of mats) (m.uniforms.uOpacity as { value: number }).value = a;
    },
    setClipY(y) {
      for (const m of mats) (m.uniforms.uClipY as { value: number }).value = y;
    },
    dispose() {
      geo.dispose();
      tex.dispose();
      for (const m of mats) m.dispose();
    },
  };
}
