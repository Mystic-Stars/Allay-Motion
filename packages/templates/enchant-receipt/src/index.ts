// C310。面板独立缩放，光标从画面下方进入，确认后清空报价并切换物品实例。
import type { TemplateModule } from '@allay/template-sdk';
import { createGui, fontOf, num, str } from '../../_lib/src/gui-kit';
import { enchantmentBook, enchantmentCursor, enchantmentFont } from '../../_lib/src/enchantment-book';
import { recipeClock, recipeInk } from '../../_lib/src/recipe-grid';
import { loadPiece, pieceBatch } from '../../_lib/src/ui-piece';
import { badgePosition, EVENT, PANEL, receipt, ROW, SEG, SLOTS, stateAt } from './layout';

const ATLAS = 'minecraft:gui/container/enchanting_table';
const SPRITES = 'minecraft:gui/sprites/container/enchanting_table/';

const template: TemplateModule = {
  async setup(ctx) {
    const { THREE, stage, params, scene } = ctx;
    const keepers: { dispose(): void }[] = [];
    const keep = <T extends { dispose(): void }>(v: T) => (keepers.push(v), v);
    const clock = recipeClock(ctx, SEG);
    const fit = Math.min(stage.width / (stage.width > stage.height ? 1280 : 950), stage.height / 720);
    const gui = createGui(ctx, 1);
    const panel = new THREE.Group();
    scene.add(panel);
    panel.add(gui.root);
    gui.root.position.set(-PANEL.cx, PANEL.cy, 0);

    // 四角各退两阶，左右两条高光和下沿的深边为 10 px。
    const border = keep(gui.quads(26, null, -100));
    const { rect } = recipeInk(border);
    const { left, top, right, bottom } = PANEL;
    const w = right - left, h = bottom - top;
    rect(left - 5, top + 5, w + 10, h - 10, '#000000');
    rect(left + 5, top - 5, w - 10, h + 10, '#000000');
    rect(left, top, w, h, '#000000');
    rect(left + 5, top, w - 10, h, '#555555');
    rect(left, top + 5, w, h - 10, '#555555');
    rect(left + 5, top, w - 15, 10, '#FFFFFF');
    rect(left, top + 5, 10, h - 15, '#FFFFFF');
    rect(left + 5, top + 5, 10, 10, '#FFFFFF');
    rect(right - 10, top + 5, 10, 5, '#C5C5C5');
    rect(left + 10, top + 10, w - 20, h - 20, '#C5C5C5');
    for (const x of [SLOTS.item, SLOTS.material]) {
      const s = SLOTS.size, edge = s / 18, l = x - s / 2, t = SLOTS.y - s / 2;
      rect(l, t, s, s, '#8B8B8B');
      rect(l, t, s - edge, s - edge, '#373737');
      rect(l + edge, t + edge, s - edge, s - edge, '#FFFFFF');
      rect(l + edge, t + edge, s - 2 * edge, s - 2 * edge, '#8B8B8B');
    }
    rect(512, 228, 506.5, 269.5, '#FFFFFF');
    border.commit();
    const title = str(params.title, '').trim();
    if (title) {
      const t = ctx.text.create({ text: title, size: 4.8, align: 'left', font: fontOf(params.titleFont), color: '#404040', maxWidth: 226 });
      t.object.scale.x = Math.min(1, 181 / Math.max(1, t.width));
      gui.putText(t, 263.5, 219.5, -20);
    }
    const book = await enchantmentBook(ctx, gui, keep, { x: 364, y: 325.5, px: 10.25, rise: 1.5 });
    const cursor = enchantmentCursor(ctx, gui, keep, 3.38);
    // 尖端位置是画面坐标，不能再乘一次面板的过冲缩放。
    scene.add(cursor);

    const offers = new THREE.Group();
    gui.root.add(offers);
    const rowBatch = async (name: string, v: number, plain: string, z: number) => {
      const piece = await loadPiece(ctx, { sprite: SPRITES + name, atlas: { id: ATLAS, region: [0, v, 108, 19] }, plain });
      const batch = keep(pieceBatch(gui, piece, 3, z));
      for (let i = 0; i < 3; i++) {
        if (v === 204 && i !== 2) continue;
        if (piece.texture && v !== 185) batch.tint(i, v === 204 ? '#FFDFFF' : '#FFFFF5');
        batch.draw(i, ROW.left, ROW.top + i * ROW.height, ROW.width, ROW.height);
      }
      batch.commit();
      return batch;
    };
    await rowBatch('enchantment_slot_disabled', 185, '#544936', -60);
    const active = await rowBatch('enchantment_slot', 166, '#A59471', -55);
    const selected = await rowBatch('enchantment_slot_highlighted', 204, '#B775AD', -54);
    offers.add(active.object, selected.object);
    const runeFont = await enchantmentFont(ctx, fontOf(params.runeFont));
    const runeWidths = [327, 355, 311];
    for (let i = 0; i < 3; i++) {
      const y = ROW.top + i * ROW.height;
      const badge = keep(pieceBatch(gui, await loadPiece(ctx, {
        sprite: `${SPRITES}level_${i + 1}`, atlas: { id: ATLAS, region: [16 * i, 223, 16, 16] }, plain: '#7EC82A',
      }), 1, -50));
      const position = badgePosition(i);
      badge.draw(0, position.x, position.y, 74, 74);
      badge.commit();
      offers.add(badge.object);
      const rune = str(params[`rune${i + 1}`], '').trim();
      if (rune) {
        const t = ctx.text.create({ text: rune, size: 4.8, font: runeFont, color: '#68593F', align: 'left', maxWidth: 352 });
        if (runeFont.family === 'minecraft:alt') t.object.scale.x = Math.min(1.24, runeWidths[i]! / Math.max(t.width, 1));
        gui.putText(t, 605.5, y + 11.5, -40);
        offers.add(t.object);
      }
      const level = str(params[`level${i + 1}`], '').trim();
      if (level) {
        const t = ctx.text.create({ text: level, size: 3.85, font: { ...fontOf(params.levelFont), shadow: true }, color: '#80FF20', align: 'right', maxWidth: 100 });
        gui.putText(t, 1006, y + (i === 1 ? 48 : 50), -40);
        offers.add(t.object);
      }
    }

    const icon = async (key: string, fallback: string, x: number, y: number, glint: boolean, size: number) => {
      const id = str(params[key], '').trim();
      const handle = id ? await ctx.resources.item(id, { optional: true }) : null;
      const obj = handle?.single({ view: 'gui', glint }) ?? ctx.text.create({ text: fallback, size: size / 12, align: 'center', color: '#FFFFFF' }).object;
      if (handle) obj.scale.setScalar(size);
      const group = new THREE.Group();
      group.add(obj);
      gui.put(group, x, y, 10);
      return group;
    };
    const plain = await icon('item', '1', SLOTS.item + 1, SLOTS.y - 2, false, 78);
    const result = await icon('result', '3', SLOTS.item + 1, SLOTS.y, true, 78);
    const material = await icon('material', '2', SLOTS.material, SLOTS.y - 1, false, 96);

    // 空出的中行可选显示小票。两端始终使用各自的物品实例，左端关闭附魔光效。
    const label = receipt(str(params.receipt, 'auto'), str(params.effect, ''), num(params.link, 30));
    const ticket = new THREE.Group();
    gui.root.add(ticket);
    if (label.show) {
      const cx = ROW.left + ROW.width / 2, cy = ROW.top + ROW.height * 1.5;
      for (const end of label.ends) ticket.add(await icon(end.key, end.mark, cx + end.x, cy, end.glint, 56));
      if (label.text) {
        const t = ctx.text.create({ text: label.text, size: 4.8, font: fontOf(params.effectFont), color: '#FFF2C2', align: 'center', maxWidth: label.width });
        gui.put(t.object, cx, cy, 0);
        ticket.add(t.object);
      } else {
        const dash = keep(gui.quads(1, null, 0));
        dash.rect(0, cx - label.width / 2, cy - 2, label.width, 4);
        dash.color(0, '#FFF2C2');
        dash.commit();
        ticket.add(dash.object);
      }
    }
    clock.cue(1, 'moveSound', 'moveVolume');
    clock.cue(18, 'placeSound', 'placeVolume');
    clock.cue(EVENT.item, 'placeSound', 'placeVolume');
    clock.cue(EVENT.result);
    clock.cue(231, 'moveSound', 'moveVolume');
    return {
      duration: clock.duration, cutTime: null,
      update(t) {
        const { f, frame, visible } = clock.sample(t);
        const s = stateAt(f, frame);
        panel.visible = visible && s.scale > 0;
        panel.scale.setScalar(fit * s.scale);
        plain.visible = s.item > 0;
        plain.scale.setScalar(s.item);
        result.visible = s.resultScale > 0;
        result.scale.setScalar(s.resultScale);
        material.visible = s.material > 0;
        material.scale.setScalar(s.material);
        offers.visible = s.offers;
        selected.object.visible = s.hoverOpacity > 0;
        selected.setOpacity(s.hoverOpacity);
        ticket.visible = s.done && label.show;
        book(s.open, s.flip);
        cursor.visible = visible && s.cursor.scale > 0;
        cursor.position.set((s.cursor.x - PANEL.cx) * fit, (PANEL.cy - s.cursor.y) * fit, 150 * fit);
        cursor.scale.setScalar(s.cursor.scale * fit);
      },
      dispose() { for (const resource of keepers) resource.dispose(); },
    };
  },
};
export default template;
