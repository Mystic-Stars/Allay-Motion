// C327 紫色渐染。场景和圆窗只共享时间轴与深度缓冲。
import type { TemplateModule } from '@allay/template-sdk';
import { transitionClock } from '../../_lib/src/transition-clock';
import { aperture } from './aperture';
import { cellRadius, CUT, iris, SEG } from './layout';
import { workshop } from './workshop';

const template: TemplateModule = {
  async setup(ctx) {
    const clock = transitionClock(ctx, SEG, CUT);
    const scene = await workshop(ctx);
    const mask = aperture(ctx);
    const stepped = Number(ctx.params.band ?? 36) > 0;
    const cutIndex = Math.round(clock.cutTime * ctx.stage.fps);
    clock.cue(30);
    clock.cue(353, 'closeSound', 'closeVolume');
    return {
      duration: clock.duration,
      cutTime: clock.cutTime,
      update(t) {
        const { f, visible, full } = clock.sample(t);
        const exposure = t * ctx.stage.fps;
        const frame = clock.sample(Math.round(exposure) / ctx.stage.fps).f;
        const radius = stepped ? cellRadius(frame) : iris(f).radius;
        const covered = stepped ? radius >= 370 || Math.abs(exposure - cutIndex) <= 1.5 : full;
        const open = visible && (covered || radius > 0);
        // 连续圆沿用精确深度硬边。台阶整格的部分覆盖率在后处理里乘到预乘颜色和透明度上。
        scene.update(open, f, stepped && !covered ? radius : -1, frame >= SEG.outStart);
        mask.update(open, covered || stepped, f > SEG.outStart, radius);
      },
      dispose() {
        scene.dispose();
        mask.dispose();
      },
    };
  },
};
export default template;
