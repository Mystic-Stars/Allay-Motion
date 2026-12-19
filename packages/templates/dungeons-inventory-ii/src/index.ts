// D026 背包与装备（二代）。合成整张面板后淡入淡出，保留格子、物品和指针的遮挡关系。
import type { ItemHandle, SetupContext, TemplateInstance, TemplateModule } from '@allay/template-sdk';
import { cursor } from '../../_lib/src/controls/cursor';
import { fadeInOut } from '../../_lib/src/fade';
import type { Anchor } from '../../_lib/src/gui';
import { bool, createGui, fontOf, num, str } from '../../_lib/src/gui-kit';
import { overlayWindows } from '../../_lib/src/timing';
import { BEATS, beatTime, equipmentPlan, inventoryFrame, inventoryLayout } from './layout';
import { numberAtlas, powerWheel } from './numbers';
import { createPanel } from './panel';
import { createSlots } from './slots';

const template: TemplateModule = {
  async setup(ctx: SetupContext): Promise<TemplateInstance> {
    const { stage, params } = ctx;
    const win = overlayWindows(stage.fps, num(params.inDuration, 0.3), num(params.hold, 3), num(params.outDuration, 0.3));
    const layout = inventoryLayout(stage, str(params.anchor, 'center') as Anchor, num(params.scale, 1), num(params.margin, 0));
    const { block } = layout;
    const plan = equipmentPlan(params);
    const ids = new Set<string>();
    for (const entry of [...plan.grid, ...plan.equipment]) {
      if (entry) ids.add(entry.id);
    }
    const icons = new Map<string, ItemHandle | null>();
    await Promise.all(Array.from(ids, async (id) => {
      icons.set(id, await ctx.resources.item(id, { optional: true }));
    }));

    const layer = ctx.compositions.create({ width: block.width * block.k, height: block.height * block.k });
    const gui = createGui(ctx, block.k);
    layer.scene.add(gui.root);
    gui.root.position.set(-layer.width / 2, layer.height / 2, 0);
    layer.object.position.set(block.x(block.width / 2), block.y(block.height / 2), 0);
    ctx.scene.add(layer.object);

    const numbers = numberAtlas(ctx, fontOf(params.titleFont));
    const panel = createPanel(ctx, gui, layout, plan, plan.chosen ? icons.get(plan.chosen.id) ?? null : null);
    const slots = createSlots(ctx, gui, plan, icons, numbers);
    const wheel = powerWheel(ctx, gui, layout, plan, numbers);
    const pointer = plan.chosen && bool(params.cursor, true) ? cursor(ctx) : null;
    if (pointer) gui.root.add(pointer.root);
    if (plan.chosen && typeof params.equipSound === 'string') {
      ctx.audio.cue(params.equipSound, beatTime(win, BEATS.equip), { gain: num(params.volume, 0.7) });
    }
    return {
      duration: win.duration,
      cutTime: null,
      update(t) {
        const frame = inventoryFrame(t, win, plan);
        const alpha = fadeInOut(t, win);
        layer.object.visible = alpha > 0;
        layer.setOpacity(alpha);
        panel.update(frame);
        slots.update(frame);
        wheel.show(frame.power);
        if (pointer) {
          const { x, y, scale } = frame.pointer;
          // 共用光标以 640 × 360 的中心为原点，尖端对准背包局部坐标。
          pointer.update({ x: 320 + x * block.k, y: 180 + y * block.k, scale: scale * block.k, alpha: 1 });
          pointer.root.position.z = 440;
        }
      },
      dispose() {
        pointer?.dispose();
        wheel.dispose();
        slots.dispose();
        panel.dispose();
        numbers.map.dispose();
      },
    };
  },
};
export default template;
