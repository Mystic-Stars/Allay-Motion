// D020 倒下与复活。三种模式共用全屏暗角和时间窗，队伍生命计数独立停靠。
import type { SetupContext, TemplateInstance, TemplateModule } from '@allay/template-sdk';
import { createGui, num } from '../../_lib/src/gui-kit';
import { rescueAt, rescueLayout, rescuePlan } from './layout';
import { rescueRing } from './ring';
import { shade } from './stage';
import { teamLoss } from './team';

const template: TemplateModule = {
  async setup(ctx: SetupContext): Promise<TemplateInstance> {
    const { params, stage } = ctx;
    const plan = rescuePlan(stage.fps, params);
    const layout = rescueLayout(stage, params, plan);
    const { block } = layout;
    const background = await shade(ctx);
    const gui = createGui(ctx, block.k);
    gui.root.position.set(block.x(block.width / 2), block.y(block.height / 2), 0);
    const display = plan.mode === 'team'
      ? teamLoss(ctx, gui, layout, plan)
      : rescueRing(ctx, gui, plan, layout.diameter);

    const gain = num(params.volume, 0.78);
    if (gain > 0 && typeof params.downSound === 'string') ctx.audio.cue(params.downSound, plan.in.start, { gain });
    if (gain > 0 && plan.mode === 'revive' && typeof params.reviveSound === 'string') {
      ctx.audio.cue(params.reviveSound, plan.rescue.end, { gain });
    }

    return {
      duration: plan.duration,
      cutTime: null,
      update(t: number) {
        const frame = rescueAt(plan, t);
        background.update(frame);
        gui.root.visible = frame.visible;
        gui.root.scale.setScalar(frame.scale);
        display.update(frame);
      },
      dispose() {
        ctx.scene.remove(gui.root);
        background.dispose();
        display.dispose();
      },
    };
  },
};

export default template;
