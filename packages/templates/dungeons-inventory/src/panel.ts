// 三个分区共用一层暗色底，竖屏与方屏把物品模型放在详情左侧。
import type { FontStyle, ItemHandle, SetupContext } from '@allay/template-sdk';
import { countLabel } from '../../_lib/src/count-label';
import { glowTexture } from '../../_lib/src/dungeons/glow';
import { createItemPanel, PANEL, parseSlot, parseStat } from '../../_lib/src/dungeons/item-panel';
import { GILDED, rarityColors } from '../../_lib/src/dungeons/rarity';
import { fontOf, linesOf, num, str, type Gui } from '../../_lib/src/gui-kit';
import { TABS, type InventoryFrame, type InventoryLayout, type Loadout } from './layout';

type Texture = InstanceType<SetupContext['THREE']['Texture']>;

function portraitSize(tex: Texture) {
  const image = tex.image as { width?: number; height?: number } | undefined;
  const aspect = (image?.width ?? 1) / (image?.height || 1);
  const ratio = Number.isFinite(aspect) && aspect > 0 ? aspect : 1;
  const height = Math.min(414, 218 / ratio);
  return { width: height * ratio, height };
}

export function createBackdrop(ctx: SetupContext, gui: Gui, layout: InventoryLayout, state: Loadout, portrait: Texture | null) {
  const { params } = ctx;
  const { block, stacked, art } = layout;
  const { width, height } = block;
  const title = fontOf(params.titleFont);
  const body = fontOf(params.bodyFont);
  const bg = gui.quads(48, null, -20);
  const glow = glowTexture(ctx, 128, 0.06);
  const lights = gui.quads(4, glow, -10);
  const image = portrait ? gui.quads(1, portrait, -1) : null;
  let n = 0;
  function rect(x: number, y: number, w: number, h: number, color: string, alpha = 1) {
    bg.rect(n, x, y, w, h);
    bg.color(n++, color, alpha);
  }
  function label(text: string, font: FontStyle, size: number, x: number, y: number, limit: number, color = '#ffffff') {
    if (!text.trim()) return;
    const t = ctx.text.create({ text, font, size: size * gui.unit, color, align: 'center' });
    t.object.scale.setScalar(Math.min(1, limit * gui.unit / Math.max(1, t.width), size * 10 * gui.unit / Math.max(1, t.height)));
    gui.put(t.object, x, y, 4);
  }
  const equipped = { ...body, bold: true };
  rect(0, 0, width, height, '#17151b', num(params.backdropOpacity, 0.95));
  rect(0, 0, 596, 974, '#231e24', 0.84);
  rect(596, 0, 660, 974, '#0d0b10', 0.68);
  for (const x of [596, 1256]) {
    rect(x, 0, 2, 974, '#63545b', 0.54);
    rect(x + 2, 0, 3, 974, '#08070b', 0.8);
  }
  rect(0, 974, width, 2, '#837785', 0.5);
  rect(0, height - 7, width, 7, '#09080d', 0.9);
  rect(46, 114, 508, 2, '#756872', 0.62);
  rect(46, 750, 508, 2, '#756872', 0.62);
  rect(46, 790, 508, 135, '#0d0b11', 0.68);
  rect(299, 807, 2, 100, '#6a5964', 0.7);
  if (stacked) rect(0, 976, width, height - 976, '#231f27', 0.5);
  lights.rect(0, 84, 90, 430, 710);
  lights.color(0, '#9a7475', 0.2);
  lights.rect(1, 172, 630, 256, 65);
  lights.color(1, '#b598a1', 0.28);
  const accent = state.chosen ? rarityColors(state.chosen.rarity, state.chosen.gilded).glow : '#ffffff';
  lights.rect(2, art.x - art.size, art.y - art.size, 2 * art.size, 2 * art.size);
  lights.color(2, accent, state.chosen ? 0.14 : 0);
  lights.rect(3, 275, 760, 300, 185);
  lights.color(3, state.after >= state.before ? '#66ea93' : '#ff5564', 0);
  lights.commit();
  if (portrait && image) {
    const size = portraitSize(portrait);
    image.rect(0, 300 - size.width / 2, 663 - size.height, size.width, size.height);
    image.commit();
  }
  label(str(params.heroLabel, ''), title, 4.7, 300, 67, 500);
  label(str(params.equipmentLabel, ''), equipped, 2.65, 114, 167, 180, '#d6ced2');
  label(str(params.artifactLabel, ''), equipped, 2.65, 488, 167, 180, '#d6ced2');
  label(str(params.levelLabel, ''), equipped, 2.35, 172, 824, 208, '#b9adb6');
  label(String(num(params.level, 27)), title, 5.4, 172, 877, 208);
  label(str(params.powerLabel, ''), equipped, 2.35, 427, 824, 208, '#b9adb6');
  const counter = countLabel(ctx, 4, title, 5.4 * gui.unit, '#ffffff');
  gui.put(counter.group, 427, 877, 5);
  const fitPower = Math.min(1, 178 * gui.unit / Math.max(1, counter.width));
  label(str(params.gridLabel, ''), title, 4.7, 925, 67, 580);
  const tabs = str(params.tabLabels, '').split('|');
  TABS.forEach((tab, i) => {
    const active = tab === state.tab;
    const x = 624 + i * 123;
    rect(x, 118, 113, 59, active ? '#5c4c42' : '#2c282f');
    rect(x, 175, 113, active ? 5 : 2, active ? '#ffe796' : '#514650');
    label(tabs[i] ?? '', equipped, 2.45, x + 56.5, 147, 103, active ? '#fff0b0' : '#bfb6bc');
  });
  bg.commit();
  return {
    update(frame: InventoryFrame) {
      counter.show(frame.power, 1, 'center');
      counter.group.position.y = -(877 - 7 * frame.powerPulse) * gui.unit;
      counter.group.scale.setScalar(fitPower * (1 + 0.22 * frame.powerPulse));
      lights.color(3, state.after >= state.before ? '#66ea93' : '#ff5564', frame.powerPulse * 0.6);
      lights.commit();
    },
    dispose() {
      bg.dispose();
      lights.dispose();
      glow.dispose();
      image?.dispose();
    },
  };
}

