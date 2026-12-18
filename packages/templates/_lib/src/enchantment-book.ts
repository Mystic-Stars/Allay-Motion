// 附魔界面的立体书和像素指针。各模板独立控制打开程度、翻页、位置与缩放。
import type { FontStyle, SetupContext } from '@allay/template-sdk';
import type { Gui } from './gui-kit';

type Keep = <T extends { dispose(): void }>(resource: T) => T;
const D = Math.PI / 180;
/** 原版 BookModel 的七个部件：贴图偏移、长方体（模型像素，y 朝下）、枢轴 */
const BOOK_PARTS: { name: string; uv: [number, number]; from: [number, number, number]; size: [number, number, number]; pivot: [number, number, number] }[] = [
  { name: 'left_lid', uv: [0, 0], from: [-6, -5, -0.005], size: [6, 10, 0.005], pivot: [0, 0, -1] },
  { name: 'right_lid', uv: [16, 0], from: [0, -5, -0.005], size: [6, 10, 0.005], pivot: [0, 0, 1] },
  { name: 'seam', uv: [12, 0], from: [-1, -5, 0], size: [2, 10, 0.005], pivot: [0, 0, 0] },
  { name: 'left_pages', uv: [0, 10], from: [0, -4, -0.99], size: [5, 8, 1], pivot: [0, 0, 0] },
  { name: 'right_pages', uv: [12, 10], from: [0, -4, -0.01], size: [5, 8, 1], pivot: [0, 0, 0] },
  { name: 'flip_page1', uv: [24, 10], from: [0, -4, 0], size: [5, 8, 0.005], pivot: [0, 0, 0] },
  { name: 'flip_page2', uv: [24, 10], from: [0, -4, 0], size: [5, 8, 0.005], pivot: [0, 0, 0] },
];
/** 没有原版贴图时书的颜色（皮面、纸页） */
const BOOK_PLAIN: Record<string, string> = { left_lid: '#8A5A2B', right_lid: '#8A5A2B', seam: '#6E4520', left_pages: '#EDE3C3', right_pages: '#EDE3C3', flip_page1: '#F4ECD2', flip_page2: '#F4ECD2' };

/** 两张附魔界面共用。只有选中符文时才取图集，保留字体的粗体、斜体等设置。 */
export async function enchantmentFont(
  ctx: { resources: { texture(id: string, opts: { optional: true }): Promise<{ image: unknown } | null> } },
  font: FontStyle,
): Promise<FontStyle> {
  if (font.family !== 'minecraft:alt') return font;
  const atlas = await ctx.resources.texture('minecraft:font/ascii_sga', { optional: true });
  const image: unknown = atlas?.image;
  // 16×16 个字格，每个标准字格至少 8×8 像素。
  const usable = image && typeof image === 'object' && 'width' in image && 'height' in image
    && typeof image.width === 'number' && typeof image.height === 'number'
    && image.width >= 128 && image.height >= 128 && image.width % 16 === 0 && image.height % 16 === 0;
  return usable ? font : { ...font, family: 'embedded:default' };
}

/** 原版把 flip 换成两张翻页的进度 */
export function pageFlips(flip: number) {
  const g = (x: number) => Math.min(1, Math.max(0, (x - Math.floor(x)) * 1.6 - 0.3));
  return [g(flip + 0.25), g(flip + 0.75)] as const;
}

export async function enchantmentBook(ctx: SetupContext, gui: Gui, keep: Keep, book: { x: number; y: number; px: number; rise?: number }) {
  const { THREE } = ctx;
  const bookTex = await ctx.resources.texture('minecraft:entity/enchantment/enchanting_table_book', { optional: true });
  const bookRoot = new THREE.Group();
  gui.put(bookRoot, book.x, book.y, 60);
  // 原版画书用 y 朝上的三维投影，和场景同向；一个模型像素 book.px
  const bookFlip = new THREE.Group();
  bookFlip.scale.setScalar(book.px);
  bookRoot.add(bookFlip);
  const chain = new THREE.Group();
  bookFlip.add(chain);
  const parts: Record<string, InstanceType<typeof THREE.Group>> = {};
  for (const p of BOOK_PARTS) {
    const g = new THREE.Group();
    g.position.set(p.pivot[0], p.pivot[1], p.pivot[2]);
    if (p.name === 'seam') g.rotation.y = Math.PI / 2;
    const mat = keep(
      bookTex
        ? new THREE.MeshBasicMaterial({ map: bookTex, alphaTest: 0.1, side: THREE.DoubleSide })
        : new THREE.MeshBasicMaterial({ color: new THREE.Color(BOOK_PLAIN[p.name]!), side: THREE.DoubleSide }),
    );
    g.add(new THREE.Mesh(keep(boxGeometry(THREE, p.uv, p.from, p.size, 64, 32)), mat));
    chain.add(g);
    parts[p.name] = g;
  }
  const m4 = new THREE.Matrix4();
  const tmp = new THREE.Matrix4();
  return (open: number, flip: number) => {
    bookRoot.position.y = -book.y - (book.rise ?? 0) * open;
    const a = 1.25 * open;
    // 原版 EnchantmentScreen.renderBook 的变换（平移单位是方块，这里换成模型像素 × 16）
    m4.makeRotationZ(Math.PI);
    m4.multiply(tmp.makeRotationX(20 * D));
    m4.multiply(tmp.makeTranslation((1 - open) * 0.2 * 16, (1 - open) * 0.1 * 16, (1 - open) * 0.25 * 16));
    m4.multiply(tmp.makeRotationY((-(1 - open) * 90 - 90) * D));
    m4.multiply(tmp.makeRotationX(Math.PI));
    m4.decompose(chain.position, chain.quaternion, chain.scale);
    // 原版 BookModel.setupAnim
    const [f1, f2] = pageFlips(flip);
    parts.left_lid!.rotation.y = Math.PI + a;
    parts.right_lid!.rotation.y = -a;
    parts.left_pages!.rotation.y = a;
    parts.right_pages!.rotation.y = -a;
    parts.flip_page1!.rotation.y = a - a * 2 * f1;
    parts.flip_page2!.rotation.y = a - a * 2 * f2;
    for (const k of ['left_pages', 'right_pages', 'flip_page1', 'flip_page2']) parts[k]!.position.x = Math.sin(a);
  };
}

