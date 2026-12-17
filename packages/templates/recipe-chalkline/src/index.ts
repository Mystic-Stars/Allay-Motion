import type { TemplateModule } from '@allay/template-sdk';
import { bool, num } from '../../_lib/src/gui-kit';
import { formula } from '../../_lib/src/nine-grid';
import { chalkPaper } from './paper';

const SEG = { inStart: 1, inEnd: 51, outStart: 212, outEnd: 235 };

const template: TemplateModule = {
  async setup(ctx) {
    const sheet = await formula(ctx, SEG, {
      paper: chalkPaper(ctx), filled: num(ctx.params.filled, 9), numbers: bool(ctx.params.showOrder, true),
    });
    const fps = ctx.stage.fps;
    return {
      duration: sheet.clock.duration, cutTime: null,
      update(t) {
        const sample = sheet.clock.sample(t);
        // 三段分别线性伸缩。用本子帧相对输出帧心的位移换算实际步长，中心采样无需展宽。
        const delta = t * fps - Math.round(t * fps);
        const step = Math.abs(delta) < 1e-8 ? 0 : (sample.f - sample.frame) / delta;
        sheet.draw({ ...sample, step });
      },
      dispose: sheet.dispose,
    };
  },
};
export default template;
