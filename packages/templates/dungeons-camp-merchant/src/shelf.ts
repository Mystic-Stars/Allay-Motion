import type { SetupContext } from '@allay/template-sdk';
import { countLabel } from '../../_lib/src/count-label';
import { slotStyle } from '../../_lib/src/dungeons/item-slot';
import { rarityColors } from '../../_lib/src/dungeons/rarity';
import { fontOf, num, str, type Gui, type Quads } from '../../_lib/src/gui-kit';
import { cover, itemPicture, textLine, type IconMap, type Texture } from './art';
import { CARD, type MerchantLayout, type TradeFrame, type TradePlan } from './trade';

function outline(q: Quads, x: number, y: number, w: number, h: number, light: string, alpha: number) {
  const s = 6;
  q.rect(0, x - s, y - s, w + 2 * s, s);
  q.rect(1, x - s, y + h, w + 2 * s, s);
  q.rect(2, x - s, y, s, h);
  q.rect(3, x + w, y, s, h);
  for (let i = 0; i < 4; i++) q.color(i, light, alpha);
}

// 六件货物的框、暗槽、价格栏合并绘制。未揭示的商品隐藏名字、稀有度、镀金和图标。
export function createShelf(ctx: SetupContext, gui: Gui, plan: TradePlan, layout: MerchantLayout,
  icons: IconMap, seal: Texture | null, custom: boolean, glow: Texture) {
  const { params } = ctx;
  const { merchant, selected } = plan;
  const { block, cards, stacked } = layout;
  const title = fontOf(params.titleFont);
  const body = { ...fontOf(params.bodyFont), bold: true };
  const backdrop = gui.quads(12, null, -25);
  const frame = gui.quads(6 * 7, null, -10);
  const highlight = gui.quads(5, null, 230);
  const lights = gui.quads(9, glow, -5);
  const accent = selected ? rarityColors(selected.rarity, selected.gilded) : null;
  const currency = icons.get(str(params.currency, '')) ?? null;
  const currencyColor = '#75ee8a';
  const active = cards[plan.buy]!;
  const mystery = str(params.mysteryLabel, '');
  const intensity = num(params.glow, 1);

  backdrop.rect(0, 0, 0, block.width, block.height);
  backdrop.color(0, '#100e13', 0.96);
  backdrop.rect(1, 0, 0, stacked ? block.width : 1254, stacked ? 960 : block.height);
  backdrop.color(1, merchant.face, 0.93);
  backdrop.rect(2, 76, 151, 1100, 3);
  backdrop.color(2, merchant.trim);
  backdrop.rect(3, 76, 151, 182, 4);
  backdrop.color(3, merchant.light);
  if (stacked) backdrop.rect(4, 0, 960, block.width, 4);
  else backdrop.rect(4, 1254, 0, 4, block.height);
  backdrop.color(4, merchant.trim, 0.53);
  backdrop.rect(5, 890, 47, 282, 76);
  backdrop.color(5, '#080b0a', 0.78);
  backdrop.rect(6, 890, 47, 4, 76);
  backdrop.color(6, currencyColor, 0.85);
  backdrop.rect(7, 0, 0, block.width, 6);
  backdrop.color(7, merchant.trim, 0.6);
  backdrop.rect(8, 0, block.height - 9, block.width, 9);
  backdrop.color(8, '#09080b');
  backdrop.commit();
  textLine(ctx, gui, plan.merchantName, title, 5.3, '#fffaf3', 78, 84, 770, 'left');

  const wallet = itemPicture(ctx, gui, currency, { x: 935, y: 85 }, 53, 'gui', title);
  const counter = countLabel(ctx, 6, title, 3.84 * gui.unit, currencyColor);
  gui.put(counter.group, 1067, 85, 205);
  const counterFit = Math.min(1, 165 * gui.unit / Math.max(1, counter.width));
  lights.rect(6, 785, 5, 466, 158);
  lights.color(6, currencyColor, 0.08);
  lights.rect(7, 0, 0, 860, 182);
  lights.color(7, merchant.trim, 0.22);
  lights.rect(8, active.x - 184, active.y - 235, 368, 368);

  const { width: w, height: h } = CARD;
  function paint(i: number, known: boolean) {
    const cell = cards[i]!;
    const entry = plan.goods[i];
    const x = cell.x - w / 2;
    const y = cell.y - h / 2;
    const color = entry && known ? slotStyle(entry.rarity, entry.gilded) : null;
    const start = 7 * i;
    frame.rect(start, x - 3, y + 4, w + 6, h + 5);
    frame.color(start, '#07060a', 0.9);
    frame.rect(start + 1, x, y, w, h);
    frame.color(start + 1, color?.frame ?? (entry ? merchant.trim : '#363039'));
    frame.rect(start + 2, x + 5, y + 5, w - 10, h - 10);
    frame.color(start + 2, color?.fillBottom ?? '#18161c');
    frame.rect(start + 3, x + 7, y + 7, w - 14, 202);
    frame.color(start + 3, color?.fillTop ?? merchant.face, entry ? 0.92 : 0.3);
    frame.rect(start + 4, x + 5, y + 208, w - 10, 48);
    frame.color(start + 4, '#161219', 0.95);
    frame.rect(start + 5, x + 5, y + 256, w - 10, 77);
    frame.color(start + 5, '#09090c', 0.88);
    frame.rect(start + 6, x + 2, y, w - 4, 2);
    frame.color(start + 6, '#fff7e8', entry ? 0.28 : 0.06);
    lights.rect(i, cell.x - 138, cell.y - 157, 276, 207);
    const tint = entry && known ? rarityColors(entry.rarity, entry.gilded).glow : merchant.light;
    lights.color(i, tint, entry ? 0.21 : 0);
  }

  const rows = plan.goods.map((item, i) => {
    const cell = cards[i]!;
    paint(i, i !== plan.buy || !plan.reveal);
    if (!item) return null;
    const image = itemPicture(ctx, gui, icons.get(item.id), { x: cell.x, y: cell.y + CARD.imageY }, CARD.picture, 'gui', title);
    const label = textLine(ctx, gui, item.name, body, 2.85, '#fffaf6', cell.x, cell.y + CARD.nameY, 300);
    const priceY = cell.y + CARD.priceY;
    const width = Math.min(175, String(item.price).length * 22);
    const affordable = plan.from >= item.price;
    const cost = textLine(ctx, gui, String(item.price), title, 3.58, affordable ? currencyColor : '#ff8080', cell.x + 26, priceY, 180);
    const coin = itemPicture(ctx, gui, currency, { x: cell.x - width / 2 - 12, y: priceY }, 39, 'gui', title);
    return { image, label, cost, coin };
  });
  frame.commit();
  const row = rows[plan.buy];
  const hidden = plan.reveal ? textLine(ctx, gui, mystery, body, 2.85, merchant.light, active.x, active.y + CARD.nameY, 300) : null;
  const wrapper = seal && plan.reveal ? cover(ctx, gui, seal, { x: active.x, y: active.y + CARD.imageY }, CARD.picture, title, custom) : null;
  const sold = selected ? textLine(ctx, gui, str(params.soldLabel, ''), body, 2.9, currencyColor, active.x, active.y + CARD.priceY, 280) : null;

  return {
    update(f: TradeFrame) {
      counter.show(f.balance, 1, 'center');
      counter.group.scale.setScalar(counterFit * (1 + 0.14 * f.balanceBounce));
      wallet.scale.setScalar(1 + 0.28 * f.balanceBounce);
      lights.color(6, currencyColor, 0.08 + 0.42 * f.balanceBounce);
      lights.color(8, accent?.glow ?? merchant.light, Math.min(1, f.glow * intensity * 0.9));
      if (row && selected) {
        paint(plan.buy, f.revealed);
        frame.commit();
        row.image.visible = f.revealed;
        row.image.rotation.y = f.itemAngle;
        row.image.scale.setScalar(f.itemScale);
        row.label.object.visible = f.revealed;
        const showPrice = !f.paid || f.priceFlash > 0;
        row.cost.object.visible = showPrice;
        row.coin.visible = showPrice;
        if (sold) sold.object.visible = !showPrice;
        if (hidden) hidden.object.visible = !f.revealed;
        wrapper?.update(!f.revealed, f.coverAngle);
        outline(highlight, active.x - w / 2, active.y - h / 2, w, h,
          f.denied ? '#ff787c' : f.paid && f.revealed ? accent!.glow : '#fffaf5', f.selected);
        highlight.rect(4, active.x - w / 2 + 5, active.y + 87, w - 10, 77);
        highlight.color(4, '#e4ffd5', 0.78 * f.priceFlash);
        highlight.commit();
      }
      lights.commit();
    },
    dispose() {
      wrapper?.dispose();
      for (const q of [backdrop, frame, highlight, lights]) q.dispose();
    },
  };
}
