import type { FontStyle, SetupContext } from '@allay/template-sdk';
import { rgbOf } from '../../_lib/src/gui-kit';
import { projectFace, secondScale, shineX } from './layout';

// 自绘方笔字的横画和竖画，共用十行底线。更换字体或开启字形样式后由 SDK 排字。
const BRUSH: Record<string, readonly string[]> = {
  最: ['.........','.#######.','.#.....#.','.#######.','.#.....#.','#########','.#..#...#','.####.#.#','.#..#.##.','######..#'],
  高: ['....#....','....#....','#########','..#...#..','..#####..','.........','#########','#.#...#.#','#.#####.#','#......##'],
  の: ['.........','.........','...####..','..#.#..#.','.#..#...#','#...#...#','#...#...#','#..#....#','.#.#...#.','..#..##..'],
  店: ['.....#...','.....#...','.########','.#...#...','.#...####','.#...#...','.#.######','#..#....#','#..#....#','...######'],
};

export function brushRows(text: string, font: FontStyle) {
  if (font.family !== 'embedded:default' || font.bold || font.italic || font.underline || font.strikethrough || font.outline) return;
  return BRUSH[text];
}

function glyph(ctx: SetupContext, text: string, font: FontStyle) {
  const rows = brushRows(text, font);
  if (rows) return { w: 9, h: 10, ink: (x: number, y: number) => rows[y]?.[x] === '#' };
  const bmp = ctx.text.rasterize({ text, size: 2, cells: 2, font: { ...font, shadow: false } });
  let l = bmp.width, r = -1, t = bmp.height, b = -1;
  for (let y = 0; y < bmp.height; y++) for (let x = 0; x < bmp.width; x++) {
    if (!bmp.data[y * bmp.width + x]) continue;
    l = Math.min(l, x); r = Math.max(r, x); t = Math.min(t, y); b = Math.max(b, y);
  }
  return { w: r < 0 ? 6 : r - l + 1, h: b < 0 ? 0 : b - t + 1,
    ink: (x: number, y: number) => bmp.data[(y + t) * bmp.width + x + l] === 1 };
}

// 顶点保留前后两层深度。沿每行笔画的投影外缘扩张黑边，缩小字面时保持黑边的舞台宽度。
const VERTEX = /* glsl */ `
attribute vec2 rim;
attribute float delayed;
uniform float uSecond, uScale, uCenter;
varying vec2 vFace;
varying float vDepth;
void main() {
  vec2 p = position.xy;
  vec2 anchor = vec2(uCenter, -39.5);
  p = anchor + (p - anchor) * mix(1., uSecond, delayed);
  vFace = p;
  vDepth = position.z;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p * uScale + rim, position.z, 1.);
}`;
const FRAGMENT = /* glsl */ `
varying vec2 vFace;
varying float vDepth;
uniform vec3 uTop, uBottom, uSide;
uniform float uShine;
void main() {
  float y = -vFace.y;
  vec3 col = vec3(0.);
  if (vDepth > -.001) {
    float t = clamp((y + 39.5) / 79., 0., 1.);
    t += .025 * sin(3.14159265 * t);
    col = pow(mix(pow(uTop,vec3(.45455)),pow(uBottom,vec3(.45455)),t),vec3(2.2));
    float band = abs(vFace.x + .75 * y - uShine);
    float flash = .56 * (1. - smoothstep(31., 42., band));
    col = pow(mix(sqrt(col),vec3(1.),flash),vec3(2.));
  } else if (vDepth > -1.5) {
    float intensity = clamp((70. - y) / 81., .12, .96);
    vec3 paint = 1.055 * pow(max(uSide, vec3(0.)), vec3(1./2.4)) - .055;
    vec3 shade = max(paint, vec3(0.)) * intensity;
    col = mix(shade / 12.92, pow((shade + .055) / 1.055, vec3(2.4)), step(vec3(.04045), shade));
  }
  gl_FragColor = vec4(col, 1.);
}`;

