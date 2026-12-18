import type { TemplateModule } from '@allay/template-sdk';
import { banner } from '../../_lib/src/banner';

const template: TemplateModule = { setup: (ctx) => banner(ctx, false) };
export default template;
