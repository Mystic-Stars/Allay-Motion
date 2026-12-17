// C234 十日打卡，原片 149。
import type { TemplateModule } from '@allay/template-sdk';
import { calendar } from '../../_lib/src/calendar';

const template: TemplateModule = {
  setup: (ctx) => calendar(ctx, false),
};
export default template;
