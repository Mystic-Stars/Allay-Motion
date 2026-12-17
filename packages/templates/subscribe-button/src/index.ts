// 080 订阅按钮 allay.builtin.subscribe-button（docs/templates/subscribe-button.md）。叠加层。
// 一个原版样式的按钮从下面滑上来；指针移过去，按钮变成悬停的样子；按下时“咔哒”一声、整体缩一下，
// 文字从“订阅”换成“已订阅”（按钮变成不可用的灰色），旁边的钟照游戏里钟被敲响的样子摇起来；退出时往下滑走。
// 不画任何视频平台的图形：按钮、钟都是游戏里的东西，指针是自己画的箭头。数值在 layout.ts。
import type { SetupContext, TemplateInstance, TemplateModule } from '@allay/template-sdk';
import { anchorTopLeft, fitScale, guiLayout, type Anchor } from '../../_lib/src/gui';
import { bool, createGui, fontOf, num, str } from '../../_lib/src/gui-kit';
import { overlayWindows, progress } from '../../_lib/src/timing';
import { createButton, loadButtonSkin, type ButtonState } from '../../_lib/src/ui-button';
import { BELL, BUTTON_H, bellAngle, CURSOR_CELL, cursorOffset, cursorRuns, cubicOut, inButton, panelLayout, pressScale, slideState, timeline } from './layout';

const ANCHORS: readonly Anchor[] = ['topLeft', 'top', 'topRight', 'left', 'center', 'right', 'bottomLeft', 'bottom', 'bottomRight'];
/** 没有钟的贴图时画的金色方块 */
const BELL_FALLBACK = '#E9B115';

