import type { FontStyle, SetupContext } from '@allay/template-sdk';
import { createItemPanel, PANEL, parseSlot, parseStat } from '../../_lib/src/dungeons/item-panel';
import { RARITIES, rarityColors } from '../../_lib/src/dungeons/rarity';
import { fontOf, linesOf, num, str, type Gui } from '../../_lib/src/gui-kit';
import { cover, itemPicture, textLine, type IconMap, type Texture } from './art';
import type { MerchantLayout, TradeFrame, TradePlan } from './trade';

// 用当前字体的实际内容框约束共享面板的单行文字，避免长名字挤到模型或下一行。
function constrain(ctx: SetupContext, value: string, font: FontStyle, size: number, width: number) {
  const chars = [...value.replace(/\s+/g, ' ').trim()];
  if (!chars.length) return '';
  const fits = (s: string) => ctx.text.create({ text: s, font, size, align: 'left' }).width <= width;
  if (fits(chars.join(''))) return chars.join('');
  let lo = 0;
  let hi = chars.length;
  while (lo + 1 < hi) {
    const middle = Math.floor((lo + hi) / 2);
    if (fits(chars.slice(0, middle).join('') + '…')) lo = middle;
    else hi = middle;
  }
  return chars.slice(0, lo).join('') + '…';
}

function productInfo(ctx: SetupContext, gui: Gui, plan: TradePlan, layout: MerchantLayout, icons: IconMap) {
  const item = plan.selected;
  if (!item) return null;
  const { params } = ctx;
  const { art, detail, stacked } = layout;
  const k = gui.unit * detail.scale;
  const titleFont = fontOf(params.titleFont);
  const bodyFont = fontOf(params.bodyFont);
  const bold = { ...bodyFont, bold: true };
  const fit = (value: string, size: number, width: number, font?: FontStyle) => constrain(ctx, value, font ?? bold, size * k, width * k);
  const tags = str(params.rarityLabels, '').split('|');
  const stats = linesOf(params.stats, 3).map(parseStat).map((row) => ({
    ...row, text: fit(row.text, PANEL.stat.size, stacked ? 472 : 242, bodyFont),
  }));
  const bars = linesOf(params.bars, 3).map((line) => {
    const [key = '', value, diff] = line.split(/[,，]/);
    return {
      label: fit(key, PANEL.bars.labelSize, 162),
      value: Number.isFinite(Number(value)) ? Number(value) : 0,
      delta: Number.isFinite(Number(diff)) ? Number(diff) : 0,
    };
  });
  const slots = str(params.slots, '').split('\n', 3).map(parseSlot);
  for (const slot of slots) {
    if (slot.kind === 'chosen') slot.entry.name = fit(slot.entry.name, PANEL.enchant.labelSize, 166);
  }
  const info = createItemPanel(ctx, k, {
    name: fit(item.name, PANEL.name.size, 296, titleFont),
    rarity: item.rarity,
    rarityLabel: fit(tags[RARITIES.indexOf(item.rarity)] ?? '', PANEL.chip.size, 78),
    gilded: item.gilded,
    gildedLabel: fit(str(params.gildedText, ''), PANEL.chip.size, 72),
    power: item.power,
    better: item.power > num(params.compare, 0) && num(params.compare, 0) > 0,
    stats, bars, slots,
    description: fit(str(params.description, ''), PANEL.desc.size, stacked ? 424 : 292, bodyFont),
    enchantLabel: fit(str(params.enchantLabel, ''), PANEL.enchant.headSize, 520),
    emptyLabel: fit(str(params.emptyLabel, ''), PANEL.enchant.labelSize, 164),
    titleFont, bodyFont, item: null, art: 0,
  });
  gui.put(info.root, detail.x, detail.y, 15);
  const image = itemPicture(ctx, gui, icons.get(item.id), art, art.size, 'model', titleFont);
  return {
    update(f: TradeFrame) {
      info.root.visible = f.revealed;
      info.update(f.detailTime, 1);
      image.visible = f.revealed;
      image.rotation.y = f.itemAngle;
      image.scale.setScalar(f.itemScale);
    },
    dispose: info.dispose,
  };
}

