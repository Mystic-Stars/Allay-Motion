// 075 计数器 allay.builtin.counter（docs/templates/counter.md）。叠加层：角落里一个物品图标加一个数字，
// 数字从 from 分几段滚到 to，每到一个停点图标弹一下。数字照物品栏里物品数量的画法（右下角、白字带阴影）。
// 只用公开的模板接口；布局按界面像素，数值和时间公式在 layout.ts。
import type { SetupContext, TemplateInstance, TemplateModule, TextObject } from '@allay/template-sdk';
import { overlayWindows, progress } from '../../_lib/src/timing';
import { sampleCues } from '../../_lib/src/cues';
import { anchorTopLeft, type Anchor } from '../../_lib/src/gui';
import { bool, createGui, fontOf, num, rgbOf, str } from '../../_lib/src/gui-kit';
import {
  BESIDE_SCALE,
  clampValue,
  counterBox,
  counterPlan,
  type CounterLayout,
  formatCount,
  HOP,
  ITEM_SIZE,
  popAt,
  stringAdvance,
  valueAt,
} from './layout';

const ANCHORS: readonly Anchor[] = ['topLeft', 'top', 'topRight', 'left', 'center', 'right', 'bottomLeft', 'bottom', 'bottomRight'];
/** 没有物品贴图时画的纯色方块 */
const FALLBACK_FILL = '#8B8B8B';
const FALLBACK_EDGE = '#373737';

