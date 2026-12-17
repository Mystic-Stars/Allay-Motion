import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { expect, it, vi } from 'vitest';
import type { SetupContext } from '../../packages/template-sdk/src/index';
import { capital, romanLine } from '../../packages/templates/_lib/src/capitals';
import { flatPaper } from '../../packages/templates/_lib/src/flat-paper';
import { createGui } from '../../packages/templates/_lib/src/gui-kit';
import { island } from '../../packages/templates/_lib/src/island';
import { trackedItem } from '../../packages/templates/_lib/src/item-track';
import { recipePiece } from '../../packages/templates/_lib/src/recipe-grid';
import { itemMap, splitItem } from '../../packages/templates/_lib/src/split-item';

const resolve = createRequire(new URL('../../packages/engine/package.json', import.meta.url)).resolve;
const moduleUrl = new URL('./three.module.js', pathToFileURL(resolve('three')));
const THREE = (await import(moduleUrl.href)) as SetupContext['THREE'];

it('T-TPL-LIB-RECIPE-1 格内默认取物品栏视角，悬浮模型按调用选取，二者的角标独立', async () => {
  const single = vi.fn(() => new THREE.Group());
  const create = vi.fn(() => ({ object: new THREE.Group() }));
  const ctx = {
    THREE, scene: new THREE.Scene(), params: { item: 'minecraft:stone' },
    resources: { item: async () => ({ single }) }, text: { create },
  } as unknown as SetupContext;
  const gui = createGui(ctx, 1);
  const slot = await recipePiece(ctx, gui, 'item', 10, 20, 30, 2);
  const display = await recipePiece(ctx, gui, 'item', 10, 20, 30, 3, 40, 'model');
  expect(single.mock.calls).toEqual([[{ view: 'gui', glint: false }], [{ view: 'model', glint: false }]]);
  for (const piece of [slot, display]) expect(piece.holder.children[0]!.scale.toArray()).toEqual([30, 30, 30]);
  display.pose(.5, .25, 1);
  expect(slot.holder.scale.x).toBe(1);
  expect(display.holder.scale.x).toBe(.5);
  expect(create.mock.results[0]!.value.object.scale.x).toBe(1);
  const digit = create.mock.results[1]!.value.object;
  expect(digit.scale.x).toBe(.25);
  expect(digit.position.x).toBeCloseTo(29.6);
});

it('T-TPL-LIB-ITEMMAP-1 二维特效只借用单层、无染色的物品栏贴图', () => {
  const { ctx } = drawingContext();
  const map = new THREE.Texture();
  const release = vi.spyOn(map, 'dispose');
  const material = new THREE.MeshBasicMaterial({ map });
  const single = vi.fn(() => new THREE.Group().add(new THREE.Mesh(undefined, material)));
  const item = { kind: 'item', single } as const;
  expect(itemMap(ctx, item)).toBe(map);
  expect(single).toHaveBeenCalledWith({ view: 'gui', glint: false });
  const split = splitItem(ctx, item, { crack: [[.5, 0], [.5, 1]], edge: .01 });
  expect(split.splittable).toBe(true);
  split.dispose();
  expect(release).not.toHaveBeenCalled();
  for (const object of [
    new THREE.Group(), new THREE.Mesh(), new THREE.Mesh(undefined, [material, material]),
    new THREE.Mesh(undefined, new THREE.MeshBasicMaterial({ map, color: '#FF6600' })),
    new THREE.Group().add(new THREE.Mesh(undefined, material), new THREE.Mesh(undefined, material)),
  ]) expect(itemMap(ctx, { kind: 'item', single: () => object })).toBeNull();
});

it('T-TPL-LIB-ITEMMAP-2 方块有贴图也不能拆出一面，裂纹回退保留整件 GUI 对象', () => {
  const { ctx } = drawingContext();
  const single = vi.fn(() => new THREE.Mesh(new THREE.BoxGeometry(), [new THREE.MeshBasicMaterial({ map: new THREE.Texture() })]));
  const block = { kind: 'block', single } as const;
  expect(itemMap(ctx, block)).toBeNull();
  expect(single).not.toHaveBeenCalled();
  const split = splitItem(ctx, block, { crack: [], edge: 0 });
  expect(split.splittable).toBe(false);
  expect(single).toHaveBeenCalledWith({ view: 'gui' });
  expect(split.whole.children[0]).toBe(single.mock.results[0]!.value);
  expect(split.right.children).toHaveLength(0);
  split.dispose();
});

