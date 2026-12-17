// 078 按键提示 allay.builtin.key-hint（docs/templates/key-hint.md）。叠加层：一个或几个键帽（按钮贴图拼的，带字），
// 按下去、弹起来，旁边一行说明。“W / A S D”这样两排的键自动排成键盘上的十字形。
// 只用公开的模板接口；布局按界面像素，数值和时间公式在 layout.ts。
import type { SetupContext, SpriteObject, TemplateInstance, TemplateModule, TextObject } from '@allay/template-sdk';
import { overlayWindows, progress } from '../../_lib/src/timing';
import { sampleCues } from '../../_lib/src/cues';
import { anchorTopLeft, type Anchor } from '../../_lib/src/gui';
import { createGui, firstTexture, fontOf, num, type Quads, rgbOf, str } from '../../_lib/src/gui-kit';
import {
  backOut,
  BAR_H,
  hintLayout,
  holdFill,
  KEY_DEPTH,
  KEY_H,
  KEY_TEXT_DY,
  keyboardLayout,
  keyWidth,
  parseKeys,
  POP_TIME,
  popStart,
  type PressPattern,
  pressSchedule,
  sinkAt,
} from './layout';

const ANCHORS: readonly Anchor[] = ['topLeft', 'top', 'topRight', 'left', 'center', 'right', 'bottomLeft', 'bottom', 'bottomRight'];
/** 1.20.2 起的按钮贴图（.mcmeta 是九宫格、边 3）；之前在 gui/widgets 图集里：普通 (0, 66)、高亮 (0, 86)，200 × 20 */
const BUTTON = 'minecraft:gui/sprites/widget/button';
const BUTTON_HIGHLIGHTED = 'minecraft:gui/sprites/widget/button_highlighted';
const WIDGETS = 'minecraft:gui/widgets';
const ATLAS_BUTTON_V = 66;
const ATLAS_HIGHLIGHT_V = 86;
const ATLAS_BUTTON_W = 200;
/** 没有原版素材时的键帽：黑边、灰面，按下时边变白 */
const SOLID_EDGE = '#000000';
const SOLID_EDGE_PRESSED = '#FFFFFF';
const SOLID_FACE = '#6F6F6F';
/** 键身和底板 */
const BODY_COLOR = '#000000';
const BODY_ALPHA = 0.55;

/** 键帽的三种画法共用的接口：第 i 个键，左上角 (x, y)、宽 w、高 KEY_H，绕中心缩放 s，是否高亮 */
interface Caps {
  draw(i: number, x: number, y: number, w: number, s: number, lit: boolean): void;
  commit(): void;
  setOpacity(a: number): void;
  dispose(): void;
}

