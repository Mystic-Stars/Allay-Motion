// 034 入睡 allay.builtin.sleep-fade（docs/templates/sleep-fade.md）。转场：像躺在床上那样渐暗到全黑，底部是“起床”按钮和聊天输入框；
// 剪辑点在全黑的停留阶段；退出时界面关上、蒙层退去（天亮）。只用公开的模板接口；版式和渐暗曲线在 layout.ts。
import type { SetupContext, TemplateInstance, TemplateModule, TextObject } from '@allay/template-sdk';
import { fitScale } from '../../_lib/src/gui';
import { bool, createGui, fontOf, num, parseFormatted, richText, str, type RichText } from '../../_lib/src/gui-kit';
import { eased, progress, transitionWindows } from '../../_lib/src/timing';
import { createButton, loadButtonSkin } from '../../_lib/src/ui-button';
import { actionbarTop, BUTTON_W, CHAT_INPUT_ALPHA, chatInput, chatLine, cursorOn, leaveButton, NEEDED_H, NEEDED_W, SLEEP_COLOR, sleepAlpha } from './layout';

const PLAIN = { color: '#FFFFFF', bold: false, italic: false, underline: false, strikethrough: false };
/** 界面（按钮、输入框、提示）出现时的短淡入，秒：游戏里是直接出现的，这里避免第一帧硬切 */
const SCREEN_FADE = 0.15;

const template: TemplateModule = {
  async setup(ctx: SetupContext): Promise<TemplateInstance> {
    const { stage, params } = ctx;
    const win = transitionWindows(stage.fps, num(params.inDuration, 2), num(params.hold, 0.6), num(params.outDuration, 1));
    const ease = ctx.ease.from(params.easing ?? 'linear');
    const unit = fitScale(stage, Math.max(1, num(params.guiScale, 5)), NEEDED_W, NEEDED_H);
    const guiW = Math.floor(stage.width / unit);
    const guiH = Math.floor(stage.height / unit);
    const gui = createGui(ctx, unit);
    gui.root.position.set(-stage.width / 2, stage.height / 2, 0);

    // 蒙层：铺满整个舞台（比界面多一圈，不露边）
    const overlay = gui.quads(1, null, 0);
    overlay.rect(0, -1, -1, stage.width / unit + 2, stage.height / unit + 2);
    overlay.color(0, SLEEP_COLOR);
    overlay.commit();

    // 界面上的东西：聊天输入框、光标、一行提示、“起床”按钮
    const fades: { setOpacity(a: number): void }[] = [];
    const showChat = bool(params.showChat, true);
    const input = chatInput(guiW, guiH);
    const boxes = gui.quads(2, null, 1);
    let boxCount = 0;
    if (showChat) {
      boxes.rect(0, input.x, input.y, input.w, input.h);
      boxes.color(0, '#000000', CHAT_INPUT_ALPHA);
      boxCount = 1;
    } else boxes.hide(0);
    boxes.hide(1);
    const chatFont = fontOf(params.chatFont);
    let cursor: TextObject | null = null;
    if (showChat) {
      cursor = ctx.text.create({ text: '_', size: unit, color: '#E0E0E0', align: 'left', font: { ...chatFont, shadow: chatFont.shadow ?? true } });
      gui.putText(cursor, input.textX, input.textY, 2);
    }

    const lineStyle = str(params.lineStyle, 'actionbar');
    const lineSource = str(params.line, '').trim();
    const segments = parseFormatted(lineSource, PLAIN);
    if (segments.some((s) => s.text.trim() !== '')) {
      const line: RichText = richText(ctx, segments, unit, chatFont, true);
      if (lineStyle === 'chat') {
        // 聊天栏的一行：左下，半透明黑底
        const cl = chatLine(guiH);
        boxes.rect(1, cl.x, cl.y, line.width / unit + 4, cl.h);
        boxes.color(1, '#000000', CHAT_INPUT_ALPHA);
        boxCount = 2;
        gui.put(line.object, cl.textX, cl.textY + line.height / unit / 2, 2);
      } else {
        gui.put(line.object, guiW / 2 - line.width / unit / 2, actionbarTop(guiH) + line.height / unit / 2, 2);
      }
      fades.push(line);
    }
    boxes.commit();
    fades.push(boxes);
    if (cursor) fades.push(cursor);

    const skin = await loadButtonSkin(ctx);
    const buttonText = str(params.buttonText, '').trim();
    const pos = leaveButton(guiW, guiH);
    const button = bool(params.showButton, true) ? createButton(ctx, gui, skin, { x: pos.x, y: pos.y, w: BUTTON_W, label: buttonText, font: fontOf(params.buttonFont), z: 1 }) : null;
    if (button) fades.push(button);
    if (boxCount === 0 && !cursor) boxes.object.visible = false;

    // 起床的方式：天亮自己醒（游戏里睡过夜就是这样），或者点“起床”按钮
    const leave = str(params.wake, 'morning') === 'leaveBed' && button !== null;
    const hoverAt = leave ? Math.max(win.cutTime + (win.out.start - win.cutTime) / 2, win.out.start - 0.4) : Infinity;
    const gain = num(params.volume, 0.8);
    if (leave && typeof params.clickSound === 'string') ctx.audio.cue(params.clickSound, Math.max(hoverAt, win.out.start - 0.05), { gain });
    if (typeof params.sleepSound === 'string') ctx.audio.cue(params.sleepSound, win.in.start, { gain });

    return {
      duration: win.duration,
      cutTime: win.cutTime,
      update(t: number) {
        // 蒙层：进入时照游戏渐暗（最后补到全黑），剪辑点前后全黑；退出时退去
        const pin = eased(t, win.in, ease);
        const pout = eased(t, win.out, ease);
        const a = pout > 0 ? 1 - pout : sleepAlpha(pin);
        overlay.setOpacity(a);
        // 界面在进入开始时打开、退出开始时关上（醒来或点了按钮）
        const open = t > win.in.start && t < win.out.start;
        const ui = open ? Math.min(1, progress(t, { start: win.in.start, end: win.in.start + SCREEN_FADE })) : 0;
        gui.root.visible = a > 0 || ui > 0;
        for (const f of fades) f.setOpacity(ui);
        if (cursor) cursor.object.visible = ui > 0 && cursorOn(t - win.in.start);
        button?.setState(t >= hoverAt ? 'hover' : 'normal');
      },
      dispose() {
        overlay.dispose();
        boxes.dispose();
        button?.dispose();
      },
    };
  },
};

export default template;
