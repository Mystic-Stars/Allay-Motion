// C119 薄刃翻面 allay.builtin.edge-on-token（docs/templates/edge-on-token.md）。
// 一把有厚度的剑（默认原版钻石剑）从画面中央的一点长出来，长大时从竖直顺时针转到偏右约 21°，冲过头再回到原大，
// 停留时角度慢慢摆；退出先胀一下，再一边缩小一边转成侧面。右下有一层淡淡的投影。节奏按参考片逐帧量（见 layout.ts）。
// 只用公开的模板接口：THREE 和所有辅助函数都从 ctx 拿，只从 template-sdk 做类型导入（04-templates.md 4.9）。
import type { SetupContext, TemplateInstance, TemplateModule } from '@allay/template-sdk';
import { bool, num, str } from '../../_lib/src/gui-kit';
import { trackedItem } from '../../_lib/src/item-track';
import { overlayWindows } from '../../_lib/src/timing';
import { CENTER_OFFSET, LENGTH_RATIO, popStart, poseAt } from './layout';

/** 原版剑的贴图里剑身是斜 45° 的 */
const SPRITE_TILT = 45;
/** 原版剑图标的主轴长约是图标边长的 1.3 倍（对角线上，两端各空一点） */
const SPRITE_LENGTH = 1.3;

const template: TemplateModule = {
  async setup(ctx: SetupContext): Promise<TemplateInstance> {
    const { stage, params } = ctx;
    const win = overlayWindows(stage.fps, num(params.inDuration, 1.2), num(params.hold, 2.4), num(params.outDuration, 0.767));
    const overshoot = num(params.overshoot, 0.149);
    // 图标边长：剑的主轴长 = 画高 × 657 / 1080 × scale
    const unit = (stage.height * LENGTH_RATIO * num(params.scale, 1)) / SPRITE_LENGTH;
    const handle = await ctx.resources.item(str(params.item, 'minecraft:diamond_sword'));
    const item = trackedItem(ctx, handle, { spriteTilt: SPRITE_TILT, unit, thickness: num(params.thickness, 3), shadow: num(params.shadow, 0.3), sheen: bool(params.sheen, true) });

    if (typeof params.sound === 'string') ctx.audio.cue(params.sound, popStart(win), { gain: num(params.volume, 0.4) });

    return {
      duration: win.duration,
      cutTime: null,
      update(t: number) {
        const p = poseAt(t, win, overshoot);
        item.update({ x: CENTER_OFFSET[0], y: CENTER_OFFSET[1], scale: p.scale, tilt: p.tilt, width: p.width, sheen: p.sheen });
      },
      dispose() {
        item.dispose();
      },
    };
  },
};

export default template;
