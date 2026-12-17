// 084 账号条 allay.builtin.social-handles（docs/templates/social-handles.md）。叠加层。
// 最多 4 个物品栏格子排成一列，每格里是用户自己给的图标，右边是账号名；一行行从左边滑进来，退出时一行行滑走。
// 不内置任何平台的图标：默认图标是几个原版物品的贴图（羽毛笔书、命名牌……），用户换成自己的图片。
import type { SetupContext, TemplateInstance, TemplateModule } from '@allay/template-sdk';
import { containSize, loadImage } from '../../_lib/src/channel-image';
import { anchorTopLeft, fitScale, guiLayout, type Anchor } from '../../_lib/src/gui';
import { createGui, fontOf, num, rgbOf, str, type Gui, type Quads } from '../../_lib/src/gui-kit';
import { overlayWindows, progress } from '../../_lib/src/timing';
import { ICON, MAX_ROWS, PANEL_FILL, plainSlot, rowState, rowsLayout, rowWindows, SLOT, SLOT_STYLES, TEXT_GAP, TEXT_H, within } from './layout';

const ANCHORS: readonly Anchor[] = ['topLeft', 'top', 'topRight', 'left', 'center', 'right', 'bottomLeft', 'bottom', 'bottomRight'];
const SLOT_SPRITE = 'minecraft:gui/sprites/container/slot';
/** 名称标签那种 25% 黑（tag 样式的底） */
const TAG_ALPHA = 0x40 / 255;

interface Row {
  root: Gui['root'];
  slotRoot: Gui['root'];
  iconRoot: Gui['root'];
  slot: Quads | null;
  icon: Quads | null;
  text: ReturnType<SetupContext['text']['create']> | null;
  textX: number;
  win: [number, number];
  outWin: [number, number];
}

