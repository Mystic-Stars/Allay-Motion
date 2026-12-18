// 罗马大写字和任务编号。按 10 单位大写字高设计骨架，直笔和斜笔末端展开为楔形。
// 未覆盖的字符与用户指定的字体仍走公开文字接口。
import type { SetupContext } from '@allay/template-sdk';

const outlines: Record<string, [number, string]> = {
  '1': [5, '0,2 3,0 3,10/0,10 5,10'],
  '2': [7, '.3,2 1,.7 2.7,0 4.5,.1 6,1 6.4,2.6 6,4.2 4.5,6 0,10 6,10 7,8.6'],
  A: [9, '0,10 4.5,0 9,10/1.7,6.5 7.3,6.5'],
  B: [7, '1,10 1,0 4,0 5.6,.4 6.4,1.4 6.4,3 5.6,4.2 4,4.8 1,4.8/4,4.8 6,5.3 7,6.7 7,8 6,9.5 4,10 1,10'],
  C: [9, '8.4,2 8,1 6,0 3.6,0 1.6,1 .5,3 .2,5 .5,7 1.6,9 3.6,10 6,10 8,9.2 8.8,8'],
  D: [9, '1,10 1,0 4,0 6.5,.5 8,2 8.8,4 8.8,6 8,8 6.5,9.5 4,10 1,10'],
  E: [7, '6.5,1.5 6.3,0 1,0 1,10 6.5,10 7,8.3/1,4.7 5.5,4.7/5.5,3.7 5.5,5.7'],
  F: [7, '6.5,1.5 6.3,0 1,0 1,10/1,4.7 5.5,4.7/5.5,3.7 5.5,5.7'],
  G: [9, '8.5,2 8,1 6,0 3.6,0 1.6,1 .5,3 .2,5 .5,7 1.6,9 3.6,10 6,10 8.4,9 8.4,6 6,6'],
  H: [9, '1,0 1,10/8,0 8,10/1,4.8 8,4.8'], I: [3, '1.5,0 1.5,10'],
  J: [5, '4,0 4,8 3,9.5 1,10 0,9'], K: [8, '1,0 1,10/7.6,0 1,5.9/3,4 8,10'],
  L: [7, '1,0 1,10 6.4,10 7,8.5'], M: [11, '.5,10 1,0 5.5,9.8 10,0 10.5,10'],
  N: [9, '1,10 1,0 8,10 8,0'], O: [10, '5,0 2.7,.4 1.1,1.7 .4,3.5 .3,5 .6,7 1.8,9 3.5,9.8 5,10 7.3,9.6 8.9,8.3 9.6,6.5 9.7,5 9.4,3 8.2,1 6.5,.2 5,0'],
  P: [7, '1,10 1,0 4.3,0 6,.5 6.8,2 6.8,3.4 6,4.9 4.3,5.5 1,5.5'],
  R: [8, '1,10 1,0 4.3,0 6,.5 6.8,2 6.8,3.4 6,4.9 4.3,5.5 1,5.5/4,5.5 7.2,9.6 8,10'],
  S: [6, '5.6,1.7 5,.5 3.7,0 2,0 .7,.8 .3,2 .6,3.2 1.7,4.1 4.5,5.9 5.7,7 5.8,8.2 5,9.5 3.7,10 2,10 .6,9.5 .1,8'],
  T: [8, '0,1.5 .3,0 7.7,0 8,1.5/4,0 4,10'], U: [9, '1,0 1,6.6 1.6,8.8 3,9.7 4.5,10 6,9.7 7.4,8.8 8,6.6 8,0'],
  V: [9, '0,0 4.5,10 9,0'], W: [13, '0,0 3.5,10 6.5,1 9.5,10 13,0'],
  X: [8, '0,0 8,10/8,0 0,10'], Y: [8, '0,0 4,5.5 8,0/4,5.5 4,10'], Z: [8, '.3,1.5 .5,0 7.8,0 .2,10 7.5,10 8,8.5'],
  '.': [2, '1,9 1,10'], ' ': [3.6, '']
};

function drawLetter(char: string, add: (x: number, y: number) => void) {
  const glyph = outlines[char === 'Q' ? 'O' : char];
  if (!glyph) return null;
  const [width, strokes] = glyph;
  for (const path of (strokes + (char === 'Q' ? '/5,9 8,11.4 10.8,12.1 12,12' : '')).split('/')) {
    if (!path) continue;
    const points = path.split(' ').map(pair => pair.split(',').map(Number));
    for (let j = 1; j < points.length; j++) {
      const from = points[j - 1]!, to = points[j]!;
      const x = from[0]!, y = from[1]!, u = to[0]!, v = to[1]!;
      const dx = u - x, dy = v - y, length = Math.hypot(dx, dy);
      const r = (.29 + .32 * Math.abs(dy) / length) / length;
      const a = dy * r, b = -dx * r;
      add(x - a, y - b); add(x + a, y + b); add(u - a, v - b);
      add(u - a, v - b); add(u + a, v + b); add(x + a, y + b);
      if (Math.abs(dy) < 3) continue;
      for (const point of [from, to]) {
        const cx = point[0]!, cy = point[1]!;
        if (cy !== 0 && cy !== 10) continue;
        add(cx - 1.6, cy); add(cx + 1.6, cy); add(cx, cy === 0 ? 1.1 : 8.9);
      }
    }
  }
  return width;
}

function lettering(ctx: SetupContext, vertices: number[], ink: string) {
  const { THREE } = ctx;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(vertices), 3));
  const material = new THREE.MeshBasicMaterial({ color: ink, side: THREE.DoubleSide, transparent: true, depthWrite: false });
  const object = new THREE.Mesh(geometry, material);
  return {
    object,
    setOpacity(a: number) { material.opacity = a; },
    dispose() { geometry.dispose(); material.dispose(); },
  };
}

export function capital(ctx: SetupContext, char: string, height: number, ink: string) {
  const vertices: number[] = [];
  const width = drawLetter(char, (x, y) => vertices.push(x, (5 - y) * height / 10, 0));
  if (width === null) return null;
  for (let i = 0; i < vertices.length; i += 3) vertices[i] = (vertices[i]! - width / 2) * height / 10;
  const { object, dispose } = lettering(ctx, vertices, ink);
  return { object, width: width * height / 10, dispose };
}

// 整行只建一个网格。留出衬线空间，窄栏仅压缩横向，末字后不计字距。
export function romanLine(ctx: SetupContext, text: string, height: number, width: number, ink: string) {
  if (!text.trim()) return null;
  const vertices: number[] = [];
  const spacing = 1.55;
  let cursor = 0;
  const add = (x: number, y: number) => vertices.push(cursor + x, (5 - y) * height / 10.6, 0);
  for (const char of text) {
    const advance = drawLetter(char, add);
    if (advance === null) return null;
    cursor += advance + spacing;
  }
  const length = cursor - spacing;
  const scale = Math.min(width / length, height / 8.4);
  for (let i = 0; i < vertices.length; i += 3) vertices[i] = (vertices[i]! - length / 2) * scale;
  return lettering(ctx, vertices, ink);
}
