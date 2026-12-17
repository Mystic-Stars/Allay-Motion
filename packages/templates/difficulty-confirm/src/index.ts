import type { TemplateModule } from '@allay/template-sdk';
import { difficulty } from '../../_lib/src/difficulty';
import { num } from '../../_lib/src/gui-kit';
import { confirmAt, SEG, SOUNDS, stateAt } from './layout';

const template: TemplateModule = {
  setup(ctx) {
    return difficulty(ctx, {
      seg: SEG, maxWidth: 340, pose: confirmAt, state: stateAt, sound: SOUNDS,
      before: num(ctx.params.fromIndex, 1), after: num(ctx.params.toIndex, 3),
    });
  },
};
export default template;
