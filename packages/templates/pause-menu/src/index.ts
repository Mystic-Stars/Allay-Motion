// 037 游戏菜单 allay.builtin.pause-menu（docs/templates/pause-menu.md）。叠加层：画面压暗，“游戏菜单”和一列按钮出现，
// 其中一个被悬停、按下，菜单关上。只用公开的模板接口；版式按界面像素（layout.ts）。
import type { SetupContext, TemplateInstance, TemplateModule } from '@allay/template-sdk';
import { fadeInOut } from '../../_lib/src/fade';
import { fitScale } from '../../_lib/src/gui';
import { bool, createGui, fontOf, num, str } from '../../_lib/src/gui-kit';
import { overlayWindows } from '../../_lib/src/timing';
import { createButton, loadButtonSkin } from '../../_lib/src/ui-button';
import { argb, gradientRect, tiledRect } from '../../_lib/src/ui-screen';
import { beats, buttonBoxes, DIM_BOTTOM, DIM_TOP, MENU_BACKGROUND, MENU_TILE, neededSize, parseRows, TITLE_Y } from './layout';

const template: TemplateModule = {
  async setup(ctx: SetupContext): Promise<TemplateInstance> {
    const { stage, params } = ctx;
    const win = overlayWindows(stage.fps, num(params.inDuration, 0.15), num(params.hold, 3), num(params.outDuration, 0.15));
    const rows = parseRows(str(params.buttons, ''));
    const need = neededSize(rows.length);
    // 放不下时整体缩小（游戏里不缩：窗口太小时自动界面缩放会变小）
    const unit = fitScale(stage, Math.max(1, num(params.guiScale, 5)), need.width, need.height);
    const guiW = Math.floor(stage.width / unit);
    const guiH = Math.floor(stage.height / unit);
    const gui = createGui(ctx, unit);
    gui.root.position.set(-stage.width / 2, stage.height / 2, 0);

    // 底：1.20.5 起是平铺的菜单背景贴图（游戏还会把底下的世界模糊，模板拿不到底下的画面，只做压暗），之前是竖直渐变
    const dim = Math.min(1, Math.max(0, num(params.dim, 1)));
    const style = str(params.style, 'auto');
    const menuTexture = style === 'javaGradient' ? null : await ctx.resources.texture(MENU_BACKGROUND, { optional: true });
    const coverW = stage.width / unit + 1;
    const coverH = stage.height / unit + 1;
    const background = menuTexture ? tiledRect(ctx, gui, menuTexture, 0, 0, coverW, coverH, MENU_TILE, '#FFFFFF', 0) : gradientRect(ctx, gui, 0, 0, coverW, coverH, argb(DIM_TOP), argb(DIM_BOTTOM), 0);

    // 标题：白字带阴影，水平居中
    const title = str(params.title, '').trim();
    const titleText = title === '' ? null : ctx.text.create({ text: title, size: unit, color: '#FFFFFF', align: 'center', font: { ...fontOf(params.titleFont), shadow: fontOf(params.titleFont).shadow ?? true } });
    if (titleText) gui.putText(titleText, guiW / 2, TITLE_Y, 2);

    // 按钮
    const skin = await loadButtonSkin(ctx);
    const buttonFont = fontOf(params.buttonFont);
    const boxes = buttonBoxes(rows, guiW, guiH);
    const buttons = boxes.map((b) => createButton(ctx, gui, skin, { x: b.x, y: b.y, w: b.w, label: b.label, font: buttonFont, z: 1 }));
    const hoverIndex = Math.round(num(params.hoverIndex, 1));
    const hovered = buttons[hoverIndex - 1] ?? null;
    const beat = beats(win.in.end, win.out.start, bool(params.click, true) && hovered !== null);

    if (beat.clickAt !== null && typeof params.clickSound === 'string') ctx.audio.cue(params.clickSound, beat.clickAt, { gain: num(params.volume, 0.8) });

    return {
      duration: win.duration,
      cutTime: null,
      update(t: number) {
        // 游戏里菜单是直接出现、直接关上的；首末帧要全透明，加了很短的整体淡入淡出
        const a = fadeInOut(t, win);
        gui.root.visible = a > 0;
        background.setOpacity(a * dim);
        titleText?.setOpacity(a);
        hovered?.setState(t >= beat.hoverAt ? 'hover' : 'normal');
        for (const b of buttons) b.setOpacity(a);
      },
      dispose() {
        background.dispose();
        for (const b of buttons) b.dispose();
      },
    };
  },
};

export default template;
