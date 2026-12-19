// D016 背包与装备。将整块界面压平后淡入淡出，避免图标与格底分别变透明时相互透色。
import type { ItemHandle, SetupContext, TemplateInstance, TemplateModule } from '@allay/template-sdk';
import { cursor } from '../../_lib/src/controls/cursor';
import { fadeInOut } from '../../_lib/src/fade';
import type { Anchor } from '../../_lib/src/gui';
import { bool, createGui, fontOf, num, str } from '../../_lib/src/gui-kit';
import { overlayWindows } from '../../_lib/src/timing';
import { equipAt, inventoryFrame, inventoryLayout, loadout } from './layout';
import { createBackdrop, createDetails } from './panel';
import { createSlots } from './slots';

const template: TemplateModule = {
  async setup(ctx: SetupContext): Promise<TemplateInstance> {
    const { stage, params } = ctx;
    const win = overlayWindows(stage.fps, num(params.inDuration, 0.35), num(params.hold, 3), num(params.outDuration, 0.35));
    const state = loadout(params);
    const layout = inventoryLayout(stage, str(params.anchor, 'center') as Anchor, num(params.scale, 1), num(params.margin, 0));
    const { block } = layout;
    const ids = new Set<string>();
    for (const gear of [...state.grid, ...state.equipped]) {
      if (gear) ids.add(gear.id);
    }
    const icons = new Map<string, ItemHandle | null>();
    const portraitId = str(params.portrait, '');
    const [portrait] = await Promise.all([
      portraitId ? ctx.resources.texture(portraitId, { optional: true, filter: 'linear' }) : null,
      Promise.all([...ids].map(async (id) => {
        icons.set(id, await ctx.resources.item(id, { optional: true }));
      })),
    ]);

    const layer = ctx.compositions.create({ width: block.width * block.k, height: block.height * block.k });
    const gui = createGui(ctx, block.k);
    layer.scene.add(gui.root);
    gui.root.position.set(-layer.width / 2, layer.height / 2, 0);
    layer.object.position.set(block.x(block.width / 2), block.y(block.height / 2), 0);
    ctx.scene.add(layer.object);
    const backdrop = createBackdrop(ctx, gui, layout, state, portrait);
    const slots = createSlots(ctx, gui, layout, state, icons, fontOf(params.titleFont));
    const details = createDetails(ctx, gui, layout, state, state.chosen ? icons.get(state.chosen.id) ?? null : null);
    const pointer = bool(params.cursor, true) && state.chosen ? cursor(ctx) : null;
    if (pointer) gui.root.add(pointer.root);
    if (state.chosen && typeof params.equipSound === 'string') {
      ctx.audio.cue(params.equipSound, equipAt(win), { gain: num(params.volume, 0.7) });
    }

    return {
      duration: win.duration,
      cutTime: null,
      update(t) {
        const frame = inventoryFrame(t, win, layout, state);
        const alpha = fadeInOut(t, win);
        layer.object.visible = alpha > 0;
        layer.setOpacity(alpha);
        backdrop.update(frame);
        slots.update(frame);
        // 详情最迟在拿起物品时展开。短停留时同比压缩共享面板的逐行节奏。
        const reveal = Math.min(1, (win.in.end - win.in.start) + 0.27 * (win.out.start - win.in.end));
        details?.update(frame, (t - win.in.start) / reveal);
        if (pointer) {
          // 共用指针按 640 × 360 画面中心换算。这里把它的尖端放回背包局部坐标。
          const { x, y, scale } = frame.pointer;
          pointer.update({ x: 320 + x * block.k, y: 180 + y * block.k, scale: scale * block.k, alpha: 1 });
          pointer.root.position.z = 440;
        }
      },
      dispose() {
        pointer?.dispose();
        details?.dispose();
        slots.dispose();
        backdrop.dispose();
      },
    };
  },
};
export default template;
