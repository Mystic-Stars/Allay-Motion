// D027 快捷背包（二代）。把弹入、移动、换装和退场放在同一条时间轴上。
import type { ItemHandle, SetupContext, TemplateInstance, TemplateModule } from '@allay/template-sdk';
import { createGui, num } from '../../_lib/src/gui-kit';
import { overlayWindows } from '../../_lib/src/timing';
import { BEATS, beatTime, menuFrame, menuLayout, menuPlan } from './layout';
import { createMenu } from './panel';

const template: TemplateModule = {
  async setup(ctx: SetupContext): Promise<TemplateInstance> {
    const { params, stage } = ctx;
    const win = overlayWindows(stage.fps, num(params.inDuration, 0.3), num(params.hold, 2), num(params.outDuration, 0.25));
    const plan = menuPlan(params);
    const layout = menuLayout(stage, plan.slots.length, params);
    const { block } = layout;
    const ids = new Set<string>();
    for (const slot of plan.slots) {
      if (slot) ids.add(slot.id);
    }
    const items = new Map<string, ItemHandle | null>();
    await Promise.all(Array.from(ids, async (id) => {
      items.set(id, await ctx.resources.item(id, { optional: true }));
    }));

    const layer = ctx.compositions.create({ width: block.width * block.k, height: block.height * block.k });
    const gui = createGui(ctx, block.k);
    layer.scene.add(gui.root);
    gui.root.position.set(-layer.width / 2, layer.height / 2, 0);
    ctx.scene.add(layer.object);
    const menu = createMenu(ctx, gui, layout, plan, items);
    if (typeof params.selectSound === 'string') {
      for (const step of plan.steps) {
        ctx.audio.cue(params.selectSound, beatTime(win, step), { gain: num(params.selectVolume, 0.32) });
      }
    }
    if (plan.canSwap && typeof params.swapSound === 'string') {
      ctx.audio.cue(params.swapSound, beatTime(win, BEATS.swap), { gain: num(params.volume, 0.7) });
    }
    return {
      duration: win.duration,
      cutTime: null,
      update(t) {
        const frame = menuFrame(t, win, plan, layout);
        layer.object.position.set(frame.slideX, block.y(block.height / 2), 0);
        layer.object.visible = frame.alpha > 0;
        layer.setOpacity(frame.alpha);
        menu.update(frame);
      },
      dispose: menu.dispose,
    };
  },
};
export default template;
