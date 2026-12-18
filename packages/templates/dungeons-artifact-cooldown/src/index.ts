// D008 神器冷却 allay.builtin.dungeons-artifact-cooldown（docs/templates/dungeons-artifact-cooldown.md）。叠加层：
// 状态栏上的三个神器格和键位；按下其中一格：白闪一下，格子变灰，一条白线从上往下扫，扫完整格白闪表示好了。
// 只用公开的模板接口；版式和时间公式在 layout.ts（纯函数）。
import type { SetupContext, TemplateInstance, TemplateModule, TextObject } from '@allay/template-sdk';
import { overlayWindows } from '../../_lib/src/timing';
import { fadeInOut } from '../../_lib/src/fade';
import { createGui, fontOf, num, rgbOf, str } from '../../_lib/src/gui-kit';
import { PANEL_FALLBACK, PANEL_TEXTURES } from '../../_lib/src/dungeons/panel';
import { CAP, CAP_X, CAP_Y, ICON, INSET, itemTextureId, KEY_BOTTOM, KEY_RIGHT, KEY_SIZE, pressFlash, readyFlash, SLOT, SLOT_X, slotsBlock, sweepAt } from './layout';

const COOL_GREY = '#353535';
const LINE = 2;

const template: TemplateModule = {
  async setup(ctx: SetupContext): Promise<TemplateInstance> {
    const { stage, params } = ctx;
    const win = overlayWindows(stage.fps, num(params.inDuration, 0.3), num(params.hold, 3.8), num(params.outDuration, 0.4));
    const block = slotsBlock(stage, str(params.position, 'game'), num(params.scale, 1.5));
    const k = block.k;
    const gui = createGui(ctx, k);
    gui.root.position.set(block.x(0), block.y(0), 0);

    const slotTex = await ctx.resources.texture(PANEL_TEXTURES.artifactSlot, { optional: true, filter: 'linear' });
    const slots = gui.quads(3, slotTex, 0);
    SLOT_X.forEach((x, i) => {
      slots.rect(i, x, 0, SLOT, SLOT);
      if (!slotTex) slots.color(i, PANEL_FALLBACK);
    });
    slots.commit();

    // 图标：物品参数取它的物品贴图（像素画，最近邻）；方块或没有贴图时不画（格子空着，和游戏里空的神器格一样）
    const ids = [params.artifact1, params.artifact2, params.artifact3].map((v) => str(v, ''));
    const icons = await Promise.all(
      ids.map(async (id, i) => {
        const tid = id ? itemTextureId(id) : null;
        const tex = tid ? await ctx.resources.texture(tid, { optional: true }) : null;
        if (!tex) return null;
        const q = gui.quads(1, tex, 0.2);
        q.rect(0, SLOT_X[i]! + (SLOT - ICON) / 2, (SLOT - ICON) / 2, ICON, ICON);
        q.commit();
        return q;
      }),
    );

    // 冷却：按下的那格一块灰、一条白线、一块白闪，都在斜面里面
    const cover = gui.quads(3, null, 0.4);
    const inner = SLOT - 2 * INSET;

    // 键位：键盘是格子右下角的数字；手柄是右下角的小方块加字母
    const keyStyle = str(params.keyStyle, 'keyboard');
    const labels = str(params.keyLabels, '1 2 3').trim().split(/\s+/).filter(Boolean);
    const font = fontOf(params.keyFont);
    const color = rgbOf(params.keyColor, '#FFFFFF');
    const keyTexts: TextObject[] = [];
    let caps: ReturnType<typeof gui.quads> | null = null;
    if (keyStyle === 'gamepad') {
      const capTex = await ctx.resources.texture(PANEL_TEXTURES.keyCap, { optional: true, filter: 'linear' });
      caps = gui.quads(3, capTex, 0.6);
      SLOT_X.forEach((x, i) => {
        caps!.rect(i, x + CAP_X, CAP_Y, CAP, CAP);
        if (!capTex) caps!.color(i, '#2e2e2e');
      });
      caps.commit();
    }
    if (keyStyle !== 'none')
      SLOT_X.forEach((x, i) => {
        const label = labels[i] ?? '';
        if (!label) return;
        if (keyStyle === 'gamepad') {
          const t = ctx.text.create({ text: label, size: KEY_SIZE * 0.8 * k, color, align: 'center', font });
          gui.put(t.object, x + CAP_X + CAP / 2, CAP_Y + CAP / 2, 0.7);
          keyTexts.push(t);
        } else {
          const t = ctx.text.create({ text: label, size: KEY_SIZE * k, color, align: 'right', font });
          gui.put(t.object, x + SLOT + KEY_RIGHT, KEY_BOTTOM - t.height / k / 2, 0.7);
          keyTexts.push(t);
        }
      });

    const use = Math.max(0, Math.min(2, Math.round(num(params.use, 1)) - 1));
    const useAt = win.in.end + num(params.useAt, 0.5);
    const cooldown = Math.max(0.05, num(params.cooldown, 2));
    const readyAt = useAt + cooldown;
    const gain = num(params.volume, 0.7);
    if (typeof params.useSound === 'string') ctx.audio.cue(params.useSound, useAt, { gain });
    if (typeof params.readySound === 'string') ctx.audio.cue(params.readySound, readyAt, { gain });

    return {
      duration: win.duration,
      cutTime: null,
      update(t: number) {
        const a = fadeInOut(t, win);
        for (let i = 0; i < 3; i++) cover.hide(i);
        const x0 = SLOT_X[use]! + INSET;
        const dt = t - useAt;
        const sweep = sweepAt(dt, cooldown);
        if (sweep !== null) {
          // 还没扫到的部分（线下面）是灰的；线本身白色
          const lineY = INSET + inner * sweep;
          cover.rect(0, x0, lineY, inner, INSET + inner - lineY);
          cover.color(0, COOL_GREY, 0.88);
          cover.rect(1, x0, lineY - LINE / 2, inner, LINE);
          cover.color(1, '#ffffff', 1);
        }
        const white = Math.max(pressFlash(dt), readyFlash(t - readyAt));
        if (white > 0) {
          cover.rect(2, x0, INSET, inner, inner);
          cover.color(2, '#ffffff', white);
        }
        cover.commit();
        for (const q of [slots, cover, caps, ...icons]) q?.setOpacity(a);
        for (const t2 of keyTexts) t2.setOpacity(a);
      },
      dispose() {
        for (const q of [slots, cover, caps, ...icons]) q?.dispose();
      },
    };
  },
};

export default template;
