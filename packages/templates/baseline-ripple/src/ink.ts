import type { SetupContext } from '@allay/template-sdk';
import { fontOf } from '../../_lib/src/gui-kit';

interface Stroke {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

// 将运行时墨迹按行合并成笔画。拉宽竖笔，横杠与字腔分别保持一格高。
export function letterInk(ctx: SetupContext, text: string) {
  if (!text.trim()) return null;
  const font = fontOf(ctx.params.font);
  const game = font.family === 'minecraft:default' || font.family === 'embedded:default';
  // 七行大写字母按原格取样。中文和组合字保留半格细笔画。
  const capital = game && /^[A-Z]$/u.test(text);
  const cells = capital ? 1 : 2;
  const map = ctx.text.rasterize({ text, font, cells, size: 8, align: 'left' });
  let left = map.width, right = -1, top = map.height, bottom = -1;
  map.data.forEach((value, i) => {
    if (!value) return;
    const x = i % map.width, y = Math.floor(i / map.width);
    left = Math.min(x, left);
    right = Math.max(x, right);
    top = Math.min(y, top);
    bottom = Math.max(y, bottom);
  });
  if (right < left) return null;
  const w = right - left + 1, h = bottom - top + 1;
  // 兜底字面可能只有五格高，仍保留大写字的列宽。七行专用的笔画取样不能套到它上面。
  const fixedWidth = capital && h >= 5 && h <= 8 && w >= 3;
  const block = fixedWidth && h === 7;
  const broad = text === 'M' || text === 'W';
  const wide = block && broad;
  const width = fixedWidth ? (broad ? 47.9 : text === 'C' ? 28.8 : 33.55) : Math.max(9, Math.min(74, 49 * w / h));
  const cross = block && text === 'X';
  const rows = block ? 5 : h;
  const stem = block ? 14.35 : Math.min(width, width / w + 0.7);
  const step = (width - stem) / Math.max(1, w - 1);
  const strokes: Stroke[] = [];
  for (let row = 0; row < rows; row++) {
    let sourceY = top + Math.round((row + 0.5) * h / rows - 0.5);
    // 七行字形中，S / E 的横杠和 X 的交叉在第三行。等距抽样会漏掉竖笔。
    if (cross || (block && (text === 'E' || text === 'S'))) sourceY = top + [0, 1, 2, 4, 6][row]!;
    if (wide) sourceY = top + [0, 1, 2, 2, 6][text === 'W' ? 4 - row : row]!;
    if (wide && text === 'W') sourceY = top + bottom - sourceY;
    const start = sourceY * map.width + left;
    const bits = map.data.slice(start, start + w);
    if (block) {
      // 把大写字母的圆肩切成平角，保留开口与通孔。交叉处的两道斜笔在腰线上相接。
      if ((row === 0 || row === rows - 1) && bits.join('').includes('111')) bits.fill(1);
      if (cross && (row === 1 || row === 3) && bits.some(Boolean)) bits.fill(1);
      if (row === 2 && bits[2]) {
        if (wide || text === 'S') bits.fill(1);
        if (text === 'E') bits.fill(1, 0, w - 1);
      }
    }
    for (let x = 0; x < w; x++) {
      if (!bits[x]) continue;
      const first = x;
      while (bits[x + 1]) x++;
      const edge = (i: number) => cross ? [0, 14.7, 19.6, 24.5, 34.3, 49][i]! : i * 49 / rows;
      const inner = wide && first === 2 && x === 2;
      strokes.push({
        left: inner ? -4.8 : wide && first === 3 ? 4.8 : first * step - width / 2,
        right: inner ? 4.8 : wide && x === 1 ? -4.8 : x * step + stem - width / 2,
        top: 24.5 - edge(row),
        bottom: 24.5 - edge(row + 1),
      });
    }
  }
  if (font.underline) strokes.push({ left: -width / 2, right: width / 2, top: -26, bottom: -28 });
  // 边界编码为 128，每像素 10 级，笔画内部为负。纹理底行在前。
  const { THREE } = ctx;
  const columns = Math.ceil(width + 24);
  const height = font.underline ? 82 : 74;
  const data = new Uint8Array(columns * height);
  for (let y = 0; y < height; y++) {
    const py = y + 0.5 - height / 2;
    for (let x = 0; x < columns; x++) {
      const px = x + 0.5 - columns / 2;
      let distance = 12;
      for (const s of strokes) {
        const dx = Math.max(s.left - px, px - s.right);
        const dy = Math.max(s.bottom - py, py - s.top);
        distance = Math.min(distance, Math.max(dx, dy));
      }
      data[y * columns + x] = Math.round(128 + 10 * Math.max(-12, distance));
    }
  }
  const field = new THREE.DataTexture(data, columns, height, THREE.RedFormat);
  field.minFilter = field.magFilter = THREE.LinearFilter;
  field.needsUpdate = true;
  return { width, field, size: new THREE.Vector2(columns, height) };
}