// 共享面板的属性和标签使用固定行距。按选中字体量实际宽度，过长的行在字符边界省略。
function fitLine(ctx: SetupContext, font: FontStyle, size: number, width: number, value: string) {
  const text = value.replace(/\s+/g, ' ').trim();
  const fits = (line: string) => ctx.text.create({ text: line, font, size, align: 'left' }).width <= width;
  if (!text || fits(text)) return text;
  const chars = [...text];
  let lo = 0;
  let hi = chars.length;
  while (lo + 1 < hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (fits(chars.slice(0, mid).join('') + '…')) lo = mid;
    else hi = mid;
  }
  return chars.slice(0, lo).join('') + '…';
}

export function createDetails(ctx: SetupContext, gui: Gui, layout: InventoryLayout, state: Loadout, item: ItemHandle | null) {
  const gear = state.chosen;
  if (!gear) return null;
  const { params } = ctx;
  const { detail, art } = layout;
  const titleFont = fontOf(params.titleFont);
  const bodyFont = fontOf(params.bodyFont);
  const bold = { ...bodyFont, bold: true };
  const k = gui.unit * detail.scale;
  const fit = (value: string, size: number, width: number, font?: FontStyle) => fitLine(ctx, font ?? bold, size * k, width * k, value);
  const former = state.equipped[state.destination];
  const labels = str(params.rarityLabels, '').split('|');
  const index = gear.rarity === 'rare' ? 1 : gear.rarity === 'unique' ? 2 : 0;
  const slots = str(params.slots, '').split('\n', 3).map(parseSlot);
  for (const slot of slots) {
    if (slot.kind === 'chosen') slot.entry.name = fit(slot.entry.name, PANEL.enchant.labelSize, 169);
  }
  const description = linesOf(params.description, 2).map((line) => fit(line, PANEL.desc.size, 418, bodyFont)).join('\n');
  const stats = linesOf(params.stats, 3).map(parseStat).map((s) => ({
    ...s, text: fit(s.text, PANEL.stat.size, layout.stacked ? 480 : 242, bodyFont),
  }));
  const bars = linesOf(params.bars, 3).map((row) => {
    const [label = '', value, delta] = row.split(/[,，]/);
    return {
      label: fit(label, PANEL.bars.labelSize, PANEL.bars.w),
      value: Number.isFinite(Number(value)) ? Number(value) : 0,
      delta: Number.isFinite(Number(delta)) ? Number(delta) : 0,
    };
  });
  const details = createItemPanel(ctx, k, {
    name: fit(gear.name || gear.id.split(':')[1]!.replace(/_/g, ' '), PANEL.name.size, 300, titleFont),
    rarity: gear.rarity, gilded: gear.gilded,
    rarityLabel: fit(labels[index] ?? '', PANEL.chip.size, 84),
    gildedLabel: fit(str(params.gildedText, ''), PANEL.chip.size, 78),
    power: gear.power, better: !!former && gear.power > former.power,
    stats, description, bars, slots, titleFont, bodyFont,
    enchantLabel: fit(str(params.enchantLabel, ''), PANEL.enchant.headSize, 490),
    emptyLabel: fit(str(params.emptyLabel, ''), PANEL.enchant.labelSize, 165),
    item: null, art: 0,
  });
  gui.put(details.root, detail.x, detail.y, 10);

  // 展示图能看到侧壁，和背包里的正面小图分开建模。
  const model = item?.single({ view: 'model' });
  if (model) gui.put(model, art.x, art.y, 75);
  const trim = gui.quads(2, null, 8);
  trim.rect(0, detail.x, detail.y + 540 * detail.scale, PANEL.w * detail.scale, 2);
  trim.color(0, '#736474', 0.48);
  trim.rect(1, detail.x, detail.y + 806 * detail.scale, PANEL.w * detail.scale, 3);
  trim.color(1, gear.gilded ? GILDED.color : rarityColors(gear.rarity, false).color, 0.75);
  trim.commit();
  return {
    update(frame: InventoryFrame, since: number) {
      details.update(since, 1);
      if (model) {
        const size = art.size * gui.unit * (1 + 0.04 * frame.recoil);
        model.scale.setScalar(size * (item?.kind === 'block' ? 0.7 : 1));
        model.rotation.set(0.14, -0.32 + 0.11 * frame.focus, 0);
      }
    },
    dispose() {
      details.dispose();
      trim.dispose();
    },
  };
}
