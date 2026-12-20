// C236 里程碑陈列格。格框和物品沿用共用组件，升降轨迹与留白按参考片 203 单独计时。
import type { TemplateModule } from '@allay/template-sdk';
import { num, str } from '../../_lib/src/gui-kit';
import { refDurations, refFrameAt, timeAtRef } from '../../_lib/src/ref-track';
import { SLOT_CARD_MAX } from '../../_lib/src/slot-card';
import { createSlotRow, rowStagger, type BevelFrame } from '../../_lib/src/slot-row';
import { overlayWindows } from '../../_lib/src/timing';
import { itemFit, SEG, shelfAt } from './layout';

const SIZE = 26;
const SPRITE = 'minecraft:gui/sprites/advancements/challenge_frame_unobtained';
const TINTS = ['#72F21D', '#C90039', '#29F0C6', '#C800BF', '#641EA3'] as const;
const ITEMS = [
  'minecraft:golden_apple', 'minecraft:ancient_debris', 'minecraft:beacon', 'minecraft:end_crystal',
  'minecraft:dragon_egg', 'minecraft:nether_star', 'minecraft:elytra', 'minecraft:totem_of_undying',
] as const;

const template: TemplateModule = {
  async setup(ctx) {
    const { params: p, stage } = ctx;
    const d = refDurations(SEG);
    const win = overlayWindows(stage.fps, num(p.inDuration, d.inDuration), num(p.hold, d.hold), num(p.outDuration, d.outDuration));
    const count = Math.min(SLOT_CARD_MAX, Math.max(1, Math.round(num(p.slots, 5))));
    const filled = Math.min(count, Math.max(0, Math.round(num(p.filled, count))));
    const scale = num(p.scale, 1);
    const unit = stage.height / 360;
    const slots = Array.from({ length: count }, (_, i) => {
      const tint = TINTS[i % TINTS.length]!;
      const frame: BevelFrame = { size: SIZE, outline: '#000000', round: true, rings: [{ w: 1, tl: tint, br: '#000000' }], fill: tint };
      const item = i < filled ? str(p[`slot${i + 1}`], ITEMS[i]!) : '';
      return { frame, sprite: { id: SPRITE, tint }, item };
    });
    const k = unit * scale / 3;
    const row = await createSlotRow(ctx, {
      slots, size: SIZE, unit: 274 / SIZE, itemSize: 16, shadow: .22, k, designWidth: stage.width / k,
    });
    const fit = scale * row.scale;
    for (const [i, { item }] of row.slots.entries()) {
      const id = slots[i]!.item;
      if (item) {
        const adjust = itemFit(id);
        item.scale.multiplyScalar(adjust.scale);
        item.position.x += adjust.x * fit * unit;
        item.position.y -= adjust.y * fit * unit;
      }
      if (id && typeof p.sound === 'string') {
        ctx.audio.cue(p.sound, timeAtRef(SEG.inStart + i * rowStagger(count), win, SEG), { gain: num(p.volume, .4) });
      }
    }
    return {
      duration: win.duration,
      cutTime: null,
      update(t) {
        const f = refFrameAt(t, win, SEG);
        row.slots.forEach(({ object }, i) => {
          const pose = shelfAt(f, i, count, fit);
          object.visible = t > win.in.start && t < win.out.end && pose.visible;
          object.position.set((pose.x - 320) * unit, (180 - pose.y) * unit, 0);
        });
      },
      dispose: () => row.dispose(),
    };
  },
};

export default template;
