// C199 数量角签 allay.builtin.quantity-tab（docs/templates/quantity-tab.md）。
// 一件物品（默认原版 TNT，按物品栏里的画法）从一点长出来、冲过头再回到原大；右下的数量从 ×1 数到 ×64，字慢慢变大；
// 最后整体胀一下再收没。节奏按参考片逐帧量（见 layout.ts）。
// 只用公开的模板接口：THREE 和所有辅助函数都从 ctx 拿，只从 template-sdk 做类型导入（04-templates.md 4.9）。
import type { SetupContext, TemplateInstance, TemplateModule, TextObject } from '@allay/template-sdk';
import { fontOf, num, str } from '../../_lib/src/gui-kit';
import { overlayWindows } from '../../_lib/src/timing';
import { appearAt, CENTER, FONT_PX, poseAt, quantityText, SLOT, TEXT_ANCHOR } from './layout';

/** 数量最多几位（“x” + 4 位数字） */
const MAX_CHARS = 5;
const GLYPHS = 'x0123456789';

const template: TemplateModule = {
  async setup(ctx: SetupContext): Promise<TemplateInstance> {
    const { THREE, stage, scene, params } = ctx;
    const win = overlayWindows(stage.fps, num(params.inDuration, 0.375), num(params.hold, 1.467), num(params.outDuration, 0.417));
    const from = Math.max(0, Math.round(num(params.from, 1)));
    const to = Math.max(0, Math.round(num(params.to, 64)));
    const overshoot = num(params.overshoot, 0.13);
    const k = (stage.height / 1080) * num(params.scale, 1);

    const root = new THREE.Group();
    scene.add(root);
    const item = (await ctx.resources.item(str(params.item, 'minecraft:tnt'))).single({ view: 'gui' });
    item.scale.setScalar(SLOT);
    root.add(item);

    // 数量：每个字符位预先建好 x 和 0–9 的字形，按当前读数取用（不在 update 里建对象）
    const font = fontOf(params.font);
    const label = new THREE.Group();
    // 字在方块前面（物品栏画法的方块有厚度，z 放到方块前面）
    label.position.set(TEXT_ANCHOR[0], TEXT_ANCHOR[1], SLOT);
    root.add(label);
    const slots: TextObject[][] = [];
    for (let i = 0; i < MAX_CHARS; i++) {
      const row: TextObject[] = [];
      for (const g of GLYPHS) {
        const t = ctx.text.create({ text: g, size: FONT_PX, color: '#FFFFFF', shadow: true, align: 'left', font });
        t.object.visible = false;
        label.add(t.object);
        row.push(t);
      }
      slots.push(row);
    }
    const height = slots[0]![1]!.height;

    if (typeof params.sound === 'string') ctx.audio.cue(params.sound, appearAt(win), { gain: num(params.volume, 0.4) });

    return {
      duration: win.duration,
      cutTime: null,
      update(t: number) {
        // 读数按帧取整：运动模糊的子帧取同一个读数
        const ft = Math.round(t * stage.fps) / stage.fps;
        const p = poseAt(ft, win, from, to, overshoot);
        const s = poseAt(t, win, from, to, overshoot).scale;
        root.visible = s > 0;
        if (s <= 0) return;
        root.scale.setScalar(k * s);
        root.position.set(CENTER[0] * k, CENTER[1] * k, 0);
        // 字以左下角为准长大
        label.scale.setScalar(p.text);
        const text = quantityText(p.value);
        let x = 0;
        for (let i = 0; i < MAX_CHARS; i++) {
          const ch = i < text.length ? text[i]! : '';
          for (let g = 0; g < GLYPHS.length; g++) {
            const obj = slots[i]![g]!;
            const on = GLYPHS[g] === ch;
            obj.object.visible = on;
            if (on) obj.object.position.set(x, height / 2, 0);
          }
          if (ch !== '') x += slots[i]![GLYPHS.indexOf(ch)]!.width;
        }
      },
    };
  },
};

export default template;
