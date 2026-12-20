import type { SetupContext, TextBitmap } from '@allay/template-sdk';

// 五格高的大写标题。只压缩运行时字体中重复的行，保留斜线和转角。导入字体按墨迹适配。
export function compactInk(bitmap: TextBitmap, compact: boolean) {
  const { width, height, data } = bitmap;
  let l = width, t = height, r = 0, b = 0;
  for (let i = 0; i < data.length; i++) {
    if (!data[i]) continue;
    const x = i % width, y = Math.floor(i / width);
    l = Math.min(l, x);
    t = Math.min(t, y);
    r = Math.max(r, x + 1);
    b = Math.max(b, y + 1);
  }
  if (r <= l || b <= t) return null;
  const rows = Array.from({ length: b - t }, (_, i) => data.slice((t + i) * width + l, (t + i) * width + r));
  if (compact && rows.length === 7) {
    // 优先去掉重复竖笔的内行；首末横画保留。
    for (const candidate of [5, 1]) {
      let best = candidate;
      let cost = Infinity;
      for (let j = 1; j < rows.length - 1; j++) {
        const row = rows[j]!;
        const delta = (k: number) => row.reduce((sum, value, i) => sum + Math.abs(value - rows[k]![i]!), 0);
        const score = Math.min(delta(j - 1), delta(j + 1)) + Math.abs(j - candidate) / 10;
        if (score < cost) { best = j; cost = score; }
      }
      rows.splice(best, 1);
    }
  }
  const w = r - l, h = rows.length;
  const pixels = new Uint8Array(w * h);
  rows.forEach((row, i) => pixels.set(row, i * w));
  return { w, h, pixels };
}

export function headingGlyph(ctx: SetupContext, bitmap: TextBitmap, compact: boolean, ink: string) {
  const glyph = compactInk(bitmap, compact);
  if (!glyph) return null;
  const { THREE } = ctx;
  const { w, h, pixels } = glyph;
  const width = w * 21.8 / Math.max(5, h);
  const height = h * 21.8 / Math.max(5, h);
  const bytes = new Uint8Array(w * h * 4);
  for (let i = 0; i < pixels.length; i++) {
    const offset = ((h - 1 - Math.floor(i / w)) * w + i % w) * 4;
    bytes.fill(255, offset, offset + 3);
    bytes[offset + 3] = pixels[i]! * 255;
  }
  const map = new THREE.DataTexture(bytes, w, h, THREE.RGBAFormat);
  map.magFilter = map.minFilter = THREE.NearestFilter;
  map.needsUpdate = true;
  const geometry = new THREE.PlaneGeometry(width, height);
  const object = new THREE.Group();
  const materials = [0x100819, ink].map((color, i) => {
    const material = new THREE.MeshBasicMaterial({ map, color, transparent: true, depthWrite: false });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(i ? 0 : 1.25, height / 2 - (i ? 0 : 1.35), i * .02);
    object.add(mesh);
    return material;
  });
  return {
    object, width,
    opacity(value: number) { for (const m of materials) m.opacity = value; },
    dispose() {
      map.dispose();
      geometry.dispose();
      for (const m of materials) m.dispose();
    },
  };
}