const template: TemplateModule = {
  async setup(ctx: SetupContext): Promise<TemplateInstance> {
    const { THREE, stage, params } = ctx;
    const inDuration = num(params.inDuration, 0.5);
    const hold = num(params.hold, 2.6);
    const win = overlayWindows(stage.fps, inDuration, hold, num(params.outDuration, 0.4));
    const showBell = bool(params.showBell, true);
    const showCursor = bool(params.cursor, true);
    const afterDisabled = str(params.afterStyle, 'disabled') !== 'normal';
    const label = str(params.label, '');
    const after = str(params.labelAfter, '');
    const font = fontOf(params.labelFont);
    const anchor = ANCHORS.find((a) => a === params.anchor) ?? 'bottom';
    const marginPx = Math.max(0, num(params.margin, 16));

    // 先按 1 个设计单位一个界面像素量文字，定下按钮的宽
    const measure = (text: string) => (text.trim() === '' ? 0 : ctx.text.create({ text, size: 1, align: 'center', font }).width);
    const panel = panelLayout(measure(label), measure(after), showBell);
    const G = fitScale(stage, Math.max(1, num(params.guiScale, 6)), panel.width + 2 * marginPx, panel.height + 2 * marginPx);
    const layout = guiLayout(stage, G);
    const pos = anchorTopLeft(layout, anchor, panel.width, panel.height, marginPx);

    const gui = createGui(ctx, G);
    const base = new THREE.Vector3(-stage.width / 2 + pos.x * G, stage.height / 2 - pos.y * G, 0);
    gui.root.position.copy(base);

    const skin = await loadButtonSkin(ctx);
    const before = createButton(ctx, gui, skin, { x: 0, y: 0, w: panel.buttonW, label, font, state: 'normal' });
    const done = createButton(ctx, gui, skin, { x: 0, y: 0, w: panel.buttonW, label: after, font, state: afterDisabled ? 'disabled' : 'normal' });

    // 钟：物品图标（游戏物品栏的画法），绕它的上沿中点摇
    const bellPivot = new THREE.Object3D();
    gui.put(bellPivot, panel.bellX + BELL / 2, panel.bellY + 1, 3);
    let bellOwn: { dispose(): void } | null = null;
    if (showBell) {
      const handle = await ctx.resources.item('minecraft:bell', { optional: true });
      if (handle) {
        const icon = handle.single({ view: 'gui' });
        icon.scale.setScalar(BELL * G);
        icon.position.set(0, -(BELL / 2 - 1) * G, 0);
        bellPivot.add(icon);
      } else {
        const g = createGui(ctx, G);
        bellPivot.add(g.root);
        const q = g.quads(1, null, 0);
        q.rect(0, -6, 1, 12, 12);
        q.color(0, BELL_FALLBACK);
        q.commit();
        bellOwn = q;
      }
    }

    // 指针：一批纯色矩形（黑边、白芯），单独一个根节点，按 t 移动
    const cursorGui = createGui(ctx, G);
    const runs = cursorRuns();
    const cursorQuads = cursorGui.quads(runs.length, null, 10);
    runs.forEach(([c, r, len, ch], i) => {
      cursorQuads.rect(i, c * CURSOR_CELL, r * CURSOR_CELL, len * CURSOR_CELL, CURSOR_CELL);
      cursorQuads.color(i, ch === 'X' ? '#000000' : '#FFFFFF');
    });
    cursorQuads.commit();
    cursorGui.root.visible = false;

    const tl = timeline(win.in.end, hold, num(params.pressAt, 0.45), showCursor);
    const from: [number, number] = [panel.buttonW / 2 + 36, 30];
    const gain = num(params.volume, 0.7);
    if (typeof params.clickSound === 'string') ctx.audio.cue(params.clickSound, tl.press, { gain });
    if (showBell && typeof params.bellSound === 'string') ctx.audio.cue(params.bellSound, tl.bell, { gain: num(params.bellVolume, 0.5) });

    const center = new THREE.Vector3((panel.buttonW / 2) * G, -(BUTTON_H / 2) * G, 0);
    return {
      duration: win.duration,
      cutTime: null,
      update(t: number) {
        const pin = progress(t, win.in);
        const pout = progress(t, win.out);
        const s = slideState(pin, pout);
        const visible = s.opacity > 0;
        const pressed = t >= tl.press;

        // 整体：滑动 + 按下时缩一下（绕按钮中心）
        const k = pressScale(t, tl.press);
        gui.root.scale.setScalar(k);
        gui.root.position.set(base.x + center.x * (1 - k), base.y + center.y * (1 - k) - s.dy * G, 0);
        gui.root.visible = visible;

        // 指针在不在按钮上：决定悬停的样子
        const [ox, oy] = cursorOffset(t, tl, from);
        const cx = panel.buttonW / 2 + ox;
        const cy = BUTTON_H / 2 + oy;
        const cursorOn = showCursor && t >= tl.cursorStart;
        const hovering = cursorOn && inButton(cx, cy, panel.buttonW);
        const stateBefore: ButtonState = hovering ? 'hover' : 'normal';
        const stateAfter: ButtonState = afterDisabled ? 'disabled' : hovering ? 'hover' : 'normal';
        before.setVisible(visible && !pressed);
        done.setVisible(visible && pressed);
        before.setState(stateBefore);
        done.setState(stateAfter);
        before.setOpacity(s.opacity);
        done.setOpacity(s.opacity);

        // 钟：跟着进出缩放（物品图标不能改不透明度），按下后摇 50 刻
        const bellIn = cubicOut(Math.min(1, pin * 1.3)) * (1 - cubicOut(pout));
        bellPivot.scale.setScalar(bellIn);
        bellPivot.rotation.z = bellAngle((t - tl.bell) * 20);

        // 指针：进场时淡入，退出时跟着淡出
        const cursorAlpha = cursorOn ? Math.min(1, (t - tl.cursorStart) / 0.15) * (1 - pout) : 0;
        cursorGui.root.visible = cursorAlpha > 0 && visible;
        cursorQuads.setOpacity(cursorAlpha);
        cursorGui.root.scale.setScalar(k);
        cursorGui.root.position.set(gui.root.position.x + cx * G * k, gui.root.position.y - cy * G * k, 0);
      },
      dispose() {
        before.dispose();
        done.dispose();
        cursorQuads.dispose();
        bellOwn?.dispose();
      },
    };
  },
};

export default template;
