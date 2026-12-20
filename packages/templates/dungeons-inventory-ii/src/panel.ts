// D026 的三栏共用参考坐标。文字按宿主实际测量的宽高放进各自的留白。
import type { FontStyle, ItemHandle, SetupContext } from '@allay/template-sdk';
import { glowTexture } from '../../_lib/src/dungeons/glow';
import { BAR_COLORS, barSegments } from '../../_lib/src/dungeons/item-panel';
import { RARITIES, rarityColors } from '../../_lib/src/dungeons/rarity';
import { fontOf, num, str, type Gui } from '../../_lib/src/gui-kit';
import { GRID, TABS, VIEW, type EquipmentPlan, type InventoryFrame, type InventoryLayout } from './layout';

const GOLD = '#f8d971';
const TEXT = '#fffdf6';
const MUTED = '#c3b9c4';

export function createPanel(ctx: SetupContext, gui: Gui, layout: InventoryLayout, plan: EquipmentPlan, item: ItemHandle | null) {
  const { params } = ctx;
  const { block, card, info, art, diameter } = layout;
  const { unit } = gui;
  const { chosen, previous } = plan;
  const title = fontOf(params.titleFont);
  const body = fontOf(params.bodyFont);
  const labels = (key: string) => str(params[key], '').split('|').map((s) => s.trim());
  const accent = chosen ? rarityColors(chosen.rarity, chosen.gilded) : rarityColors('common', false);
  const base = gui.quads(112, null, -20);
  const glow = glowTexture(ctx, 128, 0.07);
  const lights = gui.quads(5, glow, -12);
  const live = gui.quads(7, null, 6);
  let n = 0;
  function rect(x: number, y: number, w: number, h: number, color: string, opacity = 1) {
    base.rect(n, x, y, w, h);
    base.color(n++, color, opacity);
  }
  function label(value: string, font: FontStyle, size: number, x: number, y: number, maxWidth: number, color = TEXT, align: 'left' | 'center' | 'right' = 'center') {
    const text = value.replace(/\s+/g, ' ').trim();
    if (!text) return;
    const line = ctx.text.create({ text, font, size: size * unit, color, align });
    const scale = Math.min(1, maxWidth * unit / Math.max(1, line.width), size * 10 * unit / Math.max(1, line.height));
    line.object.scale.setScalar(scale);
    gui.put(line.object, x, y, 14);
    return line.object;
  }
  function plate(x: number, y: number, w: number, h: number, color: string) {
    rect(x, y + 5, w, h, '#060509', 0.84);
    rect(x, y, w, h, '#514852');
    rect(x + 2, y + 2, w - 4, h - 4, color);
    rect(x + 3, y + 2, w - 6, 3, '#706773', 0.48);
    rect(x + 3, y + h - 8, w - 6, 6, '#08070d', 0.76);
    for (const left of [x + 2, x + w - 34]) {
      rect(left, y, 32, 4, '#a69583');
      rect(left, y + h - 4, 32, 4, '#7d6a5a');
    }
  }

  rect(0, 0, block.width, block.height, '#090810', num(params.backdropOpacity, 0.73));
  plate(24, 32, 590, 1016, '#211e26');
  plate(638, 32, 634, 1016, '#141219');
  plate(card.x, card.y, card.w, card.h, '#201c24');
  for (const [x, w] of [[26, 586], [640, 630]] as const) {
    rect(x, 38, w, 88, '#342e38');
    rect(x, 126, w, 3, '#07060b');
    rect(x + 0.36 * w, 125, 0.28 * w, 4, GOLD);
  }
  label(str(params.gearTitle, ''), title, 4.7, 319, 82, 512);
  label(str(params.gridTitle, ''), title, 4.7, 955, 82, 540);
  const groups = labels('groupLabels');
  for (let i = 0; i < 3; i++) {
    const y = 162 + i * 222;
    rect(52, y - 2, 158, 3, '#6a5b5b');
    rect(428, y - 2, 158, 3, '#6a5b5b');
    label(groups[i] ?? '', body, 2.8, 319, y, 194, MUTED);
  }
  const tabs = labels('tabLabels');
  TABS.forEach((tab, i) => {
    const selected = tab === plan.tab;
    const x = GRID.x + i * GRID.pitch + 6;
    rect(x, 154, 128, 58, selected ? '#574839' : '#2f2a34');
    rect(x, 208, 128, selected ? 5 : 2, selected ? GOLD : '#544c57');
    label(tabs[i] ?? '', body, 2.65, x + 64, 182, 118, selected ? '#fff1b9' : MUTED);
  });
  rect(GRID.x, GRID.y, VIEW.width, VIEW.height, '#0b0a0d');
  if (plan.rows > GRID.rows) rect(1238, GRID.y, 6, VIEW.height, '#463c49');

  const powerColor = plan.after < plan.before ? '#ff6771' : '#63e6a0';
  const change = plan.after - plan.before;
  for (const [x, w] of [[50, 538], [668, 552]] as const) {
    rect(x, 826, w, 154, '#0e0c12');
    rect(x, 826, w, 3, '#524755');
    rect(x, 980, w, 2, '#3b333e');
  }
  label(str(params.powerLabel, ''), body, 3.4, 164, 903, 190, MUTED);
  rect(274, 853, 2, 94, '#453d49');
  const delta = label(change ? (change > 0 ? '+' : '') + change : '', title, 2.65, 420, 957, 172, powerColor);
  const actions = labels('actionLabels');
  const before = label(chosen ? actions[0] ?? '' : str(params.emptyLabel, ''), body, 2.7, 944, chosen ? 875 : 903, 480, MUTED);
  const after = label(actions[1] ?? '', body, 2.7, 944, 875, 480, '#83edac');
  if (chosen) label(labels('slotLabels')[plan.destination] ?? '', title, 4, 944, 926, 484);

  // 展示台的两道斜边在物品后面。光晕直径限定在详情卡内，宽屏与窄屏使用相同的颜色。
  const diamond = gui.quads(8, null, -5);
  gui.put(diamond.object, art.x, art.y, -5);
  diamond.object.rotation.z = Math.PI / 4;
  const space = Math.min(card.h, card.w);
  for (let i = 0; i < 2; i++) {
    const width = diameter / Math.SQRT2 - i * 11;
    const d = width / 2;
    const stroke = i === 0 ? 3 : 1.5;
    const index = i * 4;
    diamond.rect(index, -d, -d, width, stroke);
    diamond.rect(index + 1, -d, d - stroke, width, stroke);
    diamond.rect(index + 2, -d, -d + stroke, stroke, width - 2 * stroke);
    diamond.rect(index + 3, d - stroke, -d + stroke, stroke, width - 2 * stroke);
    for (let j = 0; j < 4; j++) diamond.color(index + j, accent.edge, i ? 0.21 : 0.38);
  }
  diamond.commit();
  const radius = Math.min(space / 2, art.size);
  lights.rect(0, art.x - radius, art.y - radius, 2 * radius, 2 * radius);
  lights.rect(1, art.x - art.size * 0.53, art.y + art.size * 0.43, art.size * 1.06, art.size * 0.18);
  lights.color(1, '#07050b', 0.83);
  lights.rect(2, 281, 828, 274, 152);
  lights.rect(3, 42, 44, 554, 80);
  lights.color(3, '#806775', 0.12);
  lights.rect(4, 665, 44, 578, 80);
  lights.color(4, '#806775', 0.12);
  const model = item?.single({ view: 'model' });
  if (model) gui.put(model, art.x, art.y, 160);

  const top = info.titleY;
  const center = info.x;
  const width = info.width;
  const compare = info.compareY;
  const left = center - width / 2;
  const right = center + width / 2;
  const trackWidth = width - 10;
  const maxPower = Math.max(chosen?.power ?? 0, previous?.power ?? 0, 1);
  const difference = (chosen?.power ?? 0) - (previous?.power ?? 0);
  if (chosen) {
    label(chosen.name, title, 5.05, center, top, width);
    const tags = labels('rarityLabels');
    const tier = tags[RARITIES.indexOf(chosen.rarity)] ?? '';
    const chipY = top + 53;
    const shift = chosen.gilded ? 84 : 0;
    rect(center - 78 - shift, chipY - 17, 156, 34, accent.color);
    label(tier, body, 2.45, center - shift, chipY, 144, '#151319');
    if (chosen.gilded) {
      rect(center + 6, chipY - 17, 156, 34, GOLD);
      label(tags[3] ?? '', body, 2.45, center + 84, chipY, 144, '#241c14');
    }
    label(chosen.trait, body, 2.9, center, layout.traitY, width, '#f0e7dc');
    const compareLabels = labels('compareLabels');
    for (let i = 0; i < 2; i++) {
      const y = compare + 98 * i;
      label(compareLabels[i] ?? '', body, 2.9, left + 5, y, width - 155, MUTED, 'left');
      label(String((i ? chosen : previous)?.power ?? '—'), title, 3.65, right - 5, y, 133, TEXT, 'right');
      rect(left + 5, y + 29, trackWidth, 11, BAR_COLORS.track);
    }
  } else {
    label(str(params.emptyLabel, ''), title, 4.3, center, top, width, MUTED);
  }
  base.commit();

  return {
    update(f: InventoryFrame) {
      if (before) before.visible = !f.equipped;
      if (after) after.visible = f.equipped;
      if (delta) delta.visible = f.equipped;
      if (model) {
        const size = art.size * unit * (item?.kind === 'block' ? 0.69 : 1);
        model.scale.setScalar(size * (1 + 0.08 * f.bounce));
        model.rotation.set(0.14, -0.42 + 0.21 * f.focus + 0.12 * f.bounce, 0);
        model.position.y = (-art.y + 8 * f.focus + 12 * f.bounce) * unit;
      }
      lights.color(0, accent.glow, chosen ? 0.13 + f.focus * 0.09 + f.flash * 0.14 : 0);
      lights.color(2, powerColor, f.pulse * 0.56);
      lights.commit();
      if (plan.rows > GRID.rows) {
        live.rect(0, 1236, GRID.y + f.scroll * GRID.rows / plan.rows, 10, VIEW.height * GRID.rows / plan.rows);
        live.color(0, '#cab89b');
      }
      if (chosen) {
        const old = previous?.power ?? 0;
        // 共有部分白色，多出的长度只加给较长的一行，红绿分别表示损失和提升。
        const parts = barSegments({ label: '', value: Math.min(old, chosen.power) / maxPower, delta: difference / maxPower }, trackWidth, f.focus);
        for (let i = 0; i < 2; i++) {
          live.rect(i + 1, left + 5, compare + 29 + 98 * i, parts.value, 11);
          live.color(i + 1, BAR_COLORS.value);
        }
        live.rect(3, left + 5 + parts.deltaStart, compare + 29 + (parts.up ? 98 : 0), parts.delta, 11);
        live.color(3, parts.up ? BAR_COLORS.up : BAR_COLORS.down);
        live.rect(4, 668, 976, 552, 4);
        live.color(4, f.equipped ? '#8df6af' : accent.glow, 0.85 * f.highlight);
        live.rect(5, 50, 976, 538, 4);
        live.color(5, powerColor, f.pulse);
        live.rect(6, card.x + 12, card.y + 4, card.w - 24, 4);
        live.color(6, accent.edge, 0.6 + 0.4 * f.focus);
      }
      live.commit();
    },
    dispose() {
      for (const batch of [base, lights, diamond, live]) batch.dispose();
      glow.dispose();
    },
  };
}
