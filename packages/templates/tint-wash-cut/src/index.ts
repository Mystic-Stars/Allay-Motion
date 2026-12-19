// C327 紫色渐染。场景和圆窗只共享时间轴与深度缓冲。
import type { TemplateModule } from '@allay/template-sdk';
import { transitionClock } from '../../_lib/src/transition-clock';
import { aperture } from './aperture';
import { CUT, iris, SEG } from './layout';
import { workshop } from './workshop';

const template: TemplateModule = {
  async setup(ctx) {
    const clock = transitionClock(ctx, SEG, CUT);
    const scene = await workshop(ctx);
    const mask = aperture(ctx);
    clock.cue(30);
    clock.cue(353, 'closeSound', 'closeVolume');
    return {
      duration: clock.duration,
      cutTime: clock.cutTime,
      update(t) {
        const { f, visible, full } = clock.sample(t);
        const { radius } = iris(f);
        const open = visible && (full || radius > 0);
        scene.update(open, f);
        mask.update(open, full, f > SEG.outStart, radius);
      },
      dispose() {
        scene.dispose();
        mask.dispose();
      },
    };
  },
};
export default template;
