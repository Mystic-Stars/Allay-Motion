// 077 任务清单 allay.builtin.checklist（docs/templates/checklist.md）。叠加层：一块提示框样式的面板，
// 标题下面一条条出现带复选框的条目，再一条条打上勾、变灰、划掉。
// 只用公开的模板接口；布局按界面像素，数值和时间公式在 layout.ts。
import type { SetupContext, TemplateInstance, TemplateModule, TextObject } from '@allay/template-sdk';
import { overlayWindows, progress } from '../../_lib/src/timing';
import { sampleCues } from '../../_lib/src/cues';
import { anchorTopLeft, type Anchor } from '../../_lib/src/gui';
import { bool, createGui, firstTexture, fontOf, linesOf, num, type Quads, rgbOf, str } from '../../_lib/src/gui-kit';
import {
  BOX,
  checklistTimes,
  checkPop,
  contentSize,
  DIM_TIME,
  gradientSlice,
  LABEL_DY,
  LABEL_X,
  MAX_ITEMS,
  mixHex,
  PANEL_BACKGROUND,
  PANEL_BACKGROUND_ALPHA,
  PANEL_BORDER_ALPHA,
  PANEL_BORDER_BOTTOM,
  PANEL_BORDER_TOP,
  PANEL_PAD,
  panelBackground,
  panelBorder,
  parseChecked,
  ROW_SLIDE,
  ROW_TIME,
  rowTop,
  stepProgress,
  STRIKE_DELAY,
  STRIKE_H,
  STRIKE_TIME,
  STRIKE_Y,
} from './layout';

const ANCHORS: readonly Anchor[] = ['topLeft', 'top', 'topRight', 'left', 'center', 'right', 'bottomLeft', 'bottom', 'bottomRight'];
/** 1.20.2 起的单张贴图；之前是 64 × 64 的 gui/checkbox，未选中在 (0, 0)、选中在 (0, 20) */
const BOX_SPRITE = 'minecraft:gui/sprites/widget/checkbox';
const BOX_SPRITE_SELECTED = 'minecraft:gui/sprites/widget/checkbox_selected';
const BOX_ATLAS = 'minecraft:gui/checkbox';
const ATLAS_SIZE = 64;
const ATLAS_OFF = [0, 0, BOX, BOX] as const;
const ATLAS_ON = [0, BOX, BOX, BOX] as const;
/** 没有原版素材时的复选框：浅灰的边、深色的底，打勾后中间一块绿色 */
const SOLID_EDGE = '#A0A0A0';
const SOLID_FILL = '#202020';
const SOLID_MARK = '#55FF55';

/** 复选框的三种画法共用的接口 */
interface Boxes {
  /** 第 i 个：中心 (cx, cy)，相对大小 s，是否打勾，不透明度 */
  draw(i: number, cx: number, cy: number, s: number, checked: boolean, alpha: number): void;
  commit(): void;
  setOpacity(a: number): void;
  dispose(): void;
}

const ease = (p: number): number => 1 - (1 - p) ** 3;

