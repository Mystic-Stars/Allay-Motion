// D021 合作玩家。所有时刻在 setup 中确定，加入、状态变化和提示条分别按绝对时间求值。
import type { SetupContext, TemplateInstance, TemplateModule } from '@allay/template-sdk';
import { num, str } from '../../_lib/src/gui-kit';
import { healthAt, partyAt, partyLayout, partyPlan } from './layout';
import { joinBanner, playerRow } from './panel';
import { portraits } from './portraits';
import { parsePlayers } from './roster';

const template: TemplateModule = {
  async setup(ctx: SetupContext): Promise<TemplateInstance> {
    const { params, stage } = ctx;
    const members = parsePlayers(params.players);
    const plan = partyPlan(stage.fps, params, members.length);
    const layout = partyLayout(stage, params, members.length, plan.join);
    const round = num(params.round, 0.22);
    const portraitsByRow = await portraits(ctx, members, layout.face * layout.block.k, round);
    const rows = members.map((member, i) => playerRow(ctx, layout, member, portraitsByRow.faces[i] ?? null, round));
    const newcomer = members[plan.join];
    const banner = newcomer && str(params.joinText, '').trim() ? joinBanner(ctx, layout, newcomer) : null;

    const joinGain = num(params.joinVolume, 0.7);
    if (newcomer && typeof params.joinSound === 'string' && joinGain > 0) {
      ctx.audio.cue(params.joinSound, plan.arrive.start, { gain: joinGain });
    }
    const downGain = num(params.downVolume, 0.6);
    if (plan.down >= 0 && plan.from > plan.to && typeof params.downSound === 'string' && downGain > 0) {
      ctx.audio.cue(params.downSound, plan.change.start, { gain: downGain });
    }

    return {
      duration: plan.duration,
      cutTime: null,
      update(t: number) {
        const frame = partyAt(plan, t);
        rows.forEach((row, i) => {
          const entering = i === plan.join;
          row.root.visible = frame.visible && (!entering || frame.joined);
          row.root.position.set(layout.x(entering ? frame.joinShift : frame.shift), layout.y(i, frame.gap), 0);
          row.update(healthAt(plan, i, members[i]!.health, t), entering ? frame.shine : 0);
        });
        if (banner) {
          banner.root.visible = frame.visible && frame.toastVisible;
          banner.root.position.set(layout.x(frame.toastShift), layout.toastY, 0);
        }
      },
      dispose() {
        for (const row of rows) row.dispose();
        portraitsByRow.dispose();
        banner?.dispose();
      },
    };
  },
};

export default template;