const CURSOR_ART = [
  'B', 'BB', 'BWB', 'BWWB', 'BWWWB', 'BWWWWB', 'BWWWWWB', 'BWWWWWWB', 'BWWWWWWWB', 'BWWWWWWWWB', 'BWWWWWBBBBB', 'BWWBWWB', 'BWB.BWWB', 'BB..BWWB',
  'B....BWWB', '.....BWWB', '......BB',
];

export function enchantmentCursor(ctx: SetupContext, gui: Gui, keep: Keep, pixel: number) {
  const { THREE } = ctx;
  const runs: [number, number, number, string][] = [];
  CURSOR_ART.forEach((row, y) => {
    let x = 0;
    while (x < row.length) {
      const ch = row[x]!;
      let e = x;
      while (e < row.length && row[e] === ch) e++;
      if (ch !== '.') runs.push([x, y, e - x, ch === 'B' ? '#000000' : '#FFFFFF']);
      x = e;
    }
  });
  const cursorQuads = keep(gui.quads(runs.length, null, 0));
  runs.forEach(([x, y, len, c], i) => { cursorQuads.rect(i, x * pixel, y * pixel, len * pixel, pixel); cursorQuads.color(i, c); });
  cursorQuads.commit();
  const cursor = new THREE.Group();
  gui.root.remove(cursorQuads.object);
  cursorQuads.object.renderOrder = 20;
  cursor.add(cursorQuads.object);
  gui.put(cursor, 0, 0, 100);
  return cursor;
}

type Three = SetupContext['THREE'];
/** 游戏的长方体（ModelPart.Cube）：六个面和各自的贴图块，模型像素；贴图第一行在 v = 1 */
function boxGeometry(THREE: Three, uv: [number, number], from: [number, number, number], size: [number, number, number], texW: number, texH: number) {
  const [x0, y0, z0] = from;
  const [w, h, d] = size;
  const [x1, y1, z1] = [x0 + w, y0 + h, z0 + d];
  const [u, v] = uv;
  const t0 = [x0, y0, z0], t1 = [x1, y0, z0], t2 = [x1, y1, z0], t3 = [x0, y1, z0];
  const l0 = [x0, y0, z1], l1 = [x1, y0, z1], l2 = [x1, y1, z1], l3 = [x0, y1, z1];
  const faces: [number[][], [number, number, number, number]][] = [
    [[l1, l0, t0, t1], [u + d, v, u + d + w, v + d]],
    [[t2, t3, l3, l2], [u + d + w, v + d, u + d + w + w, v]],
    [[t0, l0, l3, t3], [u, v + d, u + d, v + d + h]],
    [[t1, t0, t3, t2], [u + d, v + d, u + d + w, v + d + h]],
    [[l1, t1, t2, l2], [u + d + w, v + d, u + d + w + d, v + d + h]],
    [[l0, l1, l2, l3], [u + d + w + d, v + d, u + d + w + d + w, v + d + h]],
  ];
  const pos: number[] = [];
  const uvs: number[] = [];
  const idx: number[] = [];
  for (const [corners, [ua, va, ub, vb]] of faces) {
    const b = pos.length / 3;
    const fuv = [[ub, va], [ua, va], [ua, vb], [ub, vb]];
    for (let i = 0; i < 4; i++) {
      pos.push(...corners[i]!);
      uvs.push(fuv[i]![0]! / texW, 1 - fuv[i]![1]! / texH);
    }
    idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(uvs), 2));
  g.setIndex(idx);
  return g;
}