const template: TemplateModule = {
  async setup(ctx: SetupContext): Promise<TemplateInstance> {
    const { stage, params } = ctx;
    const G = Math.max(1, num(params.guiScale, 9));
    const inDuration = num(params.inDuration, 0.6);
    const hold = num(params.hold, 3);
    const outDuration = num(params.outDuration, 0.4);
    const win = overlayWindows(stage.fps, inDuration, hold, outDuration);
    const anchor = ANCHORS.find((a) => a === params.anchor) ?? 'bottom';
    const pattern: PressPattern = params.pressPattern === 'together' || params.pressPattern === 'hold' ? params.pressPattern : 'sequence';
    const keyFont = fontOf(params.keyFont);
    const labelFont = fontOf(params.labelFont);
    const bgOpacity = Math.min(1, Math.max(0, num(params.bgOpacity, 0)));

    const gui = createGui(ctx, G);
    const rows = parseKeys(str(params.keys, ''));
    const names = rows.flat();
    const n = names.length;

    // 键帽上的字：白色、带阴影（游戏按钮的文字）；按字的前进宽度定键宽
    const keyText: TextObject[] = names.map((name) => ctx.text.create({ text: name, size: G, color: rgbOf(params.keyColor, '#FFFFFF'), align: 'center', font: keyFont }));
    const widths: number[][] = [];
    let idx = 0;
    for (const r of rows) widths.push(r.map((name) => keyWidth(name, keyText[idx++]!.width / G)));
    const kb = keyboardLayout(widths);
    const labelString = str(params.label, '').trim();
    const label = labelString === '' ? null : ctx.text.create({ text: labelString, size: G, color: rgbOf(params.labelColor, '#FFFFFF'), align: 'left', font: labelFont });
    const layout = hintLayout(kb, label ? label.width / G : 0, label ? label.height / G : 0, pattern === 'hold' && n > 0);

    // 放不下时整体缩小；边距不超过界面短边的四分之一。底板向外多 4
    const pad = bgOpacity > 0 ? 4 : 0;
    const groupW = layout.width + 2 * pad;
    const groupH = layout.height + 2 * pad;
    const w0 = stage.width / G;
    const h0 = stage.height / G;
    const margin0 = Math.min(Math.max(0, num(params.margin, 16)), Math.min(w0, h0) / 4);
    const k = Math.max(0.05, Math.min(1, (w0 - 2 * margin0) / Math.max(1, groupW), (h0 - 2 * margin0) / Math.max(1, groupH)));
    gui.root.scale.setScalar(k);
    const rest = anchorTopLeft({ width: w0 / k, height: h0 / k }, anchor, groupW, groupH, margin0 / k);
    const ox = Math.round(rest.x) + pad;
    const oy = Math.round(rest.y) + pad;
    const keyAt = (i: number) => {
      const r = kb.keys[i]!;
      return { x: ox + layout.keysX + r.x, y: oy + layout.keysY + r.y, w: r.w };
    };

    // 键身、底板、长按进度条（槽和填充）：一次绘制
    const BG = n;
    const TRACK = n + 1;
    const FILL = n + 2;
    const flat = gui.quads(n + 3, null, 0);
    for (let i = 0; i < n + 3; i++) flat.hide(i);
    if (pad > 0) {
      flat.rect(BG, ox - pad, oy - pad, groupW, groupH);
      flat.color(BG, '#000000', bgOpacity);
    }

    // 键帽：新路径（九宫格贴图，四边平铺，同游戏）→ 旧图集（左右两半拼，和旧版游戏画按钮一样）→ 纯色
    let caps: Caps;
    const normalTex = await ctx.resources.texture(BUTTON, { optional: true });
    const litTex = normalTex ? await ctx.resources.texture(BUTTON_HIGHLIGHTED, { optional: true }) : null;
    if (normalTex && litTex) {
      const make = (tex: typeof normalTex, w: number): SpriteObject => {
        // 照游戏的界面九宫格：四边按原大小平铺，中间按 .mcmeta（按钮没写 stretch_inner，平铺）
        const s = ctx.sprite.create(tex, { pixelSize: G, nineSliceFill: 'tile' });
        s.setSize(w * G, KEY_H * G);
        gui.put(s.object, 0, 0, 1);
        return s;
      };
      const pairs = kb.keys.map((r) => ({ normal: make(normalTex, r.w), lit: make(litTex, r.w) }));
      caps = {
        draw(i, x, y, w, s, lit) {
          const p = pairs[i]!;
          for (const [sprite, on] of [[p.normal, !lit], [p.lit, lit]] as const) {
            sprite.object.visible = on && s > 0;
            sprite.object.position.set((x + w / 2) * G, -(y + KEY_H / 2) * G, 1);
            sprite.object.scale.setScalar(Math.max(1e-4, s));
          }
        },
        commit: () => undefined,
        setOpacity: (a) => {
          for (const p of pairs) {
            p.normal.setOpacity(a);
            p.lit.setOpacity(a);
          }
        },
        dispose: () => undefined,
      };
    } else {
      const atlas = await firstTexture(ctx, [WIDGETS]);
      const scaled = (q: Quads, j: number, x: number, y: number, w: number, h: number, cx: number, cy: number, s: number) =>
        q.rect(j, cx + (x - cx) * s, cy + (y - cy) * s, w * s, h * s);
      if (atlas) {
        const q = gui.quads(n * 2, atlas.texture, 1);
        caps = {
          draw(i, x, y, w, s, lit) {
            const v = lit ? ATLAS_HIGHLIGHT_V : ATLAS_BUTTON_V;
            const wl = Math.floor(w / 2);
            const wr = w - wl;
            const cx = x + w / 2;
            const cy = y + KEY_H / 2;
            scaled(q, i * 2, x, y, wl, KEY_H, cx, cy, s);
            q.region(i * 2, [0, v, wl, KEY_H]);
            scaled(q, i * 2 + 1, x + wl, y, wr, KEY_H, cx, cy, s);
            q.region(i * 2 + 1, [ATLAS_BUTTON_W - wr, v, wr, KEY_H]);
          },
          commit: () => q.commit(),
          setOpacity: (a) => q.setOpacity(a),
          dispose: () => q.dispose(),
        };
      } else {
        const q = gui.quads(n * 2, null, 1);
        caps = {
          draw(i, x, y, w, s, lit) {
            const cx = x + w / 2;
            const cy = y + KEY_H / 2;
            scaled(q, i * 2, x, y, w, KEY_H, cx, cy, s);
            q.color(i * 2, lit ? SOLID_EDGE_PRESSED : SOLID_EDGE);
            scaled(q, i * 2 + 1, x + 1, y + 1, w - 2, KEY_H - 2, cx, cy, s);
            q.color(i * 2 + 1, SOLID_FACE);
          },
          commit: () => q.commit(),
          setOpacity: (a) => q.setOpacity(a),
          dispose: () => q.dispose(),
        };
      }
    }

    // 文字放进场景；位置在 update 里按键帽算
    for (const t of keyText) gui.put(t.object, 0, 0, 2);
    if (label) gui.putText(label, ox + layout.labelX, oy + layout.labelTop, 2);

    const presses = pressSchedule(pattern, n, win.in.end, win.out.start, Math.max(0.05, num(params.pressInterval, 0.35)));
    if (typeof params.sound === 'string') {
      const gain = num(params.volume, 0.5);
      for (const at of sampleCues(presses.map((p) => p.down).filter((at) => at < win.duration))) ctx.audio.cue(params.sound, at, { gain });
    }
    // 键在进入阶段的前 70% 里依次弹出来，说明在后面滑入
    const popEnd = win.in.start + (win.in.end - win.in.start) * 0.7;
    const labelStart = win.in.start + (win.in.end - win.in.start) * 0.45;

    return {
      duration: win.duration,
      cutTime: null,
      update(t: number) {
        const pIn = progress(t, win.in);
        const pOut = progress(t, win.out);
        const a = pIn > 0 ? 1 - pOut : 0;
        gui.root.visible = a > 0;
        if (a <= 0) return;
        // 退出时整体往下沉 4 个界面像素并淡出
        const drop = 4 * pOut * pOut;
        gui.root.position.set(-stage.width / 2, stage.height / 2 - drop * G * k, 0);

        for (let i = 0; i < n; i++) {
          const { x, y, w } = keyAt(i);
          const pop = progress(t, { start: popStart(i, n, win.in.start, popEnd), end: popStart(i, n, win.in.start, popEnd) + POP_TIME });
          const s = backOut(pop);
          const sink = sinkAt(t, i, presses);
          const capY = y + sink * KEY_DEPTH;
          // 键身：键帽下面露出 KEY_DEPTH，按下时被盖住
          if (s > 0) {
            const cx = x + w / 2;
            const cy = y + KEY_H / 2;
            flat.rect(i, cx + (x - cx) * s, cy + (y + KEY_DEPTH - cy) * s, w * s, KEY_H * s);
            flat.color(i, BODY_COLOR, BODY_ALPHA);
          } else flat.hide(i);
          caps.draw(i, x, capY, w, s, sink > 0.5);
          const txt = keyText[i]!;
          txt.object.visible = s > 0;
          // 字的上边在键帽上边 + 6；缩放时绕键帽中心
          const ty = capY + KEY_H / 2 + (KEY_TEXT_DY + txt.height / G / 2 - KEY_H / 2) * s;
          txt.object.position.set((x + w / 2) * G, -ty * G, 2);
          txt.object.scale.setScalar(Math.max(1e-4, s));
          txt.setOpacity(a);
        }
        caps.setOpacity(a);

        if (pattern === 'hold' && n > 0) {
          const fill = holdFill(t, presses);
          const bx = ox + layout.barX;
          const by = oy + layout.barY;
          flat.rect(TRACK, bx, by, layout.barW, BAR_H);
          flat.color(TRACK, '#000000', 0.5 * pIn);
          if (fill > 0) {
            flat.rect(FILL, bx, by, layout.barW * fill, BAR_H);
            flat.color(FILL, rgbOf(params.labelColor, '#FFFFFF'), 1);
          } else flat.hide(FILL);
        }
        flat.setOpacity(a);
        flat.commit();
        caps.commit();

        if (label) {
          const lp = progress(t, { start: labelStart, end: win.in.end });
          const e = 1 - (1 - lp) ** 3;
          label.object.position.x = (ox + layout.labelX - 6 * (1 - e)) * G;
          label.setOpacity(a * lp);
        }
      },
      dispose() {
        flat.dispose();
        caps.dispose();
      },
    };
  },
};

export default template;