type Point = [number, number, number];
export function letters(ctx: SetupContext, text: string, font: FontStyle, drop: number) {
  const { THREE: T, params } = ctx;
  const chars = new Intl.Segmenter('ja', { granularity: 'grapheme' }).segment(text);
  const glyphs = Array.from(chars, ({ segment }) => glyph(ctx, segment, font));
  const lines = Math.max(1, ...glyphs.map(g => g.h));
  const spacing = Math.max(0.4, lines * .04);
  const cols = glyphs.reduce((n, g) => n + g.w + spacing, 0) - spacing;
  const dx = 340.2 / Math.max(1, cols), dy = 78.6 / lines;
  const positions: number[] = [], delayed: number[] = [], offsets: number[] = [], indices: number[] = [];
  let cursor = -170.1, second = 0, delay = 0;
  function vertex(p: Point, ox = 0, oy = 0) {
    positions.push(...p); offsets.push(ox, oy); delayed.push(delay);
    return delayed.length - 1;
  }
  function quad(a: Point, b: Point, c: Point, d: Point) {
    const i = vertex(a); vertex(b); vertex(c); vertex(d);
    indices.push(i,i+1,i+2,i,i+2,i+3);
  }
  function border(path: Point[]) {
    // 顺时针凸多边形各顶点之间用短圆弧接合。对每一条连续横画只建一个轮廓。
    const first = delayed.length;
    for (let i = 0; i < path.length; i++) {
      const [x,y] = path[i]!;
      const prev = path[(i + path.length - 1) % path.length]!, next = path[(i + 1) % path.length]!;
      const a = Math.atan2(x - prev[0], prev[1] - y);
      let b = Math.atan2(next[0] - x, y - next[1]);
      if (b > a + 1e-6) b -= 2 * Math.PI;
      const steps = Math.max(1, Math.ceil((a - b) * 3));
      for (let j = 0; j <= steps; j++) {
        const angle = a + (b - a) * j / steps;
        const id = vertex([x, y, -2], 5.4 * Math.cos(angle), 5.4 * Math.sin(angle));
        if (id > first + 1) indices.push(first, id - 1, id);
      }
    }
  }
  function front(x: number, y: number): Point {
    const face = projectFace(x, y);
    return [face.x, face.y, 0];
  }
  function rear(point: Point): Point {
    const [x,y] = point;
    const contraction = drop * .00395;
    return [x * (1 - contraction), y - drop - (y + 39.5) * contraction, -1];
  }
  for (const [index, g] of glyphs.entries()) {
    delay = index === 1 && glyphs.length > 2 ? 1 : 0;
    if (delay) second = cursor + g.w * dx / 2;
    for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w;) {
      if (!g.ink(x, y)) { x++; continue; }
      // 相接笔画稍有重叠，同一字内相邻行不能露出背层。
      const bleed = Math.min(.4, dx * .05);
      const left = cursor + x * dx - bleed;
      do { x++; } while (x < g.w && g.ink(x, y));
      const right = cursor + x * dx + bleed, top = (g.h - y) * dy - 39.3;
      const overlap = Math.min(.17, dy * .025);
      const a = front(left,top+overlap), b = front(right,top+overlap);
      const c = front(right,top-dy-overlap), d = front(left,top-dy-overlap);
      const aa = rear(a), bb = rear(b), cc = rear(c), dd = rear(d);
      quad(a,b,c,d); quad(aa,bb,cc,dd);
      quad(a,d,dd,aa); quad(b,c,cc,bb); quad(c,d,dd,cc);
      border([a,b,...(right > 0 ? [c] : []),cc,dd,...(left < 0 ? [d] : [])]);
    }
    cursor += (g.w + spacing) * dx;
  }
  const geo = new T.BufferGeometry();
  geo.setAttribute('position',new T.BufferAttribute(new Float32Array(positions),3));
  geo.setAttribute('rim',new T.BufferAttribute(new Float32Array(offsets),2));
  geo.setAttribute('delayed',new T.BufferAttribute(new Float32Array(delayed),1));
  geo.setIndex(indices);
  const uniforms = {
    uTop: { value: new T.Color(rgbOf(params.headlineTop,'#F68CFC')) },
    uBottom: { value: new T.Color(rgbOf(params.headlineBottom,'#ED0BF4')) },
    uSide: { value: new T.Color(rgbOf(params.headlineSide,'#922896')) },
    uSecond: { value: 1 }, uCenter: { value: second }, uScale: { value: 1 }, uShine: { value: 0 },
  };
  const material = new T.ShaderMaterial({ uniforms, vertexShader: VERTEX, fragmentShader: FRAGMENT, side: T.DoubleSide });
  const mesh = new T.Mesh(geo, material);
  mesh.visible = indices.length > 0;
  return {
    mesh,
    update(f: number, scale: number) {
      uniforms.uSecond.value = secondScale(f);
      uniforms.uScale.value = scale;
      uniforms.uShine.value = shineX(f);
    },
    dispose() { geo.dispose(); material.dispose(); },
  };
}
