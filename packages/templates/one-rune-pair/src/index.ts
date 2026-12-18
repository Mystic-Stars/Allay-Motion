import type { TemplateModule } from '@allay/template-sdk';
import { enchant } from '../../_lib/src/controls/enchant';
import { num } from '../../_lib/src/gui-kit';
import { roman, runeAt, SEG, SOUNDS } from './layout';

const template: TemplateModule = {
  setup(ctx) {
    return enchant(ctx, { seg: SEG, sounds: SOUNDS, level: roman(num(ctx.params.level, 4)), pose: runeAt });
  },
};
export default template;