const template: TemplateModule = {
  async setup(ctx: SetupContext): Promise<TemplateInstance> {
    const { stage, params } = ctx;
    const inDuration = num(params.inDuration, 0.9);
    const hold = num(params.hold, 3);
    const win = overlayWindows(stage.fps, inDuration, hold, num(params.outDuration, 0.6));
    const style = SLOT_STYLES.find((s) => s === params.slotStyle) ?? 'slot';
    const n = Math.max(1, Math.min(MAX_ROWS, Math.round(num(params.rows, 3))));
    const font = fontOf(params.font);
    const color = rgbOf(params.textColor, '#FFFFFF');
    const anchor = ANCHORS.find((a) => a === params.anchor) ?? 'left';
    const marginPx = Math.max(0, num(params.margin, 10));
    const texts = Array.from({ length: n }, (_, i) => str(params[`row${i + 1}Text`], ''));

    const measure = (s: string) => (s.trim() === '' ? 0 : ctx.text.create({ text: s, size: 1, align: 'left', font }).width);
    const lay = rowsLayout(n, Math.max(...texts.map(measure)), style);
    const G = fitScale(stage, Math.max(1, num(params.guiScale, 6)), lay.width + 2 * marginPx, lay.height + 2 * marginPx);
    const layout = guiLayout(stage, G);
    const pos = anchorTopLeft(layout, anchor, lay.width, lay.height, marginPx);

    // panel 样式：一整块容器面板（纯色的立体边），跟着第一行淡入
    let panel: Quads | null = null;
    if (style === 'panel') {
      const pg = createGui(ctx, G);
      pg.root.position.set(layout.x(pos.x), layout.y(pos.y), 0);
      panel = pg.quads(4, null, 0);
      const [w, h] = [lay.width, lay.height];
      // 黑边、里面左上一道白、右下一道暗灰，中间面板灰
      panel.rect(0, 0, 0, w, h);
      panel.rect(1, 1, 1, w - 2, h - 2);
      panel.rect(2, 2, 2, w - 3, h - 3);
      panel.rect(3, 2, 2, w - 4, h - 4);
      ['#000000', '#FFFFFF', '#555555', PANEL_FILL].forEach((c, i) => panel!.color(i, c));
      panel.commit();
    }

    const slotTex = style === 'tag' ? null : await ctx.resources.texture(SLOT_SPRITE, { optional: true });
    const windows = rowWindows(win.in.start, win.in.end, n, num(params.stagger, 0.12));
    const outWindows = rowWindows(win.out.start, win.out.end, n, num(params.stagger, 0.12) * 0.6);
    const rows: Row[] = [];
    for (let i = 0; i < n; i++) {
      const [sx, sy] = lay.slots[i]!;
      // 每一行一个根节点，原点在格子中心
      const rg = createGui(ctx, G);
      rg.root.position.set(layout.x(pos.x + sx + SLOT / 2), layout.y(pos.y + sy + SLOT / 2), 0);
      const sub = () => {
        const g = createGui(ctx, G);
        rg.root.add(g.root);
        return g;
      };
      const sg = sub();
      let slot: Quads | null = null;
      if (style === 'tag') {
        // 名称标签的底：从格子左边一直铺到文字后面
        slot = sg.quads(1, null, 0);
        slot.rect(0, -SLOT / 2, -SLOT / 2, lay.width, SLOT);
        slot.color(0, '#000000', TAG_ALPHA);
      } else if (slotTex) {
        slot = sg.quads(1, slotTex, 0);
        slot.rect(0, -SLOT / 2, -SLOT / 2, SLOT, SLOT);
      } else {
        const parts = plainSlot();
        slot = sg.quads(parts.length, null, 0);
        parts.forEach((r, k) => {
          slot!.rect(k, r.x - SLOT / 2, r.y - SLOT / 2, r.w, r.h);
          slot!.color(k, r.color);
        });
      }
      slot.commit();

      // 图标：用户的图整张放进 16 × 16
      const ig = sub();
      const image = await loadImage(ctx, params[`row${i + 1}Icon`]);
      let icon: Quads | null = null;
      if (image) {
        const fit = containSize(image.aspect, ICON, ICON);
        icon = ig.quads(1, image.texture, 1);
        icon.rect(0, -fit.width / 2, -fit.height / 2, fit.width, fit.height);
        icon.commit();
      }

      const label = texts[i]!.trim() === '' ? null : ctx.text.create({ text: texts[i]!, size: G, color, align: 'left', font: { ...font, shadow: font.shadow ?? true } });
      if (label) rg.putText(label, -SLOT / 2 + SLOT + TEXT_GAP, -SLOT / 2 + (SLOT - TEXT_H) / 2, 2);
      rows.push({ root: rg.root, slotRoot: sg.root, iconRoot: ig.root, slot, icon, text: label, textX: label ? label.object.position.x : 0, win: windows[i]!, outWin: outWindows[i]! });
    }

    const sound = params.sound;
    if (typeof sound === 'string') {
      const gain = num(params.volume, 0.5);
      rows.forEach((r, i) => ctx.audio.cue(sound, r.win[0] + (r.win[1] - r.win[0]) * 0.3, { gain, rate: 1 + 0.08 * i }));
    }

    const baseX = rows.map((r) => r.root.position.x);
    return {
      duration: win.duration,
      cutTime: null,
      update(t: number) {
        rows.forEach((r, i) => {
          const s = rowState(within(t, r.win), within(t, r.outWin));
          r.root.visible = s.slot > 0 || s.text > 0;
          r.root.position.x = baseX[i]! + s.shift * G;
          // tag 样式的底不缩放，只跟着淡入淡出
          if (style === 'tag') {
            r.slotRoot.scale.setScalar(1);
            r.slot?.setOpacity(Math.min(1, s.slot));
          } else r.slotRoot.scale.setScalar(Math.max(1e-6, s.slot));
          r.iconRoot.scale.setScalar(Math.max(1e-6, s.icon));
          if (r.text) {
            r.text.setOpacity(s.text);
            r.text.object.visible = s.text > 0;
          }
        });
        if (panel) {
          const a = progress(t, { start: windows[0]![0], end: windows[0]![1] }) * (1 - progress(t, { start: outWindows[n - 1]![0], end: outWindows[n - 1]![1] }));
          panel.setOpacity(a);
          panel.object.visible = a > 0;
        }
      },
      dispose() {
        for (const r of rows) {
          r.slot?.dispose();
          r.icon?.dispose();
        }
        panel?.dispose();
      },
    };
  },
};

export default template;
