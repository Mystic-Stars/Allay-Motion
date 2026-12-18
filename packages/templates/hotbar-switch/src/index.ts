// 042 快捷栏 allay.builtin.hotbar-switch（docs/templates/hotbar-switch.md）。叠加层：九格快捷栏，选中框一格一格跳到另一格，
// 上方浮出物品名、40 刻后淡出。只用公开的模板接口；版式按界面像素（layout.ts）。
import type { SetupContext, TemplateInstance, TemplateModule, TextObject } from '@allay/template-sdk';
import { sampleCues } from '../../_lib/src/cues';
import { anchorTopLeft, fitScale, type Anchor } from '../../_lib/src/gui';
import { bool, createGui, fontOf, num, parseFormatted, richText, str, type RichText } from '../../_lib/src/gui-kit';
import { eased, overlayWindows, progress } from '../../_lib/src/timing';
import { itemCount, slotItem } from '../../_lib/src/ui-container';
import { loadPiece, pieceBatch } from '../../_lib/src/ui-piece';
import {
  barRect,
  frameRects,
  groupBox,
  ITEM,
  itemPos,
  NAME_CX,
  NAME_Y,
  nameState,
  offhandItemPos,
  offhandRect,
  parseCounts,
  parseSlots,
  pathIndexAt,
  selectionRect,
  SLOTS,
  slotPath,
  staggered,
  switchTimes,
  type NameRow,
  type OffhandSide,
} from './layout';

type Object3D = InstanceType<SetupContext['THREE']['Object3D']>;

const ANCHORS: readonly Anchor[] = ['topLeft', 'top', 'topRight', 'left', 'center', 'right', 'bottomLeft', 'bottom', 'bottomRight'];
const WIDGETS = 'minecraft:gui/widgets';
/** 进入、退出时整组移动的距离（界面像素） */
const SLIDE = 10;

const clampSlot = (v: number) => Math.min(SLOTS - 1, Math.max(0, Math.round(v) - 1));

