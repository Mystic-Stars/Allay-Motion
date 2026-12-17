// C251 十格点货单 allay.builtin.ten-bin-inventory（docs/templates/ten-bin-inventory.md）。
// 整屏暗色砖墙从画面下边的圆里张开：四角大括角、渐变的像素大标题、2 × 5 的彩色格子里十只生物先后弹出、底下一行说明，最后收回画面中心。
// 搭法在 _lib/src/brick-list.ts（和 C252 共用），数值在 layout.ts。只用公开的模板接口（04-templates.md 4.9）。
import type { SetupContext, TemplateInstance, TemplateModule } from '@allay/template-sdk';
import { brickListSetup } from '../../_lib/src/brick-list';
import { DEF } from './layout';

const template: TemplateModule = {
  setup(ctx: SetupContext): Promise<TemplateInstance> {
    return brickListSetup(ctx, DEF);
  },
};

export default template;
