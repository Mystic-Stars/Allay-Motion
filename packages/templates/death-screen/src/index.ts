// 033 死亡画面 allay.builtin.death-screen（docs/templates/death-screen.md）。叠加层：红色渐变蒙上来，“你死了！”两倍大，
// 下面是死因、分数和两个按钮；按钮 1 秒后才可用，然后一个被悬停、点下。只用公开的模板接口；版式在 layout.ts。
import type { SetupContext, TemplateInstance, TemplateModule } from '@allay/template-sdk';
import { fadeInOut } from '../../_lib/src/fade';
import { fitScale } from '../../_lib/src/gui';
import { bool, createGui, fontOf, linesOf, num, parseFormatted, richText, str, type RichText } from '../../_lib/src/gui-kit';
import { overlayWindows } from '../../_lib/src/timing';
import { createButton, loadButtonSkin } from '../../_lib/src/ui-button';
import { argb, gradientRect } from '../../_lib/src/ui-screen';
import { beats, buttonBox, BUTTON_W, CAUSE_Y, GRADIENT_BOTTOM, GRADIENT_TOP, MAX_BUTTONS, NEEDED_H, NEEDED_W, SCORE_Y, TITLE_SCALE, TITLE_Y } from './layout';

const PLAIN = { color: '#FFFFFF', bold: false, italic: false, underline: false, strikethrough: false };

const template: TemplateModule = {
  async setup(ctx: SetupContext): Promise<TemplateInstance> {
    const { stage, params } = ctx;
    const win = overlayWindows(stage.fps, num(params.inDuration, 0.3), num(params.hold, 3.5), num(params.outDuration, 0.3));
    // 放不下时整体缩小（游戏里不缩）；界面宽高按游戏取整数
    const unit = fitScale(stage, Math.max(1, num(params.guiScale, 5)), NEEDED_W, NEEDED_H);
    const guiW = Math.floor(stage.width / unit);
    const guiH = Math.floor(stage.height / unit);
    const gui = createGui(ctx, unit);
    gui.root.position.set(-stage.width / 2, stage.height / 2, 0);

    const background = gradientRect(ctx, gui, 0, 0, stage.width / unit + 1, stage.height / unit + 1, argb(GRADIENT_TOP), argb(GRADIENT_BOTTOM), 0);

    // 标题：放大 2 倍，白字带阴影（阴影跟着放大）
    const titleFont = fontOf(params.titleFont);
    const titleStr = str(params.title, '').trim();
    const title = titleStr === '' ? null : ctx.text.create({ text: titleStr, size: unit * TITLE_SCALE, color: '#FFFFFF', align: 'center', font: { ...titleFont, shadow: titleFont.shadow ?? true } });
    if (title) gui.putText(title, guiW / 2, TITLE_Y, 2);

    // 死因、分数：可以带 § 格式码（分数默认“分数：§e0”，数字是黄色），居中
    const textFont = fontOf(params.textFont);
    const centered = (line: string, gy: number): RichText | null => {
      const segments = parseFormatted(line.trim(), PLAIN);
      if (!segments.some((s) => s.text.trim() !== '')) return null;
      const r = richText(ctx, segments, unit, textFont, true);
      gui.put(r.object, guiW / 2 - r.width / unit / 2, gy + r.height / unit / 2, 2);
      return r;
    };
    const lines = [centered(str(params.cause, ''), CAUSE_Y), centered(str(params.score, ''), SCORE_Y)].filter((l): l is RichText => l !== null);

    // 按钮：最多两个，宽 200
    const skin = await loadButtonSkin(ctx);
    const buttonFont = fontOf(params.buttonFont);
    const labels = linesOf(params.buttons, MAX_BUTTONS);
    const buttons = labels.map((label, i) => {
      const box = buttonBox(i, guiW, guiH);
      return createButton(ctx, gui, skin, { x: box.x, y: box.y, w: BUTTON_W, label, font: buttonFont, state: 'disabled', z: 1 });
    });
    const hoverPick = str(params.hoverButton, 'first');
    const hovered = hoverPick === 'first' ? (buttons[0] ?? null) : hoverPick === 'second' ? (buttons[1] ?? null) : null;
    const beat = beats(win.in.start, win.in.end, win.out.start, hovered !== null, bool(params.click, true));

    const gain = num(params.volume, 0.8);
    if (typeof params.deathSound === 'string') ctx.audio.cue(params.deathSound, beat.open, { gain });
    if (beat.clickAt !== null && typeof params.clickSound === 'string') ctx.audio.cue(params.clickSound, beat.clickAt, { gain });

    return {
      duration: win.duration,
      cutTime: null,
      update(t: number) {
        // 游戏里死亡画面是直接出现的；这里加了整体淡入淡出（首末帧全透明）
        const a = fadeInOut(t, win);
        gui.root.visible = a > 0;
        background.setOpacity(a);
        title?.setOpacity(a);
        for (const l of lines) l.setOpacity(a);
        const enabled = t >= beat.enableAt;
        for (const b of buttons) {
          b.setState(!enabled ? 'disabled' : b === hovered && beat.hoverAt !== null && t >= beat.hoverAt ? 'hover' : 'normal');
          b.setOpacity(a);
        }
      },
      dispose() {
        background.dispose();
        for (const b of buttons) b.dispose();
      },
    };
  },
};

export default template;
