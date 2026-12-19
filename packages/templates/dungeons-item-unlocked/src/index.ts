// D014 获得物品。每个提示都有自己的时间窗，在固定的行内从画面一侧滑入和退出。
import type { ItemHandle, SetupContext, TemplateInstance, TemplateModule } from '@allay/template-sdk';
import { num } from '../../_lib/src/gui-kit';
import { createCard } from './card';
import { rewards } from './items';
import { cardAt, stackLayout, stackTiming } from './layout';

const template: TemplateModule = {
  async setup(ctx: SetupContext): Promise<TemplateInstance> {
    const { stage, params } = ctx;
    const rows = rewards(params);
    const { entries, duration, stagger } = stackTiming(stage.fps, params, rows.length);
    const { frame, block, restX, outsideX, slotY } = stackLayout(stage, params, rows.length);

    // 相同物品只请求一次句柄，每张卡仍用自己的 gui 实例。等待所有资源后再按输入顺序建卡。
    const icons = new Map<string, ItemHandle | null>();
    const ids = new Set(rows.map(row => row.id).filter(id => id !== ''));
    await Promise.all(Array.from(ids, async id => {
      icons.set(id, await ctx.resources.item(id, { optional: true }));
    }));
    const gain = num(params.volume, 0.65);
    const cards = rows.map((row, i) => {
      const card = createCard(ctx, frame, block.k, row, icons.get(row.id) ?? null);
      const entry = entries[i]!;
      card.root.position.y = slotY(i) + frame.height * block.k / 2;
      card.root.visible = false;
      if (typeof params.sound === 'string' && gain > 0) {
        // 同时出现的一组共用一个提示音，避免相同波形叠加削波。
        if (i === 0 || stagger > 0) ctx.audio.cue(params.sound, entry.cueAt, { gain });
      }
      return { card, entry };
    });

    return {
      duration,
      cutTime: null,
      update(t: number) {
        for (const { card, entry } of cards) {
          const pose = cardAt(entry, t);
          card.root.visible = pose.visible;
          card.root.position.x = restX + (outsideX - restX) * pose.shift - frame.width * block.k / 2;
          card.update(pose);
        }
      },
      dispose() {
        for (const { card } of cards) card.dispose();
      },
    };
  },
};

export default template;