const template: TemplateModule = {
  async setup(ctx: SetupContext): Promise<TemplateInstance> {
    const { stage, params } = ctx;
    const G = Math.max(1, num(params.guiScale, 5));
    const inDuration = num(params.inDuration, 1.2);
    const hold = num(params.hold, 4.5);
    const outDuration = num(params.outDuration, 0.4);
    const win = overlayWindows(stage.fps, inDuration, hold, outDuration);
    const anchor = ANCHORS.find((a) => a === params.anchor) ?? 'topLeft';
    const strike = bool(params.strike, true);
    const textColor = rgbOf(params.textColor, '#E0E0E0');
    const doneColor = rgbOf(params.doneColor, '#808080');
    const titleFont = fontOf(params.titleFont);
    const itemFont = fontOf(params.itemFont);

    const gui = createGui(ctx, G);
    const titleString = str(params.title, '').trim();
    const labels = linesOf(params.items, MAX_ITEMS).map((l) => l.trim());
    const checked = parseChecked(str(params.checked, ''), labels.length);
    const hasTitle = titleString !== '';

    // 文字：标题一个对象；每条两个（原色、变灰后），打勾时交叉淡变
    const make = (s: string, color: string, font: typeof itemFont): TextObject => ctx.text.create({ text: s, size: G, color, align: 'left', font });
    const title = hasTitle ? make(titleString, rgbOf(params.titleColor, '#FFFFFF'), titleFont) : null;
    const normal = labels.map((l) => make(l, textColor, itemFont));
    const dimmed = labels.map((l) => make(l, doneColor, itemFont));
    const widths = normal.map((t) => t.width / G);
    const content = contentSize(title ? title.width / G : 0, widths, hasTitle);
    const tw = content.width;
    const th = content.height;

    // 放不下时整体缩小；边距不超过界面短边的四分之一。整组 = 面板外框（文字区四周各 4）
    const groupW = tw + 2 * PANEL_PAD;
    const groupH = th + 2 * PANEL_PAD;
    const w0 = stage.width / G;
    const h0 = stage.height / G;
    const margin0 = Math.min(Math.max(0, num(params.margin, 10)), Math.min(w0, h0) / 4);
    const k = Math.max(0.05, Math.min(1, (w0 - 2 * margin0) / groupW, (h0 - 2 * margin0) / groupH));
    gui.root.scale.setScalar(k);
    const rest = anchorTopLeft({ width: w0 / k, height: h0 / k }, anchor, groupW, groupH, margin0 / k);
    // 文字区左上角（界面像素）
    const ox = Math.round(rest.x) + PANEL_PAD;
    const oy = Math.round(rest.y) + PANEL_PAD;

    // 面板：提示框旧样式的底和渐变边框，一次绘制
    const back = panelBackground(tw, th);
    const border = panelBorder(tw, th);
    const slices = border.left[3];
    const panel = gui.quads(back.length + 2 + slices * 2, null, 0);
    let n = 0;
    const add = (x: number, y: number, w: number, h: number, color: string, alpha: number) => {
      panel.rect(n, ox + x, oy + y, w, h);
      panel.color(n, color, alpha);
      n++;
    };
    for (const [x, y, w, h] of back) add(x, y, w, h, PANEL_BACKGROUND, PANEL_BACKGROUND_ALPHA);
    for (let i = 0; i < slices; i++) {
      const color = gradientSlice(i, slices);
      add(border.left[0], border.left[1] + i, 1, 1, color, PANEL_BORDER_ALPHA);
      add(border.right[0], border.right[1] + i, 1, 1, color, PANEL_BORDER_ALPHA);
    }
    add(...border.top, PANEL_BORDER_TOP, PANEL_BORDER_ALPHA);
    add(...border.bottom, PANEL_BORDER_BOTTOM, PANEL_BORDER_ALPHA);
    panel.commit();

    // 复选框：新路径（两张贴图）→ 旧图集 → 纯色
    const rows = labels.length;
    let boxes: Boxes;
    const off = await ctx.resources.texture(BOX_SPRITE, { optional: true });
    const on = off ? await ctx.resources.texture(BOX_SPRITE_SELECTED, { optional: true }) : null;
    const rectAt = (q: Quads, i: number, cx: number, cy: number, size: number) => q.rect(i, cx - size / 2, cy - size / 2, size, size);
    if (off && on) {
      const qOff = gui.quads(rows, off, 1);
      const qOn = gui.quads(rows, on, 1);
      boxes = {
        draw(i, cx, cy, s, isOn, alpha) {
          const [show, hide] = isOn ? [qOn, qOff] : [qOff, qOn];
          rectAt(show, i, cx, cy, BOX * s);
          show.color(i, '#FFFFFF', alpha);
          hide.hide(i);
        },
        commit: () => (qOff.commit(), qOn.commit()),
        setOpacity: (a) => (qOff.setOpacity(a), qOn.setOpacity(a)),
        dispose: () => (qOff.dispose(), qOn.dispose()),
      };
    } else {
      const atlas = await firstTexture(ctx, [BOX_ATLAS]);
      if (atlas) {
        const q = gui.quads(rows, atlas.texture, 1);
        boxes = {
          draw(i, cx, cy, s, isOn, alpha) {
            rectAt(q, i, cx, cy, BOX * s);
            q.region(i, isOn ? ATLAS_ON : ATLAS_OFF, ATLAS_SIZE);
            q.color(i, '#FFFFFF', alpha);
          },
          commit: () => q.commit(),
          setOpacity: (a) => q.setOpacity(a),
          dispose: () => q.dispose(),
        };
      } else {
        const q = gui.quads(rows * 3, null, 1);
        boxes = {
          draw(i, cx, cy, s, isOn, alpha) {
            rectAt(q, i * 3, cx, cy, BOX * s);
            q.color(i * 3, SOLID_EDGE, alpha);
            rectAt(q, i * 3 + 1, cx, cy, (BOX - 2) * s);
            q.color(i * 3 + 1, SOLID_FILL, alpha);
            if (isOn) {
              rectAt(q, i * 3 + 2, cx, cy, (BOX - 10) * s);
              q.color(i * 3 + 2, SOLID_MARK, alpha);
            } else q.hide(i * 3 + 2);
          },
          commit: () => q.commit(),
          setOpacity: (a) => q.setOpacity(a),
          dispose: () => q.dispose(),
        };
      }
    }

    // 删除线：每条一根线加一根阴影（游戏里删除线也画阴影，颜色 × 1/4）
    const strikeShadow = itemFont.shadow !== false;
    const strikes = gui.quads(Math.max(1, rows * 2), null, 3);
    for (let i = 0; i < rows * 2; i++) strikes.hide(i);
    const shadowColor = mixHex('#000000', doneColor, 0.25);

    // 文字放到位：update 里只改 x（滑入）和不透明度
    const tops = labels.map((_, i) => oy + rowTop(i, hasTitle));
    if (title) gui.putText(title, ox, oy, 2);
    normal.forEach((t, i) => gui.putText(t, ox + LABEL_X, tops[i]! + LABEL_DY, 2));
    dimmed.forEach((t, i) => gui.putText(t, ox + LABEL_X, tops[i]! + LABEL_DY, 2));

    const times = checklistTimes(win.in.start, win.in.end, win.in.end, win.out.start, rows, checked.length, Math.max(0.05, num(params.checkInterval, 0.8)));
    const checkAt = new Map<number, number>(checked.map((row, j) => [row, times.checks[j]!]));
    if (typeof params.sound === 'string') {
      const gain = num(params.volume, 0.6);
      for (const at of sampleCues(times.checks.filter((at) => at < win.duration))) ctx.audio.cue(params.sound, at, { gain });
    }

    return {
      duration: win.duration,
      cutTime: null,
      update(t: number) {
        const pOut = progress(t, win.out);
        const pPanel = stepProgress(t, times.panelStart, times.panelEnd - times.panelStart);
        const a = pPanel * (1 - pOut);
        gui.root.visible = a > 0;
        if (a <= 0) return;
        // 进入时整块从上面落下 4 个界面像素，退出时往上收 4 个
        const dy = -4 * (1 - ease(pPanel)) - 4 * pOut * pOut;
        gui.root.position.set(-stage.width / 2, stage.height / 2 - dy * G * k, 0);
        panel.setOpacity(a);
        title?.setOpacity(a);

        for (let i = 0; i < rows; i++) {
          const r = ease(stepProgress(t, times.rows[i]!, ROW_TIME));
          const slide = -ROW_SLIDE * (1 - r);
          const alpha = r * (1 - pOut);
          const at = checkAt.get(i);
          const isOn = at !== undefined && t >= at;
          const cy = tops[i]! + BOX / 2;
          boxes.draw(i, ox + slide + BOX / 2, cy, at === undefined ? 1 : checkPop(t, at), isOn, r);
          const dim = at === undefined ? 0 : stepProgress(t, at, DIM_TIME);
          const tn = normal[i]!;
          const td = dimmed[i]!;
          const x = (ox + LABEL_X + slide) * G;
          tn.object.position.x = x;
          td.object.position.x = x;
          tn.object.visible = r > 0 && dim < 1;
          td.object.visible = r > 0 && dim > 0;
          tn.setOpacity(alpha * (1 - dim));
          td.setOpacity(alpha * dim);
          // 删除线：从左往右划过去，比文字左边多出 1、右边多出 1
          const p = strike && at !== undefined ? ease(stepProgress(t, at + STRIKE_DELAY, STRIKE_TIME)) : 0;
          if (p > 0 && r > 0) {
            const x0 = ox + LABEL_X + slide - 1;
            const y0 = tops[i]! + LABEL_DY + STRIKE_Y;
            const w = (widths[i]! + 2) * p;
            strikes.rect(i * 2, x0, y0, w, STRIKE_H);
            strikes.color(i * 2, doneColor, alpha);
            if (strikeShadow) {
              strikes.rect(i * 2 + 1, x0 + 1, y0 + 1, w, STRIKE_H);
              strikes.color(i * 2 + 1, shadowColor, alpha);
            }
          } else {
            strikes.hide(i * 2);
            strikes.hide(i * 2 + 1);
          }
        }
        boxes.setOpacity(1 - pOut);
        boxes.commit();
        strikes.commit();
      },
      dispose() {
        panel.dispose();
        strikes.dispose();
        boxes.dispose();
      },
    };
  },
};

export default template;