export function createDetails(ctx: SetupContext, gui: Gui, plan: TradePlan, layout: MerchantLayout,
  icons: IconMap, seal: Texture | null, custom: boolean, glow: Texture) {
  const { params } = ctx;
  const { detail, button, art, stacked } = layout;
  const { selected, merchant } = plan;
  const title = fontOf(params.titleFont);
  const body = { ...fontOf(params.bodyFont), bold: true };
  const info = productInfo(ctx, gui, plan, layout, icons);
  const dx = detail.x;
  const k = detail.scale;
  const center = dx + 285 * k;
  const y = detail.y;
  const tint = selected ? rarityColors(selected.rarity, selected.gilded).glow : merchant.light;
  const intensity = num(params.glow, 1);
  const mystery = str(params.mysteryLabel, '');
  const secret = seal && plan.reveal ? cover(ctx, gui, seal, art, art.size, title, custom) : null;
  const hiddenLabels = [
    textLine(ctx, gui, selected ? mystery : str(params.emptyLabel, ''), title, 4.72 * k, '#fffcf7', dx, y + 135 * k, (stacked ? 515 : 293) * k, 'left'),
    textLine(ctx, gui, selected ? str(params.hiddenHint, '') : '', body, 2.84 * k, '#d5c9d7', dx, y + 337 * k, 545 * k, 'left'),
    textLine(ctx, gui, selected ? String(selected.price) : '', title, 5.5 * k, '#78e88e', center + 33 * k, y + 546 * k, 345 * k),
  ];
  const coin = itemPicture(ctx, gui, icons.get(str(params.currency, '')), {
    x: center - (Math.min(6, String(selected?.price ?? 0).length) * 18 + 13) * k, y: y + 546 * k,
  }, 58 * k, 'gui', title);
  const light = gui.quads(2, glow, 1);
  light.rect(0, art.x - art.size, art.y - art.size, art.size * 2, art.size * 2);
  light.rect(1, dx + 20 * k, y + 453 * k, 525 * k, 185 * k);
  const buttons = gui.quads(9, null, 3);
  const locked = textLine(ctx, gui, str(params.reserveLabel, ''), body, 3.3 * k, '#cabfcd', dx + 99 * k, button.y, 175 * k);
  const actions = ['buyLabel', 'soldLabel', 'shortLabel', 'emptyLabel'].map((key) =>
    textLine(ctx, gui, str(params[key], ''), body, 3.7 * k, '#ffffff', button.x, button.y, button.width - 42 * k));
  return {
    update(f: TradeFrame) {
      const hidden = !selected || !f.revealed;
      secret?.update(hidden, f.coverAngle);
      coin.visible = hidden && !!selected;
      for (const line of hiddenLabels) line.object.visible = hidden;
      info?.update(f);
      light.color(0, f.revealed ? tint : merchant.light, Math.min(1, intensity * (0.16 + 0.7 * f.glow)));
      light.color(1, '#66ee85', hidden && selected ? 0.14 + 0.42 * f.priceFlash : 0);
      light.commit();
      const index = !selected ? 3 : f.paid ? 1 : f.denied ? 2 : 0;
      const press = selected ? f.press * k * 6 : 0;
      const x = button.x + f.wobble * k;
      const cy = button.y + press;
      const left = x - button.width / 2;
      const top = cy - button.height / 2;
      const h = button.height;
      const w = button.width;
      const face = !selected ? '#463d4a' : f.paid ? '#2e644a' : f.denied ? '#80363c' : '#278342';
      buttons.rect(0, dx, button.y - h / 2, 198 * k, h + 6 * k);
      buttons.color(0, '#0b0b0e');
      buttons.rect(1, dx + 3 * k, button.y - h / 2 + 3 * k, 192 * k, h - 6 * k);
      buttons.color(1, '#443c49');
      buttons.rect(2, left - 3 * k, top - 3 * k, w + 6 * k, h + 14 * k - press);
      buttons.color(2, '#08090c');
      buttons.rect(3, left, top, w, h);
      buttons.color(3, face);
      buttons.rect(4, left, top, w, 5 * k);
      buttons.color(4, '#e3ffe4', 0.35);
      buttons.rect(5, left, top + h - 6 * k, w, 6 * k);
      buttons.color(5, '#000000', 0.42);
      buttons.rect(6, left, top, w, h);
      buttons.color(6, '#e1ffe1', 0.72 * f.priceFlash);
      buttons.rect(7, dx, y + 804 * k, PANEL.w * k, 2 * k);
      buttons.color(7, merchant.trim, 0.7);
      buttons.rect(8, dx, y + 412 * k, PANEL.w * k, 2 * k);
      buttons.color(8, merchant.trim, hidden ? 0.75 : 0);
      buttons.commit();
      locked.object.visible = !!selected;
      actions.forEach((line, i) => {
        line.object.visible = i === index;
        line.object.position.set(x * gui.unit, -cy * gui.unit, 220);
      });
    },
    dispose() {
      secret?.dispose();
      info?.dispose();
      buttons.dispose();
      light.dispose();
    },
  };
}