const template: TemplateModule = {
  async setup(ctx: SetupContext): Promise<TemplateInstance> {
    const { stage, params, THREE } = ctx;
    const G = Math.max(1, num(params.guiScale, 12));
    const inDuration = num(params.inDuration, 0.4);
    const count = num(params.count, 3);
    const hold = num(params.hold, 1.5);
    const outDuration = num(params.outDuration, 0.4);
    // 时间线四段：进入、计数、停留、退出；_lib 的时间窗只认三段，把计数和停留合成“停留”
    const win = overlayWindows(stage.fps, inDuration, count + hold, outDuration);
    const countStart = inDuration;
    const countEnd = inDuration + count;

    const from = clampValue(num(params.from, 0), 0);
    const to = clampValue(num(params.to, 64), 64);
    const steps = Math.max(0, Math.min(20, Math.round(num(params.steps, 3))));
    const grouping = bool(params.grouping, false);
    const layout: CounterLayout = params.layout === 'beside' ? 'beside' : 'slot';
    const anchor = ANCHORS.find((a) => a === params.anchor) ?? 'topLeft';
    const color = rgbOf(params.color, '#FFFFFF');
    const doneColor = rgbOf(params.doneColor, '#FFFF55');
    const font = fontOf(params.font);
    const shadowOn = font.shadow !== false;
    const plan = counterPlan(countStart, countEnd, from, to, steps);

    // 字号：slot 版式一个字体像素 = 一个界面像素（和游戏一样），beside 放大 2 倍
    const textScale = layout === 'beside' ? BESIDE_SCALE : 1;
    const size = G * textScale;
    const measure = (s: string) => ctx.text.create({ text: s, size, align: 'left', font }).width / G;

    // 会出现的字：数字，有负数时加负号，分组时加逗号。每个字的前进宽度用“两个字 − 一个字”量（位图字体没有字距调整）
    const charset = [...'0123456789', ...(Math.min(from, to) < 0 ? ['-'] : []), ...(grouping ? [','] : [])];
    const adv: Record<string, number> = {};
    for (const ch of charset) adv[ch] = measure(ch + ch) - measure(ch);
    const maxDigit = Math.max(...[...'0123456789'].map((d) => adv[d]!));
    // 前缀、后缀：行尾、行首的空格按“前缀 + 0 − 0”“0 + 空格 + 0 − 00”量进去
    const prefixRaw = str(params.prefix, '').replace(/^\s+/, '');
    const suffixRaw = str(params.suffix, '').replace(/\s+$/, '');
    const prefixText = prefixRaw.trimEnd();
    const suffixText = suffixRaw.trimStart();
    const prefixAdv = prefixRaw === '' ? 0 : measure(`${prefixRaw}0`) - measure('0');
    const suffixLead = suffixRaw.length - suffixText.length > 0 ? measure(`0${' '.repeat(suffixRaw.length - suffixText.length)}0`) - measure('00') : 0;
    const suffixAdv = suffixText === '' ? 0 : suffixLead + measure(`${suffixText}0`) - measure('0');

    // 最宽时的文字：最长的那个数，每个数字都按最宽的数字算
    const longest = [from, to].map((v) => formatCount(v, grouping)).sort((a, b) => b.length - a.length)[0]!;
    const maxChars = longest.length;
    const digitsMax = [...longest].reduce((w, ch) => w + (/\d/.test(ch) ? maxDigit : adv[ch] ?? maxDigit), 0);
    const lineH = ctx.text.create({ text: '0', size, align: 'left', font }).height / G;
    const shadowW = shadowOn ? textScale : 0;
    const box = counterBox(layout, prefixAdv + digitsMax + suffixAdv, lineH, shadowW);

    // 放不下时整体缩小；边距不超过界面短边的四分之一
    const gui = createGui(ctx, G);
    const w0 = stage.width / G;
    const h0 = stage.height / G;
    const margin0 = Math.min(Math.max(0, num(params.margin, 8)), Math.min(w0, h0) / 4);
    const k = Math.max(0.05, Math.min(1, (w0 - 2 * margin0) / box.width, (h0 - 2 * margin0) / box.height));
    gui.root.scale.setScalar(k);
    const rest = anchorTopLeft({ width: w0 / k, height: h0 / k }, anchor, box.width, box.height, margin0 / k);
    const ox = Math.round(rest.x);
    const oy = Math.round(rest.y);
    gui.root.position.set(-stage.width / 2 + ox * G * k, stage.height / 2 - oy * G * k, 0);

    // 图标：一个枢轴放在图标中心，弹跳时缩放它。物品用游戏物品栏的画法（view: 'gui'），16 个界面像素见方
    const pivot = new THREE.Object3D();
    gui.put(pivot, box.iconX + ITEM_SIZE / 2, box.iconY + ITEM_SIZE / 2, 0);
    const itemHandle = await ctx.resources.item(str(params.item, 'minecraft:diamond'), { optional: true });
    const fallback = itemHandle ? null : gui.quads(2, null, 0);
    if (itemHandle) {
      const icon = itemHandle.single({ view: 'gui' });
      icon.scale.setScalar(ITEM_SIZE * G);
      pivot.add(icon);
    } else if (fallback) {
      // 可选句柄：没有原版素材、或这个物品的贴图不全时画一块纯色方块（带深色边），不用品红黑的占位图
      pivot.add(fallback.object);
      fallback.rect(0, -7, -7, 14, 14);
      fallback.color(0, FALLBACK_EDGE);
      fallback.rect(1, -6, -6, 12, 12);
      fallback.color(1, FALLBACK_FILL);
      fallback.commit();
    }

    // 数字：每个字位、每种字各一个文字对象（文字对象建好后不能改内容），update 里只切换 visible、挪位置。
    // 文字在物品的前面（方块物品有厚度）
    const zText = 12 * G;
    const glyph = (s: string, c: string): TextObject => {
      const t = ctx.text.create({ text: s, size, color: c, align: 'left', font });
      gui.putText(t, 0, box.textTop, zText);
      t.object.visible = false;
      return t;
    };
    const slots = Array.from({ length: maxChars }, () => Object.fromEntries(charset.map((ch) => [ch, glyph(ch, color)])) as Record<string, TextObject>);
    const prefix = prefixText === '' ? null : glyph(prefixText, color);
    const suffix = suffixText === '' ? null : glyph(suffixText, color);
    // 到达终点后整串换成完成色：一个对象画整串（位图字体逐字拼和整串排版的位置相同）
    const finalString = `${prefixRaw}${formatCount(to, grouping)}${suffixRaw}`.trim();
    const finalText = doneColor !== color && finalString !== '' ? glyph(finalString, doneColor) : null;
    const finalBeat = plan.beats[plan.beats.length - 1]!;
    const shown: TextObject[] = [];

    const gain = num(params.volume, 0.8);
    const ticks = plan.beats.filter((b) => !b.final && b.at < win.duration).map((b) => b.at);
    if (typeof params.tickSound === 'string') for (const at of sampleCues(ticks)) ctx.audio.cue(params.tickSound, at, { gain });
    if (typeof params.doneSound === 'string' && finalBeat.at < win.duration) ctx.audio.cue(params.doneSound, finalBeat.at, { gain });

    return {
      duration: win.duration,
      cutTime: null,
      update(t: number) {
        const pIn = progress(t, win.in);
        const pOut = progress(t, win.out);
        const a = pIn * (1 - pOut);
        gui.root.visible = a > 0;
        for (const o of shown) o.object.visible = false;
        shown.length = 0;
        if (a <= 0) return;

        // 图标：进入时回弹着放大，退出时缩没；物品的材质是引擎的，不改它的不透明度
        const pop = popAt(t, plan.beats);
        const enter = pIn >= 1 ? 1 : ctx.ease.backOut(pIn);
        const leave = pOut <= 0 ? 1 : 1 - ctx.ease.cubicIn(pOut);
        pivot.scale.setScalar(Math.max(1e-4, enter * leave * (1 + pop)));
        fallback?.setOpacity(a);

        // 数字：停点上往上跳一下
        const hop = -HOP * textScale * (pop / 0.38);
        const top = box.textTop + hop;
        const show = (o: TextObject, gx: number, alpha: number) => {
          o.object.visible = true;
          o.object.position.set(gx * G, -top * G - o.height / 2, zText);
          o.setOpacity(alpha);
          shown.push(o);
        };
        const done = t >= finalBeat.at;
        const s = formatCount(valueAt(t, plan, from), grouping);
        const total = prefixAdv + stringAdvance(s, adv, maxDigit) + suffixAdv;
        let x = box.textAnchor === 'right' ? box.textX - total : box.textX;
        if (done && finalText) {
          show(finalText, x, a);
          return;
        }
        if (prefix) show(prefix, x, a);
        x += prefixAdv;
        let i = 0;
        for (const ch of s) {
          const o = slots[i]?.[ch];
          if (o) show(o, x, a);
          x += adv[ch] ?? maxDigit;
          i++;
        }
        if (suffix) show(suffix, x + suffixLead, a);
      },
      dispose() {
        fallback?.dispose();
      },
    };
  },
};

export default template;
