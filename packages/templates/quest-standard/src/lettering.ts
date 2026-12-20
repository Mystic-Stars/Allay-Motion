// 第 45 帧的标题与数字。笔段沿轮廓推进，每个截面给出笔画两侧的端点。
import type { SetupContext } from '@allay/template-sdk';

type Slice = readonly [number, number, number, number];
type Stroke = readonly Slice[];
const two: Stroke[] = [
  [[313.1, 70.6, 313.68, 70.65], [314, 68.03, 314.95, 68.83], [315.41, 66, 316.68, 67.32],
    [317.5, 64.83, 318.01, 66.77], [319.47, 64.42, 319.33, 66.7], [321.62, 64.8, 320.7, 67.28],
    [323.61, 65.9, 322, 68.38], [325.17, 67.58, 322.8, 69.91], [325.73, 69.79, 323.14, 71.43],
    [325.56, 72.04, 323, 72.97], [324.6, 74.23, 322.51, 74.88], [322.82, 76.71, 321.45, 76.59],
    [319.54, 80.66, 318.24, 80.52], [315.3, 85.25, 314.18, 84.94]],
  [[314.35, 84.87, 312.59, 87.27], [322.7, 84.88, 323.18, 87.23], [324.42, 84.66, 325.66, 87.08],
    [325.7, 83.78, 326.63, 84.58], [326.38, 82.95, 327, 83.24]]
];
const stem = (x: number): Stroke => [
  [x - 2, 109.72, x + 1.5, 109.72], [x - 1.24, 111.51, x + 1.24, 111.51],
  [x - 1.24, 125.3, x + 1.24, 125.3], [x - 2.08, 127.65, x + 1.99, 127.65]
];
const d = (x: number): Stroke[] => [stem(x), [
  [x, 109.72, x, 111.01], [x + 5.55, 109.56, x + 5.34, 111.13], [x + 9.72, 110.32, x + 8.24, 111.84],
  [x + 12.9, 112.17, x + 10.49, 113.39], [x + 15.1, 115, x + 12.08, 115.72], [x + 15.8, 118.44, x + 12.8, 118.5],
  [x + 15.37, 121.86, x + 12.55, 121.1], [x + 13.88, 124.56, x + 11.41, 123.56], [x + 11.1, 126.77, x + 9.24, 125.29],
  [x + 7.45, 127.85, x + 6.76, 126.18], [x + 4.2, 128, x + 4.37, 126.21], [x, 127.66, x, 126.12]
]];
const name: Stroke[] = [
  ...d(277.15), stem(298.49),
  [[298.49, 109.7, 298.49, 111.13], [303.34, 109.68, 302.51, 111.2], [305.9, 110.47, 304.04, 111.93],
    [307.52, 112.1, 304.8, 113.25], [307.84, 114, 305.07, 114.55], [307.08, 116.37, 304.88, 116.04],
    [305.39, 118.18, 303.89, 117.47], [303.52, 119.45, 302.34, 118.32], [298.49, 119.77, 298.49, 118.38]],
  [[300.96, 119.23, 303.9, 118.53], [306.43, 126.16, 309.25, 125.34], [308.69, 127.68, 311.05, 126.83], [313.67, 127.79, 313.34, 127.41]],
  [[313.24, 109.73, 316.71, 109.73], [321.13, 120.85, 323.64, 119.56]],
  [[329.62, 109.73, 331.48, 109.73], [321.99, 119.69, 323.61, 120.18]],
  [[321.07, 119.69, 323.68, 119.69], [321.07, 125.91, 323.68, 125.91], [320.39, 127.71, 324.36, 127.71]],
  [[337.75, 108.5, 338.77, 109.7], [330.72, 126.22, 332.6, 126.22], [329.47, 127.75, 332.69, 127.75]],
  [[337.75, 108.5, 338.48, 108.45], [336.98, 112.03, 340.14, 112.03], [343.55, 126.65, 346.23, 126.65], [342.93, 127.68, 347.91, 127.68]],
  [[332.97, 121.83, 333.07, 123.22], [342.68, 121.83, 342.68, 123.22]], ...d(350.05)
];

