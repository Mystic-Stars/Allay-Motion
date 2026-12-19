import type { ItemHandle, SetupContext } from '@allay/template-sdk';
import { countLabel } from '../../_lib/src/count-label';
import { GILDED, RARITIES, rarityColors, readRarity } from '../../_lib/src/dungeons/rarity';
import { bool, fontOf, str, type Gui } from '../../_lib/src/gui-kit';
import { centered, type Palette } from './effects';
import { label } from './slots';
import { CARD, type EnchantFrame, type Plan } from './timeline';

type Texture = InstanceType<SetupContext['THREE']['Texture']>;

export function enchantPanel(ctx: SetupContext, gui: Gui, plan: Plan, palette: Palette, item: ItemHandle | null, glow: Texture, point: Texture) {
  const { params } = ctx;
  const { width, height, button } = CARD;
  const title = fontOf(params.titleFont);
  const body = { ...fontOf(params.bodyFont), bold: true };
  const rarity = readRarity(params.rarity);
  const gilded = bool(params.gilded, false);
  const style = rarityColors(rarity, gilded);
  const plate = gui.quads(40, null, -5);
  const light = gui.quads(3, glow, -4);
  let pos = 0;
  function rect(x: number, y: number, w: number, h: number, hex: string, alpha = 1) {
    plate.rect(pos, x, y, w, h);
    plate.color(pos++, hex, alpha);
  }
  // 外缘有一层窄亮面和一层下沉的暗缝，横线在标题两侧收住。
  rect(0, 0, width, height, '#08070b');
  rect(3, 3, width - 6, height - 9, palette.seam);
  rect(5, 5, width - 10, height - 16, palette.face);
  rect(8, 8, width - 16, 198, palette.header);
  rect(8, 206, width - 16, 5, '#0c0910');
  rect(8, 211, width - 16, 2, palette.seam);
  rect(50, 263, 245, 2, palette.seam);
  rect(805, 263, 245, 2, palette.seam);
  rect(60, 669, 980, 2, palette.seam);
  rect(35, 700, 1030, 180, palette.inset);
  rect(35, 700, 1030, 3, '#0a0810');
  rect(35, 877, 1030, 3, palette.seam, 0.6);
  rect(786, 35, 2, 141, palette.seam);
  rect(45, 29, 155, 155, style.edge);
  rect(49, 33, 147, 147, style.back);
  rect(232, 65, 148, 32, style.color);
  if (gilded) rect(392, 65, 148, 32, GILDED.color);
  for (const x of [10, width - 54]) {
    for (const y of [10, height - 20]) {
      rect(x, y, 44, 4, palette.gold, 0.65);
      rect(x === 10 ? 10 : width - 14, y === 10 ? 10 : y - 40, 4, 44, palette.gold, 0.65);
    }
  }
  plate.commit();
  light.rect(0, 50, 34, 145, 145);
  light.color(0, style.glow, 0.34);
  light.rect(1, 4, 212, width - 8, 450);
  light.color(1, palette.violet, 0.09);
  light.rect(2, 42, 705, 180, 171);
  light.color(2, palette.violet, plan.entry ? 0.26 : 0);
  light.commit();

  const tag = str(params.rarityLabels, '').split('|')[RARITIES.indexOf(rarity)] ?? '';
  label(ctx, gui, tag, body, 2.35, '#140f16', 306, 81, 132);
  if (gilded) label(ctx, gui, str(params.gildedText, ''), body, 2.35, '#140f16', 466, 81, 132);
  label(ctx, gui, str(params.name, ''), title, 4.75, '#ffffff', 232, 141, 515, 'left');
  label(ctx, gui, str(params.pointsLabel, ''), body, 2.55, '#e4cfed', 928, 59, 221);
  label(ctx, gui, str(params.heading, ''), title, 4.2, '#ffffff', 550, 264, 443);
  const counter = countLabel(ctx, 4, title, 5.2 * gui.unit, '#ffffff');
  gui.put(counter.group, 983, CARD.point.y, 12);
  const fit = Math.min(1, 138 * gui.unit / Math.max(1, counter.width));

  // 物品位是正对镜头的方格。学会第一阶时切到引擎提供的同一件物品的附魔视图。
  const glint = bool(params.glint, true);
  const plain = item?.single({ view: 'gui', glint: false });
  const enchanted = glint ? item?.single({ view: 'gui', glint: true }) : null;
  for (const model of [plain, enchanted]) {
    if (!model) continue;
    gui.put(model, 122, 106, 86);
    model.scale.setScalar(113 * gui.unit);
  }

  const caption = plan.entry?.name || str(params.emptyLabel, '');
  label(ctx, gui, caption, title, 3.85, '#fff7e8', 229, 749, 435, 'left');
  const tiers = str(params.tiers, '').split('|', 4);
  const descriptions = str(params.benefits, '').split('\n', 3);
  const tierLabels = tiers.map((name) => label(ctx, gui, name, body, 2.65, palette.gold, 229, 794, 435, 'left'));
  const benefits = descriptions.map((line) => label(ctx, gui, line, fontOf(params.bodyFont), 2.55, '#d4ccdc', 229, 835, 440, 'left'));

  const action = gui.quads(5, null, 3);
  const messages = [
    ['ready', 'upgradeLabel'], ['short', 'shortLabel'], ['empty', 'emptyLabel'], ['done', 'doneLabel'], ['max', 'maxLabel'],
  ] as const;
  const statusText = messages.map(([key, param]) => ({
    key,
    row: label(ctx, gui, str(params[param], ''), body, 3.2, '#ffffff', button.x, button.y, 280),
  }));
  const costIcon = gui.quads(1, point, 10);
  const costValue = label(ctx, gui, String(plan.cost), title, 3.3, '#fff4cf', button.x + 22, button.y + 24, 48);

  return {
    update(frame: EnchantFrame) {
      const lit = glint && frame.level > 0;
      if (plain) plain.visible = !lit;
      if (enchanted) enchanted.visible = lit;
      counter.show(frame.points, 1, 'center');
      counter.group.scale.setScalar(fit * (1 - 0.09 * frame.pulse));
      tierLabels.forEach((row, i) => { row.object.visible = !!plan.entry && i === frame.level; });
      benefits.forEach((row, i) => { row.object.visible = !!plan.entry && i === Math.max(0, frame.level - 1); });
      const offer = frame.status === 'ready' || frame.status === 'short';
      const failed = frame.status === 'short';
      const x = button.x + 12 * frame.shake;
      const y = button.y + 6 * frame.press;
      const left = x - button.w / 2;
      const top = y - button.h / 2;
      const color = failed ? '#803348' : frame.status === 'ready' ? '#753daf' : frame.status === 'empty' ? '#443c49' : '#337458';
      action.rect(0, left - 3, top - 3, button.w + 6, button.h + 11 - 6 * frame.press);
      action.color(0, '#0a0710');
      action.rect(1, left, top, button.w, button.h);
      action.color(1, color);
      action.rect(2, left, top, button.w, 5);
      action.color(2, '#ffffff', 0.27);
      action.rect(3, left, top + button.h - 7, button.w, 7);
      action.color(3, '#000000', 0.28);
      action.rect(4, left + 1, top + 1, button.w - 2, button.h - 2);
      action.color(4, palette.gold, 0.48 * (1 - frame.burst) ** 3);
      action.commit();
      for (const status of statusText) {
        status.row.object.visible = frame.status === status.key;
        status.row.object.position.set(x * gui.unit, -(y - (offer ? 19 : 0)) * gui.unit, 12);
      }
      costIcon.object.visible = offer;
      costValue.object.visible = offer;
      costValue.object.position.set((x + 22) * gui.unit, -(y + 24) * gui.unit, 12);
      centered(costIcon, 0, { x: x - 15, y: y + 23 }, 37);
      costIcon.commit();
    },
    dispose() {
      for (const q of [plate, light, action, costIcon]) q.dispose();
    },
  };
}
