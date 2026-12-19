import type { FontStyle, SetupContext, TextBitmap } from '@allay/template-sdk';
import type { Node, Stage } from './panel';

type Run = [left: number, right: number];
type Stroke = [left: number, top: number, right: number, bottom: number];

// 由资源栈的常规体提取笔画。只处理五列七行的等宽大写字；缺字、变宽字及导入字体走普通文字对象。
function bands(ink: TextBitmap) {
  let left = ink.width;
  let right = 0;
  const rows: number[][] = [];
  for (let y = 0; y < ink.height; y++) {
    const row: number[] = [];
    for (let x = 0; x < ink.width; x++) {
      if (!ink.data[y * ink.width + x]) continue;
      row.push(x);
      left = Math.min(left, x);
      right = Math.max(right, x + 1);
    }
    if (row.length) rows.push(row);
  }
  if (right - left !== 5 || rows.length !== 7) return null;
  const result: Run[][] = [];
  let previous = '';
  for (const row of rows) {
    const signature = row.join(',');
    if (previous === signature) continue;
    previous = signature;
    const runs: Run[] = [];
    for (const x of row) {
      const last = runs.at(-1);
      if (last && last[1] === x - left) last[1]++;
      else runs.push([x - left, x - left + 1]);
    }
    result.push(runs);
  }
  // 弯折横笔末端若有一行短衬线，收进底横，避免六段墨迹导致整行回退。
  if (result.length === 6 && result[3]!.length === 1 && result[4]!.length === 2 && result[5]!.length === 1) {
    const terminal = result[4]![0]!;
    const bottom = result[5]![0]!;
    if (terminal[0] === 0 && terminal[1] === bottom[0]) {
      bottom[0] = 0;
      result.splice(4, 1);
    }
  }
  return result;
}

// 压缩连续等宽行，横竖笔画各占字高的 1/4。转角的短竖向相邻横笔内搭接，缩小时仍能连成一笔。
export function compactStrokes(ink: TextBitmap): Stroke[] | null {
  const lines = bands(ink);
  if (!lines || lines.length < 2 || lines.length > 5) return null;
  const strokes: Stroke[] = [];
  const fork = lines.length === 4 && lines[0]!.length === 2 && lines[2]!.length === 3;
  const divisions = [[0, 11, 44], [0, 11, 33, 44], [0, 11, 22, 33, 44], [0, 11, 16.5, 27.5, 33, 44]];
  const stops = fork ? [0, 9, 17, 28, 44] : divisions[lines.length - 2]!;
  const starts = [0, 11, 16.5, 24, 33];
  const ends = [0, 11, 20, 27.5, 33, 44];
  for (let i = 0; i < lines.length; i++) {
    for (const [l, r] of lines[i]!) {
      const start = starts[l]!;
      const end = l === 0 && r === 3 ? 33 : ends[r]!;
      let top = stops[i]!;
      let bottom = stops[i + 1]!;
      if (l > 0 && r < 5 && lines.length === 2) top -= 2;
      if (r - l === 1 && (l === 0 || r === 5)) {
        if (i > 0) top -= 2;
        if (i < lines.length - 1) bottom += 3;
      }
      if (fork && i === 1) bottom += 3;
      const adjacent = strokes.find(s => s[0] === start && s[2] === end && s[3] >= top);
      if (adjacent) adjacent[3] = bottom;
      else strokes.push([start, top, end, bottom]);
    }
  }
  return strokes;
}

export function compactHeading(ctx: SetupContext, stage: Stage, page: Node, text: string, font: FontStyle, color: string) {
  if (font.family !== 'minecraft:default' || !font.bold || font.italic || font.shadow ||
      font.outline || font.strikethrough || font.underline || !/^[A-Z]{1,8}$/.test(text)) return false;

  const bars = [];
  for (let i = 0; i < text.length; i++) {
    const ink = ctx.text.rasterize({ text: text[i]!, size: 2, cells: 1, font: { ...font, bold: false } });
    const glyph = compactStrokes(ink);
    if (!glyph) return false;
    const origin = i * 48.75;
    for (const [l, t, r, b] of glyph) bars.push(new ctx.THREE.Vector4(origin + l, t, origin + r, b));
  }

  // 先对每支笔画算边缘距离，合并后只柔化外轮廓，避免相交处出现暗线。
  const span = 44 + (text.length - 1) * 48.75;
  const mesh = stage.plane(page, span + 6, 50, 2, `
    varying vec2 screen;
    uniform vec4 strokes[${bars.length}];
    uniform vec3 inkColor;
    uniform float span;
    void main() {
      vec2 p = screen * vec2(span + 6.0, 50.0) - vec2(3.0);
      float closest = 64.0;
      for (int i = 0; i < ${bars.length}; ++i) {
        vec2 d = max(strokes[i].xy - p, p - strokes[i].zw);
        closest = min(closest, max(d.x, d.y));
      }
      float feather = max(0.58, 1.1 * fwidth(p.x));
      float alpha = 1.0 - smoothstep(-feather, feather, closest + 0.15 * feather);
      gl_FragColor = vec4(inkColor, alpha);
    }
  `, {
    strokes: { value: bars },
    inkColor: { value: new ctx.THREE.Color(color) },
    span: { value: span },
  });
  mesh.position.set(529 + span / 2, -192, 2);
  return true;
}
