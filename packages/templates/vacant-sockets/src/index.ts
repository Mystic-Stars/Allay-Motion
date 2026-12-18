// C212 留空物格 allay.builtin.vacant-sockets（docs/templates/vacant-sockets.md）。
// 一行游戏面板样式的物品格（浅灰斜面框、凹进去的格底）从画面下边依次升起、停住，再依次落下去；
// 前 filled 格里放物品，其余是空格。动作和格框按参考片 114 逐帧量（_lib/src/slot-row.ts）。
// 只用公开的模板接口：THREE 和所有辅助函数都从 ctx 拿，只从 template-sdk 做类型导入（04-templates.md 4.9）。
import type { SetupContext, TemplateInstance, TemplateModule } from '@allay/template-sdk';
import { slotCardSetup } from '../../_lib/src/slot-card';
import type { BevelFrame } from '../../_lib/src/slot-row';

/** 格框：30 个格框像素见方，一个格框像素 7.93 像素 / 1080（参考片 114：格框 238 像素） */
const SIZE = 30;
/** 黑描边切角；外圈白 / 深灰斜面 2 像素，面板灰 2 像素，格底的深 / 白斜面 1 像素，格底 18 像素见方 */
const FRAME: BevelFrame = {
  size: SIZE,
  outline: '#000000',
  round: true,
  rings: [
    { w: 2, tl: '#FFFFFF', br: '#555555' },
    { w: 2, tl: '#C6C6C6', br: '#C6C6C6' },
    { w: 1, tl: '#373737', br: '#FFFFFF' },
  ],
  fill: '#8B8B8B',
};

const template: TemplateModule = {
  setup(ctx: SetupContext): Promise<TemplateInstance> {
    return slotCardSetup(ctx, {
      size: SIZE,
      unit: 238 / SIZE,
      // 参考片里物品约 165 像素见方，比格底大，压到斜面上
      itemSize: 20.8,
      shadow: 0.3,
      defaults: [
        'minecraft:black_bundle',
        'minecraft:magenta_bundle',
        'minecraft:blue_bundle',
        'minecraft:light_blue_bundle',
        'minecraft:cyan_bundle',
        'minecraft:red_bundle',
        'minecraft:yellow_bundle',
        'minecraft:white_bundle',
      ],
      slot: (_i, content) => ({ frame: FRAME, item: content }),
    });
  },
};

export default template;
