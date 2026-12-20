import type { FontStyle, SetupContext } from '@allay/template-sdk';

// 五行厚笔展示体，横竖笔分别留一格与两格。普通字体、非拉丁字和自定义样式走公开字形。
const BLOCK: Record<string, string> = {
  A: '11111/11011/11111/11011/11011', B: '11110/11011/11110/11011/11110',
  C: '1111/1100/1100/1100/1111', D: '11110/11011/11011/11011/11110',
  E: '1111/1100/1110/1100/1111', F: '1111/1100/1110/1100/1100',
  G: '11111/11000/11011/11001/11111', H: '11011/11011/11111/11011/11011',
  I: '11/11/11/11/11', J: '0011/0011/0011/1011/1111',
  K: '11011/11011/11110/11011/11011', L: '1100/1100/1100/1100/1111',
  M: '1100011/1110111/1111111/1101011/1100011', N: '110011/111011/111111/110111/110011',
  O: '11111/11011/11011/11011/11111', P: '11111/11011/11111/11000/11000',
  Q: '111110/110110/110110/111110/000111', R: '11111/11011/11110/11011/11011',
  S: '11111/11000/11111/00011/11111', T: '111111/001100/001100/001100/001100',
  U: '11011/11011/11011/11011/11111', V: '110011/110011/110011/011110/001100',
  W: '1100011/1101011/1111111/1110111/1100011', X: '110011/011110/001100/011110/110011',
  Y: '110011/110011/011110/001100/001100', Z: '11111/00011/01110/11000/11111',
};

export function blockRows(text: string, font: FontStyle) {
  if (font.family !== 'embedded:default' || !font.bold || font.italic || font.underline || font.strikethrough || font.outline) return;
  return BLOCK[text]?.split('/');
}

function glyph(ctx: SetupContext, text: string, font: FontStyle) {
  const rows = blockRows(text, font);
  if (rows) return { width: rows[0]!.length, height: rows.length, ink: (x: number, y: number) => rows[y]?.[x] === '1' };
  const bmp = ctx.text.rasterize({ text, font, size: 2, cells: 2 });
  let left = bmp.width, right = -1, top = bmp.height, bottom = -1;
  for (let y = 0; y < bmp.height; y++) for (let x = 0; x < bmp.width; x++) {
    if (!bmp.data[y * bmp.width + x]) continue;
    left = Math.min(left, x); right = Math.max(right, x);
    top = Math.min(top, y); bottom = Math.max(bottom, y);
  }
  return { width: right < 0 ? 5 : right - left + 1, height: bottom < 0 ? 0 : bottom - top + 1,
    ink: (x: number, y: number) => bmp.data[(y + top) * bmp.width + x + left] === 1 };
}

type Point = [number, number, number];
type Row = 'main' | 'split' | 'motto';

export function surface(x: number, y: number, row: Row, back: boolean): Point {
  // y 以字面中线为原点，向上为正。主标后缘向下收，副标后缘越过字顶向后接主标。
  if (row === 'motto') {
    const projected = x * (1 + y * .003);
    return back ? [projected * 1.11, y + 37, -1] : [projected, y, 0];
  }
  const projected = x * (1 - y * .00102);
  return back ? [projected * .925, y - (row === 'main' ? 22 : 10), -1] : [projected, y, 0];
}

