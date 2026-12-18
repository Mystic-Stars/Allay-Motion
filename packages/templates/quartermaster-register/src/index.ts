// C252 十五席分配簿 allay.builtin.quartermaster-register（docs/templates/quartermaster-register.md）。
// 整屏暗色砖墙从画面下边的圆里张开：四角绿色大括角、斜体的渐变像素大标题、3 × 5 的彩色格子里十五个刷怪蛋，每格底下一个名牌，最后收回画面下边。
// 搭法在 _lib/src/brick-list.ts（和 C251 共用），数值在 layout.ts。只用公开的模板接口（04-templates.md 4.9）。
import type { SetupContext, TemplateInstance, TemplateModule } from '@allay/template-sdk';
import { brickListSetup } from '../../_lib/src/brick-list';
import { DEF } from './layout';

const template: TemplateModule = {
  setup(ctx: SetupContext): Promise<TemplateInstance> {
    return brickListSetup(ctx, DEF);
  },
};

export default template;
