// 界面素材。封签为立体翻动的原创木牌，物品和货币均由资源栈提供。
import type { FontStyle, ItemHandle, SetupContext } from '@allay/template-sdk';
import { createGui, type Gui } from '../../_lib/src/gui-kit';
import type { Position } from './trade';

type Three = SetupContext['THREE'];
export type Texture = InstanceType<Three['Texture']>;
export type IconMap = ReadonlyMap<string, ItemHandle | null>;

export function textLine(ctx: SetupContext, gui: Gui, value: string, font: FontStyle, size: number, color: string,
  x: number, y: number, width: number, align: 'left' | 'center' | 'right' = 'center') {
  const text = [...value.replace(/\s+/g, ' ').trim()].slice(0, 60).join('');
  const row = ctx.text.create({ text, font, size: size * gui.unit, color, align });
  const scale = Math.min(1, width * gui.unit / Math.max(1, row.width), size * 10 * gui.unit / Math.max(1, row.height));
  row.object.scale.setScalar(scale);
  gui.put(row.object, x, y, 220);
  return row;
}

// 封面从外到内是包铜角、木条、布带与菱形铆钉，木纹由横向谐波和固定的年轮扰动生成。
export function sealPixels(n: number, strap: string) {
  const data = new Uint8Array(n * n * 4);
  const cloth = Number.parseInt(strap.slice(1), 16);
  for (let row = 0; row < n; row++) {
    const v = (row + 0.5) * 160 / n - 80;
    const y = Math.abs(v);
    for (let col = 0; col < n; col++) {
      const u = (col + 0.5) * 160 / n - 80;
      const x = Math.abs(u);
      const edge = Math.min(77 - x, 73 - y, (139 - x - y) / Math.SQRT2);
      if (edge < 0) continue;
      const plank = (v + 80) % 32;
      const wave = Math.sin(u * 0.047 + row * 0.012) + 0.42 * Math.sin(u * 0.083);
      let color = 0x804729;
      let shade = 0.92 - v * 0.002 + 0.095 * Math.sin(v * 1.75 + wave) + 0.07 * Math.sin(v * 0.57 + wave);
      if (plank < 2) shade *= 0.41;
      else if (plank < 4) shade *= 1.3;
      if (x < 16 || y < 14) {
        color = cloth;
        shade = 1.03 - 0.002 * v + 0.06 * Math.cos(u * 2);
        if (Math.max(x - 16, y - 14) > 0 && (x > 13 && x < 16 || y > 11 && y < 14)) shade *= 1.38;
      }
      if (edge < 7 || Math.min(x, y) > 49 || (x > 51 && x < 62)) {
        color = 0xcc9650;
        shade = edge < 2 ? 0.49 : v < -55 ? 1.27 : v > 55 ? 0.72 : 1.02;
        if (x > 59 && y < 50) shade *= 0.65;
        const stud = Math.hypot(x - 59, y - 57);
        if (stud < 4) shade = stud > 3 ? 0.37 : 1.55;
      }
      if (x + y < 52) {
        color = x + y < 44 ? 0x312337 : 0xe7b864;
        shade = v < 0 ? 1.15 : 0.76;
        if (x + y > 49) shade *= 0.5;
      }
      const offset = ((n - row - 1) * n + col) * 4;
      data[offset] = Math.min(255, (color >> 16) * shade);
      data[offset + 1] = Math.min(255, ((color >> 8) & 255) * shade);
      data[offset + 2] = Math.min(255, (color & 255) * shade);
      data[offset + 3] = Math.round(Math.min(1, edge * n / 160) * 255);
    }
  }
  return data;
}

export function sealTexture(ctx: SetupContext, strap: string) {
  const { THREE } = ctx;
  const n = 320;
  const tex = new THREE.DataTexture(sealPixels(n, strap), n, n, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

export function cover(ctx: SetupContext, gui: Gui, texture: Texture, point: Position, size: number, font: FontStyle, custom: boolean) {
  const face = createGui(ctx, gui.unit);
  gui.put(face.root, point.x, point.y, 110);
  const image = texture.image as { width?: number; height?: number } | undefined;
  const ratio = (image?.width || 1) / (image?.height || 1);
  const w = Math.min(1, ratio) * size;
  const h = Math.min(1, 1 / ratio) * size;
  const q = face.quads(1, texture);
  q.rect(0, -w / 2, -h / 2, w, h);
  q.commit();
  if (!custom) {
    const mark = textLine(ctx, face, '?', font, size / 26, '#ffe8ae', 0, 0, size / 4);
    mark.object.position.z = 0.2;
  }
  return {
    update(visible: boolean, angle: number) {
      face.root.visible = visible;
      face.root.rotation.y = angle;
    },
    dispose: q.dispose,
  };
}

export function itemPicture(ctx: SetupContext, gui: Gui, item: ItemHandle | null | undefined, p: Position, size: number,
  view: 'model' | 'gui', font: FontStyle) {
  const group = new ctx.THREE.Object3D();
  gui.put(group, p.x, p.y, 115);
  if (item) {
    const model = item.single({ view });
    model.scale.setScalar(size * gui.unit * (view === 'model' && item.kind === 'block' ? 0.72 : 1));
    if (view === 'model') model.rotation.set(0.12, -0.29, 0);
    group.add(model);
  } else {
    // 缺图时用空心站位符，保留翻转与发光，商品名仍可辨识。
    const empty = textLine(ctx, gui, '◇', font, size * 0.07, '#a4979e', 0, 0, size * 0.65);
    group.add(empty.object);
    empty.object.position.z = 0;
  }
  return group;
}