interface Paint { top: string; bottom: string; side: string }
export function signLine(ctx: SetupContext, text: string, font: FontStyle, row: Row, paint: Paint) {
  const { THREE: T } = ctx;
  const group = new T.Group();
  const gold = row === 'motto';
  const width = gold ? 150 : 299;
  const height = gold ? 40 : row === 'split' ? 39 : 63;
  const bevel = row === 'split' ? 3 : 5;
  const chars = new Intl.Segmenter('en', { granularity: 'grapheme' }).segment(text);
  const glyphs = Array.from(chars, ({ segment }) => glyph(ctx, segment, font));
  const lines = Math.max(1, ...glyphs.map(g => g.height));
  const gap = lines * .045;
  const step = width / Math.max(1, glyphs.reduce((n, g) => n + g.width + gap, 0) - gap);
  const dy = height / lines;
  const random = ctx.random('sign-' + row + text);
  let cursor = -width / 2;
  const letters = glyphs.map(g => {
    const center = cursor + g.width * step / 2;
    const positions: number[] = [], indices: number[] = [], faces: number[] = [];
    function quad(a: Point, b: Point, c: Point, d: Point, face: number) {
      const first = faces.length;
      for (const p of [a, b, c, d]) {
        positions.push(p[0] - center, p[1], p[2]);
        faces.push(face);
      }
      indices.push(first, first + 1, first + 2, first, first + 2, first + 3);
    }
    for (let y = 0; y < g.height; y++) for (let x = 0; x < g.width;) {
      if (!g.ink(x, y)) { x++; continue; }
      const l = cursor + x * step;
      do { x++; } while (x < g.width && g.ink(x, y));
      const r = cursor + x * step, t = (g.height - y) * dy - height / 2, b = t - dy;
      const rect = (back: boolean) => [
        surface(l, t, row, back), surface(r, t, row, back), surface(r, b, row, back), surface(l, b, row, back),
      ] as const;
      const front = rect(false), rear = rect(true);
      quad(...front, 1);
      quad(...rear, 0);
      // 后层描边连通两端，中间没有扁平的断缝。靠相机一侧的真正侧壁仍参与深度测试。
      for (let j = 0; j < 4; j++) {
        const k = (j + 1) % 4;
        quad(front[j]!, front[k]!, rear[k]!, rear[j]!, 0);
      }
      const outlines = [front, rear].map(corners => {
        const rim = corners.map(([px, py], j): Point =>
          [px + (j === 0 || j === 3 ? -bevel : bevel), py + (j < 2 ? bevel : -bevel), -2]);
        quad(rim[0]!, rim[1]!, rim[2]!, rim[3]!, 0);
        return rim;
      });
      for (let j = 0; j < 4; j++) {
        const k = (j + 1) % 4;
        quad(outlines[0]![j]!, outlines[0]![k]!, outlines[1]![k]!, outlines[1]![j]!, 0);
      }
    }
    cursor += (g.width + gap) * step;
    const geo = new T.BufferGeometry();
    geo.setAttribute('position', new T.BufferAttribute(new Float32Array(positions), 3));
    geo.setAttribute('frontFace', new T.BufferAttribute(new Float32Array(faces), 1));
    geo.setIndex(indices);
    const flare = { value: 0 };
    const material = new T.ShaderMaterial({
      side: T.DoubleSide,
      uniforms: {
        high: { value: new T.Color(paint.top) }, low: { value: new T.Color(paint.bottom) },
        wall: { value: new T.Color(paint.side) }, halfHeight: { value: height / 2 },
        isGold: { value: gold }, salt: { value: random.range(0, 250) }, flare,
      },
      vertexShader: `
        attribute float frontFace;
        varying vec3 vLetter;
        void main() {
          vLetter = vec3(position.xy, frontFace);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
        }`,
      fragmentShader: `
        varying vec3 vLetter;
        uniform vec3 high, low, wall;
        uniform float halfHeight, salt, flare;
        uniform bool isGold;
        void main() {
          float t = .5 - .5 * vLetter.y / halfHeight;
          float ramp = smoothstep(isGold ? .35 : .56, 1., t);
          vec3 face = mix(high, low, ramp);
          vec2 cell = floor(vLetter.xy / 5.);
          float chip = fract(sin(dot(cell, vec2(57., 13.)) + salt) * 1731.);
          if (!isGold) {
            face *= 1. + .22 * smoothstep(.02, .37, t);
            face += vec3(.12, .035, .1) * step(.91, chip);
          }
          vec3 side = wall * (isGold ? mix(.24, 1.22, smoothstep(-.95, .7, t))
                                    : mix(2.15, .94, smoothstep(.36, 1.32, t)));
          vec3 c = mix(side, face, vLetter.z);
          c += flare * vec3(.68, .012, .72) * (1. + .5 * vLetter.z);
          c += flare * vLetter.z * vec3(.12, .43, .13) * smoothstep(.65, .87, t);
          gl_FragColor = vec4(c, 1.);
        }`,
    });
    const object = new T.Mesh(geo, material);
    object.visible = indices.length > 0;
    group.add(object);
    return { object, material, center, flare, ink: indices.length > 0 };
  });
  return { group, letters, dispose() {
    for (const { object, material } of letters) { object.geometry.dispose(); material.dispose(); }
  } };
}
