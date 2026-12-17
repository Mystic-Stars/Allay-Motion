// 049 游戏模式切换 allay.builtin.game-mode-switcher（docs/templates/game-mode-switcher.md）。叠加层：按下 F3 + F4 后屏幕中央的
// 四格选择条，每按一次 F4 选中框跳到下一格，上面的模式名跟着变；松开 F3 时界面关上。只用公开的模板接口；版式在 layout.ts。
import type { SetupContext, TemplateInstance, TemplateModule } from '@allay/template-sdk';
import { sampleCues } from '../../_lib/src/cues';
import { anchorTopLeft, fitScale, type Anchor } from '../../_lib/src/gui';
import { createGui, fontOf, num, parseFormatted, richText, str, type RichText } from '../../_lib/src/gui-kit';
import { eased, overlayWindows, progress } from '../../_lib/src/timing';
import { slotItem } from '../../_lib/src/ui-container';
import { loadPiece, pieceBatch } from '../../_lib/src/ui-piece';
import {
  ATLAS,
  frameRects,
  HINT_Y,
  ICON,
  iconPos,
  ICONS,
  MODES,
  modeIndex,
  NAME_Y,
  PANEL_H,
  PANEL_W,
  parseLabels,
  POP_FROM,
  pressCount,
  pressTimes,
  selectedAt,
  SLOT,
  slotPos,
  staggered,
  TEXT_CX,
} from './layout';

type Object3D = InstanceType<SetupContext['THREE']['Object3D']>;

const ANCHORS: readonly Anchor[] = ['topLeft', 'top', 'topRight', 'left', 'center', 'right', 'bottomLeft', 'bottom', 'bottomRight'];
const SWITCHER = 'minecraft:gui/container/gamemode_switcher';
const DEFAULT_LABELS = ['Creative Mode', 'Survival Mode', 'Adventure Mode', 'Spectator Mode'];

