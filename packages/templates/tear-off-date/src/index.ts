// C140 撕页大日历，原片 196。
import type { TemplateModule } from '@allay/template-sdk';
import { calendar } from '../../_lib/src/calendar';

const template: TemplateModule = {
  setup: (ctx) => calendar(ctx, true),
};
export default template;
