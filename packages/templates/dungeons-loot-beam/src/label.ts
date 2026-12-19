import type { SetupContext } from '@allay/template-sdk';
import { rarityColors, type Rarity } from '../../_lib/src/dungeons/rarity';
import { createGui, fontOf, num, str } from '../../_lib/src/gui-kit';
import { FIELD } from './layout';

// 名牌在屏幕空间排版。先留出战力和菱形标志的宽度，长名字只等比缩小自身。
export function lootLabel(ctx: SetupContext, rarity: Rarity, gilded: boolean) {
  const { params } = ctx;
  const colors = rarityColors(rarity, gilded);
  const gui = createGui(ctx, 1);
  const title = ctx.text.create({
    text: str(params.name, '').replace(/[\r\n]+/g, ' ').trim(),
    size: 3.8, color: colors.glow, align: 'left', font: fontOf(params.nameFont),
  });
  const power = ctx.text.create({
    text: String(Math.round(num(params.power, 28))),
    size: 3.25, color: '#ffffff', align: 'right', font: fontOf(params.powerFont),
  });
  const powerScale = Math.min(1, 92 / Math.max(1, power.width), 30 / Math.max(1, power.height));
  const rightWidth = 32 + power.width * powerScale;
  const titleScale = Math.min(1, (436 - rightWidth) / Math.max(1, title.width), 34 / Math.max(1, title.height));
  const titleWidth = title.width * titleScale;
  const half = Math.ceil((titleWidth + rightWidth + (titleWidth > 0 ? 77 : 40)) / 2);
  const split = half - 20 - rightWidth;
  const band = gui.quads(9, null, 0);
  band.rect(0, -half - 3, -31, 2 * half + 6, 66);
  band.color(0, '#07060c', 0.65);
  band.rect(1, -half, -30, 2 * half, 60);
  band.color(1, colors.back, 0.97);
  band.rect(2, -half, -30, 2 * half, 2);
  band.color(2, colors.edge, 0.78);
  band.rect(3, -half, 26, 2 * half, 4);
  band.color(3, colors.edge);
  for (const [i, x] of [-half, half - 4].entries()) {
    band.rect(4 + i, x, -30, 4, 60);
    band.color(4 + i, colors.edge);
    band.rect(6 + i, x, -30, 4, 8);
    band.color(6 + i, '#ffffff', 0.62);
  }
  if (titleWidth > 0) {
    band.rect(8, split - 17, -16, 2, 32);
    band.color(8, colors.edge, 0.6);
  }
  band.commit();

  const point = gui.quads(1, null, -0.1);
  point.rect(0, -10, -10, 20, 20);
  point.color(0, colors.edge);
  point.object.rotation.z = Math.PI / 4;
  point.object.position.y = -29;
  point.commit();
  const gem = gui.quads(2, null, 0.2);
  gem.rect(0, -7, -7, 14, 14);
  gem.color(0, colors.edge);
  gem.rect(1, -3.5, -3.5, 7, 7);
  gem.color(1, '#fff9ea');
  gem.object.rotation.z = Math.PI / 4;
  gem.object.position.x = split + 10;
  gem.commit();
  title.object.scale.setScalar(titleScale);
  power.object.scale.setScalar(powerScale);
  gui.put(title.object, -half + 20, 0, 0.5);
  gui.put(power.object, half - 20, 0, 0.5);
  return {
    root: gui.root,
    update(alpha: number) {
      gui.root.visible = alpha > 0;
      gui.root.position.set(0, FIELD.labelY - 17 * (1 - alpha), 280);
      for (const part of [band, point, gem, title, power]) part.setOpacity(alpha);
    },
    dispose() {
      band.dispose();
      point.dispose();
      gem.dispose();
    },
  };
}
