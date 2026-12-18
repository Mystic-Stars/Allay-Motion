// 089 速通计时 allay.builtin.speedrun-timer（docs/templates/speedrun-timer.md）。叠加层：角落里的计时器走到点停住、变色、弹一下，下面一行分段名。
// 只用公开的模板接口；布局按界面像素，时间公式和数字格子在 layout.ts。
// 数字等宽：每个格子按 '0'–'9' 各建一个文字对象（停住前后两种颜色各一套），update 里只切换可见，数字宽度变化不会让整串抖动。
import type { SetupContext, TemplateInstance, TemplateModule, TextObject } from '@allay/template-sdk';
import { overlayWindows, progress } from '../../_lib/src/timing';
import { anchorTopLeft, type Anchor } from '../../_lib/src/gui';
import { createGui, fontOf, num, rgbOf, str } from '../../_lib/src/gui-kit';
import { BIG, donePop, doneFlash, doneTime, fitPanel, formatOf, PAD, parseTime, SMALL, slideOut, slotChars, slotsFor, SPLIT_GAP, timerValue } from './layout';

const ANCHORS: readonly Anchor[] = ['topLeft', 'topRight', 'bottomLeft', 'bottomRight'];
const DIGITS = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'];

const template: TemplateModule = {
  setup(ctx: SetupContext): TemplateInstance {
    const { stage, params, THREE } = ctx;
    const hold = num(params.hold, 8);
    const win = overlayWindows(stage.fps, num(params.inDuration, 0.4), hold, num(params.outDuration, 0.4));
    const unit = Math.max(1, num(params.guiScale, 4));
    const gw = stage.width / unit;
    const gh = stage.height / unit;
    const gui = createGui(ctx, unit);
    const rootX = -stage.width / 2;
    gui.root.position.set(rootX, stage.height / 2, 0);

    const format = formatOf(params.format);
    const mode = str(params.mode, 'finish') === 'running' ? 'running' : 'finish';
    const startAt = parseTime(str(params.startAt, '')) ?? 0;
    const stopAt = Math.max(startAt, parseTime(str(params.stopAt, '')) ?? startAt);
    const doneAt = doneTime(win.in.end, hold, num(params.doneHold, 2.5));
    const runFrom = win.in.end;
    const finish = mode === 'finish';
    const maxValue = finish ? stopAt : timerValue(win.duration, 'running', startAt, stopAt, doneAt, runFrom);
    const slots = slotsFor(maxValue, format);

    const font = fontOf(params.font);
    const colors = finish ? [rgbOf(params.color, '#FFFFFF'), rgbOf(params.doneColor, '#55FF55')] : [rgbOf(params.color, '#FFFFFF')];
    const anchorParam = str(params.anchor, 'topRight');
    const anchor: Anchor = (ANCHORS as readonly string[]).includes(anchorParam) ? (anchorParam as Anchor) : 'topRight';
    const rightSide = anchor === 'topRight' || anchor === 'bottomRight';
    const margin = num(params.margin, 8);

    // 量字宽：一个字的宽度，以及两个字连排时多出来的字间距（不同字体不一样）
    const measure = (text: string, scale: number) => ctx.text.create({ text, size: unit * scale, align: 'left', font }).width / unit;
    const metrics = (scale: number) => {
      const digit = Math.max(...DIGITS.map((d) => measure(d, scale)));
      const gap = Math.max(0, measure('00', scale) - 2 * measure('0', scale));
      return { digit, gap, colon: measure(':', scale), dot: measure('.', scale), height: ctx.text.create({ text: '0', size: unit * scale, align: 'left', font }).height / unit };
    };
    const big = metrics(BIG);
    const small = slots.some((s) => s.small) ? metrics(SMALL) : big;

    // 格子从右往左排；每格的中心（相对整串计时数字的右边，界面像素）
    const cellW = slots.map((s) => {
      const m = s.small ? small : big;
      return s.kind === 'digit' ? m.digit : s.kind === 'colon' ? m.colon : m.dot;
    });
    const centers: number[] = new Array<number>(slots.length).fill(0);
    let x = 0;
    for (let i = slots.length - 1; i >= 0; i--) {
      centers[i] = x - cellW[i]! / 2;
      x -= cellW[i]! + (slots[i]!.small ? small.gap : big.gap);
    }
    const timerW = -x - big.gap;
    const timerH = big.height;

    // 计时数字放在一个组里，停住时整组绕自己的中心弹一下
    const group = new THREE.Object3D();
    const glyphs: Map<string, TextObject>[][] = slots.map((slot, i) =>
      colors.map((color) => {
        const map = new Map<string, TextObject>();
        const chars = slot.kind === 'digit' ? DIGITS : [slot.kind === 'colon' ? ':' : '.'];
        const scale = slot.small ? SMALL : BIG;
        const h = (slot.small ? small : big).height;
        for (const ch of chars) {
          const t = ctx.text.create({ text: ch, size: unit * scale, color, align: 'center', font });
          // 小一号的字底边对齐
          t.object.position.set((centers[i]! + timerW / 2) * unit, -(timerH - h) / 2 * unit, 0);
          t.object.visible = false;
          group.add(t.object);
          map.set(ch, t);
        }
        return map;
      }),
    );

    const splitStr = str(params.split, '').trim();
    const split = splitStr === '' ? null : ctx.text.create({ text: splitStr, size: unit, color: rgbOf(params.splitColor, '#AAAAAA'), align: rightSide ? 'right' : 'left', font: fontOf(params.splitFont) });
    const splitH = split ? split.height / unit : 0;
    const splitW = split ? split.width / unit : 0;

    const panelW = Math.max(timerW, splitW) + 2 * PAD;
    const panelH = timerH + (split ? SPLIT_GAP + splitH : 0) + 2 * PAD;
    // 放不下时整个界面坐标系缩小（以左上角为原点），布局在缩小后的“虚拟界面”里算
    const fit = fitPanel(gw, gh, panelW, panelH, margin);
    gui.root.scale.setScalar(fit.k);
    const pos = anchorTopLeft({ width: gw / fit.k, height: gh / fit.k }, anchor, panelW, panelH, fit.margin);
    const timerRight = pos.x + panelW - PAD;
    gui.put(group, timerRight - timerW / 2, pos.y + PAD + timerH / 2, 2);
    if (split) {
      gui.put(split.object, rightSide ? pos.x + panelW - PAD : pos.x + PAD, pos.y + PAD + timerH + SPLIT_GAP + splitH / 2, 2);
    }

    const PANEL = 0;
    const FLASH = 1;
    const plates = gui.quads(2, null, 0);
    plates.rect(PANEL, pos.x, pos.y, panelW, panelH);
    plates.color(PANEL, '#000000', num(params.bgOpacity, 0.5));
    plates.rect(FLASH, pos.x, pos.y, panelW, panelH);
    plates.color(FLASH, colors[colors.length - 1]!, 0);
    plates.commit();
    // 滑出画面要走的路：面板宽加边距
    const travel = (panelW + fit.margin) * unit * fit.k * (rightSide ? 1 : -1);

    if (finish && typeof params.doneSound === 'string' && doneAt < win.duration) {
      ctx.audio.cue(params.doneSound, doneAt, { gain: num(params.doneVolume, 0.6) });
    }

    return {
      duration: win.duration,
      cutTime: null,
      update(t: number) {
        const hid = slideOut(progress(t, win.in), progress(t, win.out));
        gui.root.visible = hid < 1;
        gui.root.position.x = rootX + hid * travel;
        for (const set of glyphs) for (const map of set) for (const g of map.values()) g.object.visible = false;
        if (hid >= 1) return;

        const done = finish && t >= doneAt;
        const set = done ? 1 : 0;
        const chars = slotChars(timerValue(t, mode, startAt, stopAt, doneAt, runFrom), format, slots.length);
        chars.forEach((ch, i) => {
          const g = ch === '' ? undefined : glyphs[i]![set]!.get(ch);
          if (g) g.object.visible = true;
        });
        group.scale.setScalar(1 + (finish ? donePop(t - doneAt) : 0));
        plates.color(FLASH, colors[colors.length - 1]!, finish ? doneFlash(t - doneAt) : 0);
        plates.commit();
      },
      dispose() {
        plates.dispose();
      },
    };
  },
};

export default template;
