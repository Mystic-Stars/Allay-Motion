// C214 满仓落格 allay.builtin.stockroom-fill（docs/templates/stockroom-fill.md）。
// 一行纯色方块格（绿、黄绿、金、橙、红），格里是方块，从画面下边依次升起、停住，再依次落下去。
// 动作同参考片 114（_lib/src/slot-row.ts），格框和颜色按参考片 200 量：26 个格框像素见方、一个格框像素 10.54 像素 / 1080；
// 黑描边，上、左一圈亮边，下、右一圈暗边。
// 只用公开的模板接口：THREE 和所有辅助函数都从 ctx 拿，只从 template-sdk 做类型导入（04-templates.md 4.9）。
import type { SetupContext, TemplateInstance, TemplateModule } from '@allay/template-sdk';
import { slotCardSetup } from '../../_lib/src/slot-card';
import type { BevelFrame } from '../../_lib/src/slot-row';
const SIZE = 26;
/** 五种配色（亮边、底色、暗边），按格号循环 */
const PALETTES: readonly (readonly [string, string, string])[] = [
  ['#62F318', '#4DBE11', '#21500C'],
  ['#AFEF15', '#87B815', '#3C4D09'],
  ['#D4BA16', '#A69115', '#413F11'],
  ['#D05816', '#9F4514', '#451C07'],
  ['#CB0013', '#9C000F', '#3F0006'],
];
const frameOf = (i: number): BevelFrame => {
  const [hi, body, shade] = PALETTES[i % PALETTES.length]!;
  return { size: SIZE, outline: '#000000', round: false, rings: [{ w: 1, tl: hi, br: shade }], fill: body };
};

const template: TemplateModule = {
  setup(ctx: SetupContext): Promise<TemplateInstance> {
    return slotCardSetup(ctx, {
      size: SIZE,
      unit: 274 / SIZE,
      itemSize: 19,
      shadow: 0.3,
      defaults: [
        'minecraft:end_portal_frame',
        'minecraft:spawner',
        'minecraft:jigsaw',
        'minecraft:repeating_command_block',
        'minecraft:structure_block',
        'minecraft:command_block',
        'minecraft:chain_command_block',
        'minecraft:barrier',
      ],
      slot: (i, content) => ({ frame: frameOf(i), item: content }),
    });
  },
};

export default template;