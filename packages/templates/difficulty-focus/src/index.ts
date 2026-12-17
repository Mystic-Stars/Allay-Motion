import type { TemplateModule } from '@allay/template-sdk';
import { difficulty } from '../../_lib/src/difficulty';
import { num } from '../../_lib/src/gui-kit';
import { focusAt, SEG, SOUNDS, stateAt } from './layout';

const template: TemplateModule = {
  setup(ctx) {
    return difficulty(ctx, {
      seg: SEG, maxWidth: 446, pose: focusAt, state: stateAt, sound: SOUNDS,
      before: num(ctx.params.focus, 2), after: num(ctx.params.toIndex, 3),
    });
  },
};
export default template;