it('T-TPL-LIB-TRACK-1 投影与扫光按材质槽取图，跳过首槽附魔，释放时只处理自建材质', () => {
  const { ctx } = drawingContext();
  const maps = [new THREE.Texture(), new THREE.Texture()];
  const source = [new THREE.ShaderMaterial(), ...maps.map(map => new THREE.MeshBasicMaterial({ map }))];
  const borrowed = [...source, ...maps].map(m => vi.spyOn(m, 'dispose'));
  const geometry = new THREE.BufferGeometry();
  for (let i = 0; i < 3; i++) geometry.addGroup(i * 3, 3, i);
  const create = () => new THREE.Mesh(geometry, source);
  const meshes: ReturnType<typeof create>[] = [];
  const single = () => {
    const mesh = create();
    meshes.push(mesh);
    return mesh;
  };
  const item = trackedItem(ctx, { single, kind: 'item' }, { spriteTilt: 0, shadow: .5, sheen: true, unit: 1, thickness: 1 });
  const [shadow, main, sheen] = meshes;
  expect(main!.material).toBe(source);
  for (const mesh of [shadow!, sheen!]) {
    expect(mesh.visible).toBe(true);
    expect(mesh.geometry.groups.map(g => g.materialIndex)).toEqual([0, 1, 2]);
    expect(mesh.material.map(m => m.visible)).toEqual([false, true, true]);
    for (const [index, map] of maps.entries()) {
      const m = mesh.material[index + 1]!;
      expect(m instanceof THREE.MeshBasicMaterial).toBe(mesh === shadow);
      expect(m instanceof THREE.MeshBasicMaterial ? m.map : m.uniforms.map?.value).toBe(map);
    }
  }
  const owned = [...shadow!.material, ...sheen!.material].map(m => vi.spyOn(m, 'dispose'));
  item.dispose();
  for (const spy of owned) expect(spy).toHaveBeenCalledTimes(1);
  for (const spy of borrowed) expect(spy).not.toHaveBeenCalled();
});

function textureBytes(texture: InstanceType<typeof THREE.DataTexture>) {
  const { data } = texture.image;
  if (!(data instanceof Uint8Array)) throw new Error('绘制结果缺少 8 位像素数据');
  return data;
}

function drawingContext(map = '', image: InstanceType<typeof THREE.Texture> | null = null) {
  const texture = vi.fn(async () => image);
  const ctx = {
    THREE, scene: new THREE.Scene(), params: { map }, stage: { width: 1920, height: 1080, fps: 60 },
    resources: { texture },
  } as unknown as SetupContext;
  return { ctx, texture };
}

it('T-TPL-LIB-DRAW-1 罗马大写笔画完整，Q 的尾笔向下伸出，空格只占位，其他字交给宿主', () => {
  const { ctx } = drawingContext();
  const shapes = new Set<string>();
  for (const ch of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ. ') {
    const letter = capital(ctx, ch, 10, '#A17642')!;
    const { geometry, material } = letter.object;
    const points = geometry.getAttribute('position');
    expect(letter.width, ch).toBeGreaterThan(0);
    expect(points.count % 3, ch).toBe(0);
    expect(points.count === 0, ch).toBe(ch === ' ');
    expect(points.array.every(Number.isFinite), ch).toBe(true);
    shapes.add(points.array.join(','));
    if (ch === 'O' || ch === 'Q') {
      geometry.computeBoundingBox();
      expect(geometry.boundingBox!.min.y < -6, ch).toBe(ch === 'Q');
    }
    const freeGeo = vi.spyOn(geometry, 'dispose'), freeInk = vi.spyOn(material, 'dispose');
    letter.dispose();
    expect(freeGeo).toHaveBeenCalledOnce();
    expect(freeInk).toHaveBeenCalledOnce();
  }
  expect(shapes.size).toBe(28);
  for (const ch of ['a', '晶', '7']) expect(capital(ctx, ch, 10, '#ffffff')).toBeNull();
});

it('T-TPL-LIB-DRAW-2 海岛全幅不透明，西北雪岸、中央屋顶与东湾分离，重新生成不依赖前一张图', () => {
  const { ctx } = drawingContext();
  const a = island(ctx), b = island(ctx);
  const { width, height } = a.image;
  expect([width, height, a.colorSpace]).toEqual([522, 335, THREE.SRGBColorSpace]);
  const bytes = textureBytes(a), other = textureBytes(b);
  expect(bytes).toHaveLength(width * height * 4);
  expect(bytes.every((v, i) => i % 4 !== 3 || v === 255)).toBe(true);
  expect(other.buffer).not.toBe(bytes.buffer);
  expect(Buffer.compare(bytes, other)).toBe(0);
  const rgb = (x: number, y: number) => {
    const k = 4 * ((height - 1 - (y - 13)) * width + x - 59);
    return [bytes[k]!, bytes[k + 1]!, bytes[k + 2]!] as const;
  };
  const [red, , blue] = rgb(317, 188);
  expect(red).toBeGreaterThan(blue);
  const [r, , z] = rgb(482, 182);
  expect(z).toBeGreaterThan(2 * r);
  expect(Math.min(...rgb(84, 33))).toBeGreaterThan(100);
  a.dispose();
  b.dispose();
});

