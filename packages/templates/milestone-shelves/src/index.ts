// C236 里程碑陈列格 allay.builtin.milestone-shelves（docs/templates/milestone-shelves.md）。
// 一行进度界面“挑战”样式的尖角框（按格染成绿、红、青、品红、紫），框里是物品，从画面下边依次升起、停住，再依次落下去。
// 动作同参考片 114（_lib/src/slot-row.ts），框按参考片 203 量：26 个格框像素见方、一个格框像素 10.54 像素 / 1080。
// 框用用户游戏里的原版挑战框贴图（浅灰的“未完成”那张）乘颜色；贴图缺时用纯色斜面框代替。
// 只用公开的模板接口：THREE 和所有辅助函数都从 ctx 拿，只从 template-sdk 做类型导入（04-templates.md 4.9）。
import type { SetupContext, TemplateInstance, TemplateModule } from '@allay/template-sdk';
import { slotCardSetup } from '../../_lib/src/slot-card';
import type { BevelFrame } from '../../_lib/src/slot-row';
const SIZE = 26;
const SPRITE = 'minecraft:gui/sprites/advancements/challenge_frame_unobtained';
/** 染色（参考片里框的亮边色；底色是它乘贴图的浅灰），按格号循环 */
const TINTS = ['#72F21C', '#CA003C', '#26ECC5', '#C800C2', '#651AA3'] as const;
const frameOf = (tint: string): BevelFrame => ({ size: SIZE, outline: '#000000', round: true, rings: [{ w: 1, tl: tint, br: '#000000' }], fill: tint });

const template: TemplateModule = {
  setup(ctx: SetupContext): Promise<TemplateInstance> {
    return slotCardSetup(ctx, {
      size: SIZE,
      unit: 274 / SIZE,
      itemSize: 16,
      shadow: 0.3,
      defaults: [
        'minecraft:golden_apple',
        'minecraft:ancient_debris',
        'minecraft:beacon',
        'minecraft:end_crystal',
        'minecraft:dragon_egg',
        'minecraft:nether_star',
        'minecraft:elytra',
        'minecraft:totem_of_undying',
      ],
      slot: (i, content) => {
        const tint = TINTS[i % TINTS.length]!;
        return { frame: frameOf(tint), sprite: { id: SPRITE, tint }, item: content };
      },
    });
  },
};

export default template;