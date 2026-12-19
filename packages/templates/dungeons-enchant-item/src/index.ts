// D017 附魔。只用公开接口，三个槽位共享同一笔点数余额和时间表。
import type { SetupContext, TemplateInstance, TemplateModule } from '@allay/template-sdk';
import { fadeInOut } from '../../_lib/src/fade';
import type { Anchor } from '../../_lib/src/gui';
import { createGui, fontOf, num, str } from '../../_lib/src/gui-kit';
import { overlayWindows } from '../../_lib/src/timing';
import { createEffects } from './effects';
import { enchantPanel } from './panel';
import { createFlowers } from './slots';
import { enchantFrame, enchantLayout, planEnchant, VISUALS } from './timeline';

const template: TemplateModule = {
  async setup(ctx: SetupContext): Promise<TemplateInstance> {
    const { stage, params } = ctx;
    const win = overlayWindows(stage.fps, num(params.inDuration, 0.35), num(params.hold, 3), num(params.outDuration, 0.35));
    const plan = planEnchant(params, win);
    const block = enchantLayout(stage, str(params.anchor, 'center') as Anchor, num(params.scale, 1), num(params.margin, 36));
    const palette = params.generation === '2' ? VISUALS['2'] : VISUALS['1'];
    const layer = ctx.compositions.create({ width: block.width * block.k, height: block.height * block.k });
    const gui = createGui(ctx, block.k);
    layer.scene.add(gui.root);
    gui.root.position.set(-layer.width / 2, layer.height / 2, 0);
    const center = block.point(block.width / 2, block.height / 2);
    layer.object.position.set(center.x, center.y, 0);
    ctx.scene.add(layer.object);
    const id = str(params.item, '');
    const [item, effects, flowers] = await Promise.all([
      id ? ctx.resources.item(id, { optional: true }) : null,
      createEffects(ctx, gui, plan, palette),
      createFlowers(ctx, gui, plan, palette, fontOf(params.bodyFont)),
    ]);
    const panel = enchantPanel(ctx, gui, plan, palette, item, effects.glow, effects.point);
    if (typeof params.enchantSound === 'string') {
      for (const upgrade of plan.upgrades) {
        ctx.audio.cue(params.enchantSound, upgrade.impact, { gain: num(params.volume, 0.7) });
      }
    }
    return {
      duration: win.duration,
      cutTime: null,
      update(t) {
        const alpha = fadeInOut(t, win);
        layer.object.visible = alpha > 0;
        layer.setOpacity(alpha);
        layer.object.scale.setScalar(0.965 + 0.035 * (1 - (1 - alpha) ** 3));
        const frame = enchantFrame(t, plan);
        panel.update(frame);
        flowers.update(frame);
        effects.update(t, frame);
      },
      dispose() {
        panel.dispose();
        flowers.dispose();
        effects.dispose();
      },
    };
  },
};

export default template;
