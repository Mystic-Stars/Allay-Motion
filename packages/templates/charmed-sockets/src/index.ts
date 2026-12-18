// C213 附能格列 allay.builtin.charmed-sockets（docs/templates/charmed-sockets.md）。
// 一行深色、彩色描边的格子，格里是状态效果图标，从画面下边依次升起、停住，再依次落下去。
// 动作同参考片 114（_lib/src/slot-row.ts），格框和颜色按参考片 202 量：26 个格框像素见方、一个格框像素 10.54 像素 / 1080。
// 只用公开的模板接口：THREE 和所有辅助函数都从 ctx 拿，只从 template-sdk 做类型导入（04-templates.md 4.9）。
import type { SetupContext, TemplateInstance, TemplateModule } from '@allay/template-sdk';
import { slotCardSetup } from '../../_lib/src/slot-card';
import type { BevelFrame } from '../../_lib/src/slot-row';
const SIZE = 26;
/** 五种配色（外描边、亮圈、底色），按格号循环：灰、紫、绿、红、金 */
const PALETTES: readonly (readonly [string, string, string])[] = [
  ['#494949', '#6D6D6D', '#353535'],
  ['#400041', '#84008A', '#280028'],
  ['#0F5F02', '#27BF04', '#013700'],
  ['#4B0001', '#9A0001', '#260000'],
  ['#514703', '#A59004', '#291A00'],
];
const frameOf = (i: number): BevelFrame => {
  const [outline, ring, fill] = PALETTES[i % PALETTES.length]!;
  return { size: SIZE, outline, round: true, rings: [{ w: 1, tl: ring, br: ring }], fill };
};

const template: TemplateModule = {
  setup(ctx: SetupContext): Promise<TemplateInstance> {
    return slotCardSetup(ctx, {
      size: SIZE,
      unit: 274 / SIZE,
      itemSize: 18,
      shadow: 0.3,
      defaults: [
        'minecraft:mob_effect/wind_charged',
        'minecraft:mob_effect/wither',
        'minecraft:mob_effect/luck',
        'minecraft:mob_effect/health_boost',
        'minecraft:mob_effect/fire_resistance',
        'minecraft:mob_effect/speed',
        'minecraft:mob_effect/night_vision',
        'minecraft:mob_effect/water_breathing',
      ],
      slot: (i, content) => ({ frame: frameOf(i), item: '', icon: content === '' ? null : content }),
    });
  },
};

export default template;