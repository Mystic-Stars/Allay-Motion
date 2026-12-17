// 079 滚动横幅 allay.builtin.ticker（docs/templates/ticker.md）。叠加层：一条横幅从画面上沿或下沿滑进来，左边的标签展开，文字从右往左连续滚过。
// 只用公开的模板接口；布局按界面像素，运动公式（闭式，只依赖 t）在 layout.ts。
import type { SetupContext, TemplateInstance, TemplateModule } from '@allay/template-sdk';
import { overlayWindows, progress } from '../../_lib/src/timing';
import { createGui, fontOf, num, parseFormatted, rgbOf, richText, str, type RichText, type Segment } from '../../_lib/src/gui-kit';
import { copyLeft, type Edge, firstCopy, GAP_SPACES, hiddenFraction, LABEL_PAD_X, labelOpen, loopsSpeed, MAX_LOOPS, PAD_Y, repeatsFor, scrolled, STRIPE, barTop } from './layout';

interface Copy {
  text: RichText;
  /** 界面像素 */
  width: number;
}

const template: TemplateModule = {
  setup(ctx: SetupContext): TemplateInstance {
    const { stage, params } = ctx;
    const win = overlayWindows(stage.fps, num(params.inDuration, 0.5), num(params.hold, 8), num(params.outDuration, 0.5));
    const unit = Math.max(1, num(params.guiScale, 8));
    const gw = stage.width / unit;
    const gh = stage.height / unit;
    const gui = createGui(ctx, unit);
    gui.root.position.set(-stage.width / 2, stage.height / 2, 0);

    const font = fontOf(params.font);
    const color = rgbOf(params.textColor, '#FFFFFF');
    const accent = rgbOf(params.accentColor, '#AA0000');
    const sepColor = rgbOf(params.separatorColor, '#FFFF55');
    const edge: Edge = str(params.edge, 'bottom') === 'top' ? 'top' : 'bottom';
    const bgOpacity = num(params.bgOpacity, 0.5);
    const loops = Math.min(MAX_LOOPS, Math.max(0, Math.round(num(params.loops, 0))));
    const base = { color, bold: false, italic: false, underline: false, strikethrough: false };

    // 横幅只有一行：换行当空格
    const textSegs = parseFormatted(str(params.text, '').replace(/\s+/g, ' ').trim(), base);
    const sep = str(params.separator, '•').trim();
    const gap = ' '.repeat(GAP_SPACES);
    const tail: Segment[] = sep === '' ? [{ ...base, text: gap + gap }] : [{ ...base, text: gap }, { ...base, color: sepColor, text: sep }, { ...base, text: gap }];
    const unitSegs = [...textSegs, ...tail];

    const probe = ctx.text.create({ text: 'A', size: unit, align: 'left', font });
    const lineH = Math.max(8, Math.ceil(probe.height / unit - 1e-6));
    const barH = lineH + 2 * PAD_Y;

    // 左边的标签（可为空）
    const labelStr = str(params.label, '').trim();
    const label = labelStr === '' ? null : ctx.text.create({ text: labelStr, size: unit, color: rgbOf(params.labelColor, '#FFFFFF'), align: 'left', font });
    const labelW = label ? Math.min(gw / 2, label.width / unit + 2 * LABEL_PAD_X) : 0;
    if (label) {
      label.object.scale.setScalar(Math.min(1, (labelW - 2 * LABEL_PAD_X) / Math.max(1e-6, label.width / unit)));
      gui.put(label.object, LABEL_PAD_X, 0, 3);
    }
    const viewW = gw - labelW;

    // 滚动的文字：连续循环用两块首尾相接；滚 n 遍用 n 个（最后一个不带分隔符）
    const copies: Copy[] = [];
    let period = 0;
    let speed = Math.max(1, num(params.speed, 60));
    const scrollStart = win.in.end;
    if (textSegs.length > 0) {
      const one = richText(ctx, unitSegs, unit, font, true);
      const unitW = one.width / unit;
      if (loops === 0) {
        const k = repeatsFor(viewW, unitW);
        const block = Array.from({ length: k }, () => unitSegs).flat();
        for (let i = 0; i < 2; i++) {
          const r = richText(ctx, block, unit, font, true);
          copies.push({ text: r, width: r.width / unit });
        }
        period = copies[0]!.width;
      } else {
        for (let i = 0; i < loops - 1; i++) copies.push({ text: i === 0 ? one : richText(ctx, unitSegs, unit, font, true), width: unitW });
        const last = richText(ctx, textSegs, unit, font, true);
        copies.push({ text: last, width: last.width / unit });
        period = unitW;
        speed = loopsSpeed(loops, viewW, period, copies[copies.length - 1]!.width, win.out.start - scrollStart);
      }
      for (const c of copies) {
        gui.put(c.text.object, 0, 0, 2);
        c.text.object.visible = false;
      }
    }

    const BAR = 0;
    const LINE = 1;
    const plates = gui.quads(2, null, 0);
    // 标签的底在滚动文字之上、标签文字之下：滚过来的字从它下面钻过去
    const tag = gui.quads(1, null, 2.5);
    tag.hide(0);

    return {
      duration: win.duration,
      cutTime: null,
      update(t: number) {
        const pIn = progress(t, win.in);
        const pOut = progress(t, win.out);
        const hid = hiddenFraction(pIn, pOut);
        for (const c of copies) c.text.object.visible = false;
        if (label) label.object.visible = false;
        if (hid >= 1) {
          plates.hide(BAR);
          plates.hide(LINE);
          tag.hide(0);
          plates.commit();
          tag.commit();
          return;
        }

        const shift = hid * (barH + STRIPE) * (edge === 'top' ? -1 : 1);
        const y = barTop(edge, gh, barH) + shift;
        const mid = y + barH / 2;
        plates.rect(BAR, 0, y, gw, barH);
        plates.color(BAR, '#000000', bgOpacity);
        plates.rect(LINE, 0, edge === 'top' ? y + barH : y - STRIPE, gw, STRIPE);
        plates.color(LINE, accent, 1);

        const lo = labelOpen(pIn, pOut);
        if (label && lo > 0) {
          tag.rect(0, 0, y, labelW * lo, barH);
          tag.color(0, accent, 1);
          const a = Math.min(1, Math.max(0, (lo - 0.6) / 0.4));
          if (a > 0) {
            label.object.visible = true;
            label.object.position.y = -mid * unit;
            label.setOpacity(a);
          }
        } else {
          tag.hide(0);
        }

        const s = scrolled(t, scrollStart, speed);
        const visible = (x: number, w: number) => x < gw && x + w > 0;
        if (loops === 0 && copies.length === 2) {
          const j0 = firstCopy(s, viewW, period);
          for (let j = j0; j <= j0 + 1; j++) {
            const c = copies[j % 2]!;
            const x = copyLeft(j, gw, period, s);
            if (!visible(x, c.width)) continue;
            c.text.object.visible = true;
            c.text.object.position.set(x * unit, -mid * unit, 2);
          }
        } else {
          copies.forEach((c, j) => {
            const x = copyLeft(j, gw, period, s);
            if (!visible(x, c.width)) return;
            c.text.object.visible = true;
            c.text.object.position.set(x * unit, -mid * unit, 2);
          });
        }
        plates.commit();
        tag.commit();
      },
      dispose() {
        plates.dispose();
        tag.dispose();
      },
    };
  },
};

export default template;