export function heading(ctx: SetupContext, kind: 'two' | 'name', ink: string) {
  const { THREE } = ctx;
  const vertices: number[] = [];
  const center = kind === 'two' ? 76 : 119;
  const add = (slice: Slice, right: boolean) => {
    vertices.push(slice[right ? 2 : 0] - 320, center - slice[right ? 3 : 1], 0);
  };
  for (const stroke of kind === 'two' ? two : name) {
    for (let i = 1; i < stroke.length; i++) {
      const a = stroke[i - 1]!, b = stroke[i]!;
      add(a, false); add(a, true); add(b, false);
      add(b, false); add(b, true); add(a, true);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(vertices), 3));
  const material = new THREE.MeshBasicMaterial({ color: ink, side: THREE.DoubleSide, transparent: true, depthWrite: false });
  return {
    object: new THREE.Mesh(geo, material),
    setOpacity(value: number) { material.opacity = value; },
    dispose() { geo.dispose(); material.dispose(); }
  };
}

// 横竖笔画投影到 360p 时会窄于一个像素。由生成的三角形求覆盖率，
// 同一字内笔画重叠只着墨一次，逐级缩小后随字行做亚像素平移。
export function smoothLine(ctx: SetupContext, line: ReturnType<typeof heading>, ink: string) {
  const { THREE } = ctx;
  const vertices = line.object.geometry.getAttribute('position');
  if (!vertices || vertices.itemSize !== 3 || !vertices.count || vertices.count % 3 !== 0) return line;
  // 在笔画的局部坐标里量取范围，四边各留一个像素。
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (let i = 0; i < vertices.count; i++) {
    const x = vertices.getX(i), y = vertices.getY(i);
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x);
    maxY = Math.max(maxY, y);
  }
  const x0 = Math.floor(minX) - 1, y0 = Math.floor(minY) - 1;
  const w = Math.ceil(maxX) + 1 - x0, h = Math.ceil(maxY) + 1 - y0;
  const density = 8, width = density * w, height = density * h;
  const data = new Uint8Array(width * height * 4);
  for (let i = 0; i < vertices.count; i += 3) {
    const x = [0, 1, 2].map(j => (vertices.getX(i + j) - x0) * density);
    const y = [0, 1, 2].map(j => (vertices.getY(i + j) - y0) * density);
    const end = Math.ceil(Math.max(...y));
    for (let row = Math.floor(Math.min(...y)); row < end; row++) {
      const scan = row + .5;
      let l = width, r = 0;
      for (let j = 0; j < 3; j++) {
        const k = (j + 1) % 3;
        if ((y[j]! > scan) === (y[k]! > scan)) continue;
        const hit = x[j]! + (x[k]! - x[j]!) * (scan - y[j]!) / (y[k]! - y[j]!);
        l = Math.min(l, hit);
        r = Math.max(r, hit);
      }
      for (let col = Math.ceil(l - .5); col < r - .5; col++) {
        data[(row * width + col) * 4 + 3] = 255;
      }
    }
  }
  line.dispose();
  // 透明像素也保持白色，防止线性采样时文字边缘二次变暗。
  for (let i = 0; i < data.length; i += 4) data[i] = data[i + 1] = data[i + 2] = 255;
  const map = new THREE.DataTexture(data, width, height);
  map.generateMipmaps = true;
  map.magFilter = THREE.LinearFilter;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.needsUpdate = true;
  const quad = new THREE.PlaneGeometry(w, h);
  quad.translate(x0 + w / 2, y0 + h / 2, 0);
  const material = new THREE.MeshBasicMaterial({ color: ink, map, transparent: true, depthWrite: false });
  return {
    object: new THREE.Mesh(quad, material),
    setOpacity(value: number) { material.opacity = value; },
    dispose() { quad.dispose(); material.dispose(); map.dispose(); },
  };
}
