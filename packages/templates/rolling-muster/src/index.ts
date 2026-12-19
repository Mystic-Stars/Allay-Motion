import type { TemplateModule } from '@allay/template-sdk';
import { showcase } from '../../_lib/src/showcase';
import { CUES, pose, SEG, selection } from './motion';
import { portraits } from './portraits';
import { controls, curtain, layout, panel, placard } from './stage';

const template: TemplateModule = {
  async setup(ctx) {
    const s = showcase(ctx, SEG);
    const { stage, params } = ctx;
    const width = stage.width / s.fit;
    const height = stage.height / s.fit;
    const place = layout(width, height, s.fit, params);
    const target = selection(params);
    const board = s.group(place.x - width / 2, place.y - height / 2);
    board.scale.setScalar(place.scale);
    const page = s.group(-320, -180, 0, board);
    const reveal = curtain(ctx, s, place);
    const frame = panel(ctx, s, page);
    const drawRows = await portraits(ctx, s, frame.page, place, target.rows);
    const drawSign = placard(ctx, s, page, place, target.selected);
    const drawControls = controls(ctx, s, page, place);
    const ease = ctx.ease.from(params.easing);
    for (const { at, sound, volume } of CUES) s.cue(at, sound, volume);
    return {
      duration: s.duration,
      cutTime: null,
      update(t) {
        const { f, frame: centerFrame } = s.sample(t);
        // 缓动只改变指针靠近滑块的速度，按下之后一直和滑块同步。
        const approach = 8 + 73 * ease(Math.min(1, Math.max(0, (f - 8) / 73)));
        const p = pose(f, target, approach, centerFrame);
        s.root.visible = p.visible;
        // 根节点的位移处在舞台坐标系，不能再除以界面缩放倍率。
        s.root.position.x = stage.width * p.shift / 640;
        reveal(p);
        frame.update(p);
        drawRows(p);
        drawSign(p);
        drawControls(p);
      },
      dispose: s.dispose,
    };
  },
};

export default template;