const template: TemplateModule = {
  async setup(ctx: SetupContext): Promise<TemplateInstance> {
    const { stage, params } = ctx;
    const win = overlayWindows(stage.fps, num(params.inDuration, 0.2), num(params.hold, 2.5), num(params.outDuration, 0.25));
    const anchor: Anchor = ANCHORS.find((a) => a === params.anchor) ?? 'center';
    const from = modeIndex(str(params.from, 'survival'), 'survival');
    const to = modeIndex(str(params.to, 'creative'), 'creative');
    const times = pressTimes(pressCount(from, to, num(params.extraLaps, 0)), win.in.end, win.out.start, num(params.pressDelay, 0.6), num(params.pressInterval, 0.4));

    // 放不下时整体缩小（root.scale）；底板就是整个界面的外框（模式名、按键提示都在底板里面）
    const G = Math.max(1, num(params.guiScale, 6));
    const margin = Math.max(0, num(params.margin, 10));
    const unit = fitScale(stage, G, PANEL_W + 2 * margin, PANEL_H + 2 * margin);
    const k = unit / G;
    const gui = createGui(ctx, G);
    const rest = anchorTopLeft({ width: stage.width / unit, height: stage.height / unit }, anchor, PANEL_W, PANEL_H, anchor === 'center' ? 0 : margin);
    // 底板中心在舞台上的位置（缩放以它为中心）
    const cx = -stage.width / 2 + (Math.round(rest.x) + PANEL_W / 2) * unit;
    const cy = stage.height / 2 - (Math.round(rest.y) + PANEL_H / 2) * unit;

    // 底板：gui/container/gamemode_switcher 的 [0, 0, 125, 75]（128 图集），没有时画半透明的黑块
    const panelPiece = await loadPiece(ctx, { sprite: null, atlas: { id: SWITCHER, region: [0, 0, PANEL_W, PANEL_H], size: ATLAS }, plain: '#000000', plainAlpha: 0.6 });
    const panel = pieceBatch(gui, panelPiece, 1, 0);
    panel.draw(0, 0, 0, PANEL_W, PANEL_H);
    panel.commit();
    // 格子和选中框：1.20.2 起的精灵 → 旧图集的 [0, 75] 和 [26, 75] → 纯色（选中框画成白框）
    const slotPiece = await loadPiece(ctx, { sprite: 'minecraft:gui/sprites/gamemode_switcher/slot', atlas: { id: SWITCHER, region: [0, 75, SLOT, SLOT], size: ATLAS }, plain: '#3C3C3C', plainAlpha: 0.9 });
    const slots = pieceBatch(gui, slotPiece, MODES.length, 1);
    MODES.forEach((_, i) => {
      const [x, y] = slotPos(i);
      slots.draw(i, x, y, SLOT, SLOT);
    });
    slots.commit();
    const selPiece = await loadPiece(ctx, { sprite: 'minecraft:gui/sprites/gamemode_switcher/selection', atlas: { id: SWITCHER, region: [26, 75, SLOT, SLOT], size: ATLAS }, plain: '#FFFFFF' });
    const sel = pieceBatch(gui, selPiece, selPiece.kind === 'plain' ? 4 : 1, 2);
    const placeSelection = (i: number) => {
      const [x, y] = slotPos(i);
      if (selPiece.kind === 'plain') frameRects(x, y, SLOT, SLOT).forEach(([rx, ry, rw, rh], j) => sel.draw(j, rx, ry, rw, rh));
      else sel.draw(0, x, y, SLOT, SLOT);
      sel.commit();
    };

    // 图标：草方块、铁剑、地图、末影之眼（格子里的画法）。游戏里先画格子、再画图标、最后画选中框
    // 物品是有厚度的模型：放在选中框前面一点不会被半透明的选中框挡住，选中框的白边只压在格子边上，和图标不重叠
    const itemZ = ICON * G * 2;
    const icons: (Object3D | null)[] = [];
    for (const [i, mode] of MODES.entries()) {
      const [x, y] = iconPos(i);
      icons.push(await slotItem(ctx, gui, ICONS[mode], x, y, itemZ));
    }

    // 模式名（白字带阴影，居中）和按键提示（“[ F4 ]”青色 + “ 下一个”白色）
    const nameFont = fontOf(params.nameFont);
    const hintFont = fontOf(params.hintFont);
    const base = { color: '#FFFFFF', bold: false, italic: false, underline: false, strikethrough: false };
    const labels = parseLabels(str(params.labels, ''), DEFAULT_LABELS);
    const putCentered = (text: RichText, top: number) => gui.put(text.object, TEXT_CX - Math.round(text.width / G / 2), top + text.height / G / 2, itemZ * 2);
    const names = labels.map((label) => {
      const text = richText(ctx, parseFormatted(label, base), G, nameFont, true);
      putCentered(text, NAME_Y);
      text.object.visible = false;
      return text;
    });
    const hintSource = str(params.hint, '').trim();
    const hint = hintSource !== '' ? richText(ctx, parseFormatted(hintSource, base), G, hintFont, true) : null;
    if (hint) putCentered(hint, HINT_Y);

    // 按 F4 的声音（游戏里没有，默认空），最多 12 个
    if (typeof params.sound === 'string') for (const at of sampleCues(times)) ctx.audio.cue(params.sound, at, { gain: num(params.volume, 0.6) });

    const itemScale = ICON * G;
    return {
      duration: win.duration,
      cutTime: null,
      update(t: number) {
        // 进入：底板从 0.85 倍弹到原大、淡入，四个图标从左到右依次弹出；退出：缩回去、淡出（游戏里界面是直接出现、直接关上的）
        const pIn = progress(t, win.in);
        const pOut = progress(t, win.out);
        const a = pIn * (1 - pOut);
        const s = POP_FROM + (1 - POP_FROM) * (eased(t, win.in, ctx.ease.backOut) - eased(t, win.out, ctx.ease.cubicIn));
        const ks = k * s;
        gui.root.visible = a > 0;
        gui.root.scale.setScalar(ks);
        gui.root.position.set(cx - (PANEL_W / 2) * G * ks, cy + (PANEL_H / 2) * G * ks, 0);

        panel.setOpacity(a);
        slots.setOpacity(a);
        sel.setOpacity(a);
        hint?.setOpacity(a);
        icons.forEach((obj, i) => {
          if (!obj) return;
          const q = Math.min(staggered(pIn, i, MODES.length), 1 - staggered(pOut, MODES.length - 1 - i, MODES.length));
          const e = q <= 0 ? 0 : q >= 1 ? 1 : ctx.ease.backOut(q);
          obj.visible = e > 0;
          obj.scale.setScalar(itemScale * Math.max(1e-4, e));
        });

        // 选中框直接跳格（游戏里没有过渡），模式名跟着换
        const current = selectedAt(t, from, times);
        placeSelection(current);
        names.forEach((text, i) => {
          text.object.visible = i === current && a > 0;
          text.setOpacity(a);
        });
      },
      dispose() {
        panel.dispose();
        slots.dispose();
        sel.dispose();
      },
    };
  },
};

export default template;