const template: TemplateModule = {
  async setup(ctx: SetupContext): Promise<TemplateInstance> {
    const { stage, params } = ctx;
    const win = overlayWindows(stage.fps, num(params.inDuration, 0.35), num(params.hold, 3), num(params.outDuration, 0.3));
    const anchor: Anchor = ANCHORS.find((a) => a === params.anchor) ?? 'bottom';
    const nameRow: NameRow = params.nameRow === 'creative' ? 'creative' : 'survival';
    const side: OffhandSide = params.offhandSide === 'right' ? 'right' : 'left';
    const offhand = bool(params.offhand, false);
    const showName = bool(params.showName, true);

    // 九格的内容：物品 ID（空格子是空串）、显示名、数量
    const empty = new Set(parseSlots(str(params.emptySlots, '')));
    const ids = Array.from({ length: SLOTS }, (_, i) => (empty.has(i) ? '' : str(params[`slot${i + 1}`], '').trim()));
    const nameLines = str(params.names, '').split('\n');
    const names = ids.map((id, i) => (id === '' ? '' : (nameLines[i] ?? '').trim()));
    const counts = parseCounts(str(params.counts, ''));
    // 物品名的“身份”：物品或名字不同才算换了东西（游戏里同样的物品换格时名字不重新计时）
    const keys = ids.map((id, i) => (id === '' ? null : `${id}|${names[i]}`));

    const path = slotPath(clampSlot(num(params.from, 5)), parseSlots(str(params.steps, '')), clampSlot(num(params.to, 1)));
    const times = switchTimes(path.length - 1, win.in.end, win.out.start, num(params.switchDelay, 0.5), num(params.stepInterval, 0.15));

    // 物品名：白字带阴影，可以写 § 格式码（附魔物品 §b、稀有 §e……）；只建路径上会显示的那几格
    const nameFont = fontOf(params.nameFont);
    const base = { color: '#FFFFFF', bold: false, italic: false, underline: false, strikethrough: false };
    const shownSlots = new Set(path.slice(1));
    // 先用界面缩放建，算外框；放不下时整体缩小（root.scale），文字跟着缩
    const G = Math.max(1, num(params.guiScale, 6));
    const nameTexts = new Map<number, RichText>();
    let nameWidth = 0;
    if (showName) {
      for (const slot of shownSlots) {
        if (names[slot] === '' || ids[slot] === '') continue;
        const text = richText(ctx, parseFormatted(names[slot]!, base), G, nameFont, true);
        nameTexts.set(slot, text);
        nameWidth = Math.max(nameWidth, text.width / G);
      }
    }
    const box = groupBox({ offhand, showName: nameTexts.size > 0, nameRow, nameWidth });
    const margin = Math.max(0, num(params.margin, 6));
    const unit = fitScale(stage, G, box.w + 2 * margin, box.h + 2 * margin);
    const k = unit / G;
    const gui = createGui(ctx, G);
    gui.root.scale.setScalar(k);
    const guiW = stage.width / unit;
    const guiH = stage.height / unit;
    const rest = anchorTopLeft({ width: guiW, height: guiH }, anchor, box.w, box.h, anchor === 'center' ? 0 : margin);
    // 局部原点（快捷栏左边、选中框上边）在界面里的位置，取整到界面像素
    const ox = Math.round(rest.x - box.x);
    const oy = Math.round(rest.y - box.y);
    const slideDir = anchor.startsWith('top') ? -1 : 1;

    // 贴图：1.20.2 起的单张精灵 → 1.20.1 的 gui/widgets → 纯色
    const bar = await loadPiece(ctx, { sprite: 'minecraft:gui/sprites/hud/hotbar', atlas: { id: WIDGETS, region: [0, 0, 182, 22] }, plain: '#1E1E1E', plainAlpha: 0.75 });
    const sel = await loadPiece(ctx, { sprite: 'minecraft:gui/sprites/hud/hotbar_selection', atlas: { id: WIDGETS, region: [0, 22, 24, 22] }, plain: '#FFFFFF' });
    const off = offhand
      ? await loadPiece(ctx, {
          sprite: side === 'left' ? 'minecraft:gui/sprites/hud/hotbar_offhand_left' : 'minecraft:gui/sprites/hud/hotbar_offhand_right',
          atlas: { id: WIDGETS, region: side === 'left' ? [24, 22, 29, 24] : [53, 22, 29, 24] },
          plain: '#1E1E1E',
          plainAlpha: 0.75,
        })
      : null;

    const barBatch = pieceBatch(gui, bar, 1, 0);
    const [bx, by, bw, bh] = barRect();
    barBatch.draw(0, bx, by, bw, bh);
    barBatch.commit();
    const offBatch = off ? pieceBatch(gui, off, 1, 0) : null;
    if (offBatch) {
      const [x, y, w, h] = offhandRect(side);
      offBatch.draw(0, x, y, w, h);
      offBatch.commit();
    }
    // 选中框：旧图集里的选中框只有 22 高（新精灵 23），画法照各自的大小；纯色时画成白框
    const selBatch = pieceBatch(gui, sel, sel.kind === 'plain' ? 4 : 1, 1);
    const placeSelection = (slot: number) => {
      const [sx, sy, sw, sh] = selectionRect(slot);
      if (sel.kind === 'plain') frameRects(sx, sy, sw, sh).forEach(([x, y, w, h], i) => selBatch.draw(i, x, y, w, h));
      else selBatch.draw(0, sx, sy, sw, sel.kind === 'atlas' ? 22 : sh);
      selBatch.commit();
    };

    // 物品：格子里的画法，16 × 16；放在最上面一层（方块是斜视角的立方体，有厚度）
    const itemZ = ITEM * G * 2;
    const items: { obj: Object3D; order: number }[] = [];
    const countTexts: TextObject[] = [];
    const countFont = fontOf(params.countFont);
    for (let i = 0; i < SLOTS; i++) {
      const [x, y] = itemPos(i);
      const obj = await slotItem(ctx, gui, ids[i]!, x, y, itemZ);
      if (obj) items.push({ obj, order: i + (offhand && side === 'left' ? 1 : 0) });
      if (ids[i] !== '') {
        const c = itemCount(ctx, gui, counts[i]!, x, y, countFont, itemZ * 2);
        if (c) countTexts.push(c);
      }
    }
    if (offhand) {
      const [x, y] = offhandItemPos(side);
      const obj = await slotItem(ctx, gui, str(params.offhandItem, ''), x, y, itemZ);
      if (obj) items.push({ obj, order: side === 'left' ? 0 : SLOTS });
    }
    const itemCountTotal = SLOTS + (offhand ? 1 : 0);
    const itemScale = ITEM * G;

    // 物品名的上边在 NAME_Y（rich text 的原点在左边、竖直方向在中线）
    for (const text of nameTexts.values()) {
      text.object.visible = false;
      gui.put(text.object, NAME_CX - Math.round(text.width / G / 2), NAME_Y[nameRow] + text.height / G / 2, itemZ * 2);
    }

    // 换格的声音（游戏里没有，默认空）：每次换格一个，最多 12 个
    if (typeof params.sound === 'string') for (const at of sampleCues(times)) ctx.audio.cue(params.sound, at, { gain: num(params.volume, 0.6) });

    return {
      duration: win.duration,
      cutTime: null,
      update(t: number) {
        // 进入：整组从下面（停在上方时从上面）滑入、淡入，物品从左到右依次弹出；退出反过来，从右往左收起
        const pIn = progress(t, win.in);
        const pOut = progress(t, win.out);
        const a = pIn * (1 - pOut);
        const slide = (1 - eased(t, win.in, ctx.ease.cubicOut)) + eased(t, win.out, ctx.ease.cubicIn);
        gui.root.visible = a > 0;
        gui.root.position.set(-stage.width / 2 + ox * unit, stage.height / 2 - (oy + slideDir * SLIDE * slide) * unit, 0);

        barBatch.setOpacity(a);
        offBatch?.setOpacity(a);
        selBatch.setOpacity(a);
        for (const c of countTexts) c.setOpacity(a);
        for (const { obj, order } of items) {
          const s = Math.min(staggered(pIn, order, itemCountTotal), 1 - staggered(pOut, itemCountTotal - 1 - order, itemCountTotal));
          const e = s <= 0 ? 0 : s >= 1 ? 1 : ctx.ease.backOut(s);
          obj.visible = e > 0;
          obj.scale.setScalar(itemScale * Math.max(1e-4, e));
        }

        // 选中框跳格：游戏里滚轮一格就跳一格，没有过渡
        placeSelection(path[pathIndexAt(t, times)]!);

        // 物品名：换到别的物品时从 40 刻开始倒数，最后 10 刻淡出
        const ns = showName ? nameState(t, path, times, keys) : null;
        for (const [slot, text] of nameTexts) {
          const on = ns !== null && ns.slot === slot;
          text.object.visible = on && a > 0;
          if (on) text.setOpacity(ns.alpha * a);
        }
      },
      dispose() {
        barBatch.dispose();
        offBatch?.dispose();
        selBatch.dispose();
      },
    };
  },
};

export default template;
