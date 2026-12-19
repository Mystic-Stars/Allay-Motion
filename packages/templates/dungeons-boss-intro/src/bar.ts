// D024 只接 D011 的满血登场段。复用同一份内置渐变、圆点和顶部定位，缺图按 D0 的色标生成。
import type { SetupContext } from '@allay/template-sdk';
import { createGui, fontOf, num, rgbOf, str } from '../../_lib/src/gui-kit';
import { BAR, barSlice, textFit, type IntroFrame, type IntroLayout } from './layout';

type Texture = InstanceType<SetupContext['THREE']['Texture']>;

function fallback(ctx: SetupContext, dot: boolean) {
  const { THREE } = ctx;
  const width = dot ? 24 : 128;
  const height = dot ? 24 : 1;
  const pixels = new Uint8Array(width * height * 4);
  const ramp = [[247, 73, 53], [205, 34, 42], [173, 11, 49]];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const offset = (y * width + x) * 4;
      if (dot) {
        const r = Math.hypot(x - 11.5, y - 11.5);
        pixels.set(r <= 8 ? [244, 244, 244, 255] : [58, 26, 30, r <= 10 ? 255 : 0], offset);
      } else {
        const u = 2 * x / (width - 1);
        const j = u < 1 ? 0 : 1;
        for (let c = 0; c < 3; c++) {
          pixels[offset + c] = Math.round(ramp[j]![c]! * (1 - (u - j)) + ramp[j + 1]![c]! * (u - j));
        }
        pixels[offset + 3] = 255;
      }
    }
  }
  const texture = new THREE.DataTexture(pixels, width, height, THREE.RGBAFormat, THREE.UnsignedByteType);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.minFilter = texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

export async function introBar(ctx: SetupContext, layout: IntroLayout, name: string) {
  const block = layout.bar;
  if (!block) return null;
  const { params } = ctx;
  const created: Texture[] = [];
  const load = async (id: string, dot: boolean) => {
    const texture = id ? await ctx.resources.texture(id, { optional: true, filter: 'linear' }) : null;
    if (texture) return texture;
    const generated = fallback(ctx, dot);
    created.push(generated);
    return generated;
  };
  const phases = Math.min(6, Math.max(1, Math.round(num(params.phases, 3))));
  const [fill, tick] = await Promise.all([
    load(str(params.barFill, 'allay:dungeons/boss/bar_fill'), false),
    phases > 1 ? load(str(params.barTick, 'allay:dungeons/boss/bar_tick'), true) : null,
  ]);
  const gui = createGui(ctx, block.k);
  gui.root.position.set(block.x(0), block.y(0), 30);
  const strip = gui.quads(1, fill);
  const dots = tick ? gui.quads(phases - 1, tick, 0.6) : null;
  strip.object.renderOrder = 10;
  if (dots) dots.object.renderOrder = 11;
  const label = name ? ctx.text.create({
    text: name, align: 'center', font: fontOf(params.barFont),
    color: rgbOf(params.barNameColor, '#FFFFFF'), size: BAR.nameSize * block.k,
  }) : null;
  if (label) {
    label.object.scale.setScalar(textFit(label.width, label.height, BAR.width * block.k, 42 * block.k));
    gui.put(label.object, BAR.width / 2, BAR.nameY, 1);
    label.object.traverse(node => { node.renderOrder = 12; });
  }
  return {
    root: gui.root,
    update(frame: IntroFrame) {
      gui.root.visible = frame.barAlpha > 0;
      const { left, right, dots: slices } = barSlice(frame.bar, phases);
      strip.rect(0, left, BAR.y, right - left, BAR.h);
      strip.uv(0, left / BAR.width, 0, right / BAR.width, 1);
      strip.setOpacity(frame.barAlpha);
      strip.commit();
      if (dots) {
        slices.forEach(({ from, to, u, v }, i) => {
          if (to <= from) return dots.hide(i);
          dots.rect(i, from, BAR.y + (BAR.h - BAR.dot) / 2, to - from, BAR.dot);
          dots.uv(i, u, 0, v, 1);
        });
        dots.setOpacity(frame.barAlpha);
        dots.commit();
      }
      label?.setOpacity(frame.bar * frame.barAlpha);
    },
    dispose() {
      strip.dispose();
      dots?.dispose();
      for (const texture of created) texture.dispose();
    },
  };
}