it('T-TPL-LIB-DRAW-3 地图有值先查资源栈，缺图或空槽才生成地形，释放时保留借用的贴图', async () => {
  for (const state of ['empty', 'missing', 'custom']) {
    const custom = state === 'custom' ? new THREE.Texture() : null;
    const { ctx, texture } = drawingContext(state === 'empty' ? ' ' : ' fixture:map ', custom);
    const draw = vi.fn(() => new THREE.DataTexture(new Uint8Array([0, 1, 2, 255]), 1, 1));
    const sheet = await flatPaper(ctx, draw);
    expect(texture).toHaveBeenCalledTimes(state === 'empty' ? 0 : 1);
    if (state !== 'empty') expect(texture).toHaveBeenCalledWith('fixture:map', { optional: true });
    expect(draw).toHaveBeenCalledTimes(custom ? 0 : 1);
    expect(sheet.u.uImage.value).toBe(custom ?? draw.mock.results[0]!.value);
    expect(sheet.unit).toBe(3);
    const { uPan, uNorth } = sheet.u;
    expect(uNorth.value).toBe(0);
    const material = sheet.mesh.material;
    if (!(material instanceof THREE.ShaderMaterial)) throw new Error('纸面缺少着色器');
    expect(material.uniforms.uNorth).toBe(uNorth);
    expect(material.uniforms.uPan).toBe(uPan);
    uPan.value.set(7, 35);
    uNorth.value = -12;
    expect([uPan.value.x, uPan.value.y]).toEqual([7, 35]);
    uPan.value.y = 0;
    expect(uNorth.value).toBe(-12);
    const edge = sheet.u.uEdge.value;
    const bytes = textureBytes(edge);
    expect(bytes).toHaveLength(52 * 4 * 4);
    const sample = (side: number, cell: number) => {
      const i = (side * 52 + cell) * 4;
      return Array.from(bytes.subarray(i, i + 4));
    };
    expect(sample(0, 10)).toEqual([15, 20, 19, 255]);
    expect(sample(1, 0)).toEqual([5, 10, 10, 255]);
    expect(sample(2, 2)).toEqual([5, 10, 19, 255]);
    expect(sample(3, 1)).toEqual([6, 12, 19, 255]);
    const freeEdge = vi.spyOn(edge, 'dispose');
    const freeImage = vi.spyOn(sheet.u.uImage.value!, 'dispose');
    sheet.dispose();
    expect(freeEdge).toHaveBeenCalledOnce();
    expect(freeImage).toHaveBeenCalledTimes(custom ? 0 : 1);
    custom?.dispose();
  }
});

it('T-TPL-LIB-DRAW-4 任务编号与字母共用一个网格，保留字距和尾笔，窄栏只压缩横向', () => {
  const { ctx } = drawingContext();
  const ink = '#A17642';
  for (const text of ['', '  ', 'PART 3', 'A星', 'a']) expect(romanLine(ctx, text, 10, 50, ink)).toBeNull();
  const text = 'Q 12';
  const length = 10 + 3.6 + 5 + 7 + 3 * 1.55;
  for (const width of [100, length / 2]) {
    const line = romanLine(ctx, text, 10.6, width, ink)!;
    const { geometry, material } = line.object;
    const points = geometry.getAttribute('position');
    expect(line.object.children).toHaveLength(0);
    let cursor = 0, index = 0;
    for (const [ch, advance] of [['Q', 10], [' ', 3.6], ['1', 5], ['2', 7]] as const) {
      const letter = capital(ctx, ch, 10, ink)!;
      expect(letter.width).toBe(advance);
      const glyph = letter.object.geometry.getAttribute('position');
      for (let i = 0; i < glyph.count; i++, index++) {
        const x = cursor + advance / 2 + glyph.getX(i) - length / 2;
        expect(points.getX(index)).toBeCloseTo(x * Math.min(width / length, 10.6 / 8.4), 5);
        expect(points.getY(index)).toBeCloseTo(glyph.getY(i), 5);
      }
      cursor += advance + 1.55;
      letter.dispose();
    }
    expect(points.count).toBe(index);
    line.setOpacity(.37);
    expect(material.opacity).toBe(.37);
    const freeGeo = vi.spyOn(geometry, 'dispose'), freeInk = vi.spyOn(material, 'dispose');
    line.dispose();
    expect(freeGeo).toHaveBeenCalledOnce();
    expect(freeInk).toHaveBeenCalledOnce();
  }
});
