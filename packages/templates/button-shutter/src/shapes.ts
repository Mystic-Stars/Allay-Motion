// 按键与手形各行的连续区间既决定台阶，也用于计算柔影。
export const KEY_UNIT = 5.85;
export const HAND_UNIT = 3.145;
export const HAND = [
  '     ##',
  '    #..#',
  '    #..#',
  '    #..#',
  '    #..#',
  '    #..###',
  '    #..#..###',
  '    #..#..#..##',
  '    #..#..#..#.#',
  '### #..#..#..#..#',
  '#..##........#..#',
  '#...#...........#',
  ' #..............#',
  '  #.............#',
  '  #.............#',
  '   #............#',
  '   #...........#',
  '    #..........#',
  '    #..........#',
  '     #........#',
  '     #........#',
  '     ##########',
] as const;

export const KEY = Array.from({ length: 17 }, (_, row) => {
  const start = Math.abs(8 - row);
  return ' '.repeat(start) + '#'.repeat(11 - start);
});

// 在四个通道里分别标记轮廓、亮面、暗面和键面。透明外圈使轮廓边缘也能按覆盖面积插值。
export function controlMask(hand: boolean) {
  const rows = hand ? HAND : KEY;
  const width = Math.max(...rows.map(row => row.length)) + 2;
  const height = rows.length + 2;
  const pixels = new Uint8Array(width * height * 4);
  for (const [y, row] of rows.entries()) {
    for (let x = 0; x < row.length; ++x) {
      if (row[x] === ' ') continue;
      const step = x - Math.abs(8 - y);
      const channel = hand ? (row[x] === '#' ? 0 : 1)
        : step === 0 || x === 10 || y === 0 || y === 16 ? 0
        : step >= 3 ? 3 : y <= 8 ? 1 : 2;
      pixels[4 * ((y + 1) * width + x + 1) + channel] = 255;
    }
  }
  return { pixels, width, height };
}

// 在舞台单位里对不同大小的剪影积分，保持相同的扩散半径。各层左上角对齐，
// 绘制时按每层的缩放率对齐指尖或键心，再对相邻两层插值。
export const SHADOW_STEPS = 10;
export function shadowAtlas(rows: readonly string[], unit: number) {
  const sigma = 5.4;
  const { width, height, pad } = shadowMask(rows, unit, sigma);
  const pixels = new Uint8Array(width * height * (SHADOW_STEPS + 1) * 4);
  for (let i = 1; i <= SHADOW_STEPS; i++) {
    const mask = shadowMask(rows, unit * i / SHADOW_STEPS, sigma);
    for (let y = 0; y < mask.height; y++) {
      const from = y * mask.width * 4;
      const to = ((i + 1) * height - mask.height + y) * width * 4;
      pixels.set(mask.pixels.subarray(from, from + 4 * mask.width), to);
    }
  }
  return { pixels, width, height, pad };
}

// 每行分别积分高斯核。按键高光、手指白色填充均与黑边共用一张剪影。
export function shadowMask(rows: readonly string[], unit: number, sigma: number) {
  const pad = Math.ceil(3 * sigma);
  const width = Math.ceil(Math.max(...rows.map(row => row.length)) * unit) + 2 * pad;
  const height = Math.ceil(rows.length * unit) + 2 * pad;
  const pixels = new Uint8Array(width * height * 4);
  const cdf = (x: number) => {
    const t = Math.abs(x) / sigma;
    const v = 1 / (1 + 0.2316419 * t);
    const tail = Math.exp(-0.5 * t * t) / Math.sqrt(2 * Math.PI) * v *
      (0.31938153 + v * (-0.356563782 + v * (1.781477937 + v * (-1.821255978 + v * 1.330274429))));
    return x < 0 ? tail : 1 - tail;
  };
  const weights = (n: number, start: number, end: number) => Float32Array.from({ length: n }, (_, i) => {
    const p = i + .5 - pad;
    return cdf(p - start * unit) - cdf(p - end * unit);
  });
  const alpha = new Float32Array(width * height);
  rows.forEach((row, y) => {
    const vertical = weights(height, y, y + 1);
    for (const span of row.matchAll(/[^ ]+/g)) {
      const horizontal = weights(width, span.index, span.index + span[0].length);
      for (let j = 0; j < height; j++) {
        if (vertical[j]! < .0001) continue;
        const offset = (height - 1 - j) * width;
        for (let i = 0; i < width; i++) alpha[offset + i] = alpha[offset + i]! + vertical[j]! * horizontal[i]!;
      }
    }
  });
  alpha.forEach((value, i) => { pixels[i * 4 + 3] = Math.round(255 * value); });
  return { pixels, width, height, pad };
}
