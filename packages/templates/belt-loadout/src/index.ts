// C215 随身九位栏 allay.builtin.belt-loadout（docs/templates/belt-loadout.md）。
// 一行快捷栏样式的深色格子（黑描边、两圈灰边），格里是一套装备，从画面下边依次升起、停住，再依次落下去。
// 动作同参考片 114（_lib/src/slot-row.ts），格框按参考片 198 量：26 个格框像素见方、一个格框像素 10.54 像素 / 1080。
// 只用公开的模板接口：THREE 和所有辅助函数都从 ctx 拿，只从 template-sdk 做类型导入（04-templates.md 4.9）。
import type { SetupContext, TemplateInstance, TemplateModule } from '@allay/template-sdk';
import { slotCardSetup } from '../../_lib/src/slot-card';
import type { BevelFrame } from '../../_lib/src/slot-row';
const SIZE = 26;
const FRAME: BevelFrame = {
  size: SIZE,
  outline: '#050505',
  round: true,
  rings: [
    { w: 1, tl: '#999999', br: '#787878' },
    { w: 1, tl: '#636363', br: '#5F5F5F' },
    { w: 1, tl: '#0B0B0B', br: '#1B1B1B' },
  ],
  fill: '#1B1B1B',
};

const template: TemplateModule = {
  setup(ctx: SetupContext): Promise<TemplateInstance> {
    return slotCardSetup(ctx, {
      size: SIZE,
      unit: 274 / SIZE,
      itemSize: 16,
      shadow: 0.3,
      defaults: [
        'minecraft:diamond_sword',
        'minecraft:diamond_helmet',
        'minecraft:diamond_chestplate',
        'minecraft:diamond_leggings',
        'minecraft:diamond_boots',
        'minecraft:diamond_pickaxe',
        'minecraft:shield',
        'minecraft:golden_apple',
      ],
      slot: (_i, content) => ({ frame: FRAME, item: content }),
    });
  },
};

export default template;