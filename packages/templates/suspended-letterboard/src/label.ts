import type { FontStyle, SetupContext } from '@allay/template-sdk';
import { textAtScale } from '../../_lib/src/gui-kit';

const lineHeight = 4.33;
const pad = 11;

// 在字体网格上做可分离高斯模糊。只在排版时计算，分辨率跟随字数。
function diffuse(field: Float32Array, width: number, height: number) {
  const weights = Array.from({ length: 2 * pad + 1 }, (_, i) => Math.exp(-0.5 * ((i - pad) / 3.4) ** 2));
  const sum = weights.reduce((a, b) => a + b);
  const buffer = new Float32Array(width * height);
  const pixels = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let v = 0;
      for (let i = Math.max(-pad, -x); i <= Math.min(pad, width - 1 - x); i++) {
        v += field[y * width + x + i]! * weights[pad + i]!;
      }
      buffer[y * width + x] = v / sum;
    }
  }
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let v = 0;
      for (let i = Math.max(-pad, -y); i <= Math.min(pad, height - 1 - y); i++) {
        v += buffer[(y + i) * width + x]! * weights[pad + i]!;
      }
      pixels[y * width + x] = Math.round(255 * v / sum);
    }
  }
  return pixels;
}

// 八行位图的 y 在分叉前少一行直笔。只延长原字的直笔，下端横笔整体下移。
// 其它字体、带装饰的字以及资源包已经带长下伸的字形保留原样。
export function lengthenTail(ink: { width: number; height: number; data: Uint8Array }) {
  if (ink.height !== 8 || ink.width !== 6) return ink;
  const { width, data } = ink;
  const split = 5 * width;
  const result = new Uint8Array(9 * width);
  result.set(data.subarray(0, split));
  result.set(data.subarray(split - width), split);
  return { width, height: 9, data: result };
}

export function makeLabel(ctx: SetupContext, line: string, font: FontStyle) {
  const { THREE } = ctx;
  const group = new THREE.Group();
  const plain = font.family === 'minecraft:default' && !font.bold && !font.italic &&
    !font.underline && !font.strikethrough && !font.shadow && !font.outline;
  const own: { dispose(): void }[] = [];
  const words = line.split(plain ? /( +|y)/ : /( +)/).filter(Boolean).map((text) => {
    const opts = { text, font, size: 1 };
    const raw = ctx.text.rasterize(opts);
    const ink = plain && text === 'y' ? lengthenTail(raw) : raw;
    if (ink !== raw) {
      const pixels = new Uint8Array(4 * ink.data.length);
      for (let i = 0; i < ink.data.length; i++) {
        if (ink.data[i]) pixels.fill(255, i * 4, i * 4 + 4);
      }
      const map = new THREE.DataTexture(pixels, ink.width, ink.height);
      map.flipY = true;
      map.needsUpdate = true;
      const geometry = new THREE.PlaneGeometry(ink.width, ink.height);
      const material = new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false });
      const mesh = new THREE.Mesh(geometry, material);
      mesh.position.set(ink.width / 2, -.5, 0);
      own.push(geometry, material, map);
      const object = new THREE.Group();
      object.add(mesh);
      return { glyphs: { object }, ink, advance: ink.width };
    }
    const glyphs = textAtScale(ctx, opts, 3 * lineHeight);
    // 原片词距为五个字体像素，游戏空格的前进量为四个。
    const advance = text.startsWith(' ') ? 5 * text.length : glyphs.width;
    return { glyphs, ink, advance };
  });
  const units = words.reduce((s, word) => s + word.advance, 0);
  const rows = Math.max(8, ...words.map(({ ink }) => ink.height));
  // 没有游戏字形时系统字行高超过九格，拉宽到与方形字相近的字距。
  const step = font.family === 'minecraft:default' && rows > 9 ? 4.6 : 4.16;
  const width = Math.ceil(units) + 2 * pad;
  // 多出来的一行留在基线下方。其余字的发光中心和正文仍在同一处。
  const height = rows + (rows % 2) + 2 * pad;
  const field = new Float32Array(width * height);
  let pen = 0;
  for (const { glyphs, ink, advance } of words) {
    glyphs.object.position.x = pen - units / 2;
    group.add(glyphs.object);
    for (let row = 0; row < ink.height; row++) {
      const start = (pad + row + Math.floor((height - 2 * pad - ink.height) / 2)) * width + pad + Math.round(pen);
      field.set(ink.data.subarray(row * ink.width, (row + 1) * ink.width), start);
    }
    pen += advance;
  }
  const glow = new THREE.DataTexture(diffuse(field, width, height), width, height, THREE.RedFormat);
  glow.magFilter = glow.minFilter = THREE.LinearFilter;
  glow.needsUpdate = true;
  const sy = Math.min(lineHeight, 49 / rows);
  group.scale.set(step, sy, 1);
  return {
    group, glow, width: units * step,
    dispose() { glow.dispose(); for (const resource of own) resource.dispose(); },
    center: new THREE.Vector2(0.55 + step / 2, -0.35),
    glowSize: new THREE.Vector2(width * step, height * sy),
  };
}
