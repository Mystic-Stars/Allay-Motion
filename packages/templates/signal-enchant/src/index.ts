import type { TemplateModule } from '@allay/template-sdk';
import { enchant } from '../../_lib/src/controls/enchant';
import { num } from '../../_lib/src/gui-kit';
import { SEG, signalAt, SOUNDS } from './layout';

const template: TemplateModule = {
  setup(ctx) {
    const shift = num(ctx.params.shift, 7);
    return enchant(ctx, { seg: SEG, sounds: SOUNDS, level: null, pose: (f) => signalAt(f, shift) });
  },
};
export default template;
