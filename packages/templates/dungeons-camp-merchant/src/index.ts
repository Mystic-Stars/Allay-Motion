// D022 营地商人，交易界面只在模板 Worker 内按时间演示。
import type { ItemHandle, SetupContext, TemplateInstance, TemplateModule } from '@allay/template-sdk';
import { cursor } from '../../_lib/src/controls/cursor';
import { glowTexture } from '../../_lib/src/dungeons/glow';
import { fadeInOut } from '../../_lib/src/fade';
import type { Anchor } from '../../_lib/src/gui';
import { bool, createGui, num, str } from '../../_lib/src/gui-kit';
import { overlayWindows } from '../../_lib/src/timing';
import { sealTexture } from './art';
import { createDetails } from './details';
import { createShelf } from './shelf';
import { eventTime, merchantLayout, TRADE, tradeFrame, tradePlan } from './trade';

const template: TemplateModule = {
  async setup(ctx: SetupContext): Promise<TemplateInstance> {
    const { stage, params } = ctx;
    const win = overlayWindows(stage.fps, num(params.inDuration, 0.35), num(params.hold, 3.6), num(params.outDuration, 0.35));
    const plan = tradePlan(params);
    const layout = merchantLayout(stage, str(params.anchor, 'center') as Anchor, num(params.scale, 1), num(params.margin, 0));
    const { block } = layout;
    const currency = str(params.currency, '');
    const ids = new Set<string>();
    if (currency) ids.add(currency);
    for (const good of plan.goods) {
      if (good) ids.add(good.id);
    }
    const icons = new Map<string, ItemHandle | null>();
    const sealId = str(params.sealImage, '');
    const [imported] = await Promise.all([
      sealId && plan.reveal ? ctx.resources.texture(sealId, { optional: true, filter: 'linear' }) : null,
      Promise.all([...ids].map(async (id) => {
        icons.set(id, await ctx.resources.item(id, { optional: true }));
      })),
    ]);
    const seal = plan.reveal ? imported ?? sealTexture(ctx, plan.merchant.strap) : null;
    const glow = glowTexture(ctx, 128, 0.1);

    // 整张商店合成后再淡出，半透明的底和三维商品一起过渡。
    const layer = ctx.compositions.create({ width: block.width * block.k, height: block.height * block.k });
    const gui = createGui(ctx, block.k);
    layer.scene.add(gui.root);
    gui.root.position.set(-layer.width / 2, layer.height / 2, 0);
    layer.object.position.set(block.x(block.width / 2), block.y(block.height / 2), 0);
    ctx.scene.add(layer.object);
    const shelf = createShelf(ctx, gui, plan, layout, icons, seal, !!imported, glow);
    const details = createDetails(ctx, gui, plan, layout, icons, seal, !!imported, glow);
    const pointer = plan.selected && bool(params.cursor, true) ? cursor(ctx) : null;
    if (pointer) gui.root.add(pointer.root);
    if (plan.accepted) {
      if (typeof params.buySound === 'string') {
        ctx.audio.cue(params.buySound, eventTime(win, TRADE.pay), { gain: num(params.volume, 0.75) });
      }
      if (typeof params.merchantSound === 'string') {
        ctx.audio.cue(params.merchantSound, eventTime(win, plan.reveal ? TRADE.show : TRADE.flip), { gain: num(params.voiceVolume, 0.52) });
      }
    }

    return {
      duration: win.duration,
      cutTime: null,
      update(t) {
        const alpha = fadeInOut(t, win);
        layer.object.visible = alpha > 0;
        layer.setOpacity(alpha);
        const frame = tradeFrame(t, win, plan, layout);
        shelf.update(frame);
        details.update(frame);
        if (pointer) {
          const { x, y, scale } = frame.pointer;
          // 共用指针的原点是 640 × 360 的中心，把尖端换算到面板局部位置。
          pointer.update({ x: 320 + x * block.k, y: 180 + y * block.k, scale: scale * block.k, alpha: 1 });
          pointer.root.position.z = 460;
        }
      },
      dispose() {
        pointer?.dispose();
        shelf.dispose();
        details.dispose();
        glow.dispose();
        if (!imported) seal?.dispose();
      },
    };
  },
};

export default template;
