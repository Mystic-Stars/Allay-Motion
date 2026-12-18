import type { SetupContext } from '@allay/template-sdk';
import { str, type Gui } from '../gui-kit';

// 仅取本地贴图。未选择、资源栈缺图时用原创像素头像，沿用相同的方形占位。
export async function portrait(ctx: SetupContext, gui: Gui, key: string, x: number, y: number, size: number, variant: number) {
  const id = str(ctx.params[key], '');
  const texture = id ? await ctx.resources.texture(id, { optional: true }) : null;
  const face = gui.quads(texture ? 1 : 64, texture, 2);
  if (texture) {
    face.rect(0, x, y, size, size);
    face.uv(0, 0, 0, 1, 1);
    face.color(0, '#FFFFFF');
  } else {
    const colors = [
      ['#321642', '#8048B8', '#CE79C8', '#FFD5AF', '#342441', '#E39984'],
      ['#113844', '#236B76', '#6ED8C2', '#FFCE9B', '#1A2930', '#E59966'],
      ['#532A24', '#A94824', '#FFAA51', '#FFDB9F', '#422323', '#E19A65'],
    ][variant]!;
    const pixels = ['01111110', '12222121', '11212111', '13313331', '13433431', '53433435', '53333335', '05555550'];
    const cell = size / 8;
    for (let i = 0; i < 64; i++) {
      const row = Math.floor(i / 8), col = i % 8;
      face.rect(i, x + col * cell, y + row * cell, cell, cell);
      face.color(i, colors[Number(pixels[row]![col])]!);
    }
  }
  face.commit();
  return face;
}
