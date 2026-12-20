// D015 物品详情 allay.builtin.dungeons-item-details（docs/templates/dungeons-item-details.md）。叠加层：
// 背包里选中物品时右侧的详情面板——战力、稀有度标签、物品名、属性、说明、三条属性条（可以和身上那件比）、三个附魔槽、
// 右上角的大物品图。进入时逐行淡入、属性条从 0 涨上去；退出时整体淡出。面板版式在 _lib/src/dungeons/item-panel.ts。
// 只用公开的模板接口。
import type { SetupContext, TemplateInstance, TemplateModule } from '@allay/template-sdk';
import { overlayWindows } from '../../_lib/src/timing';
import { bool, createGui, fontOf, linesOf, num, str } from '../../_lib/src/gui-kit';
import { createItemPanel, parseSlot, parseStat, PANEL } from '../../_lib/src/dungeons/item-panel';
import { readRarity } from '../../_lib/src/dungeons/rarity';
import { PAD, panelBlock, parseBars } from './layout';

// 共享面板按名字、属性、说明的顺序排版。只给本卡的三个限宽区补高度约束，
// 把缩放后的尺寸交回面板定位，保留原来的文字、换行和逐行淡入。
function detailText(ctx: SetupContext, k: number, rows: number, hasDescription: boolean, hasBars: boolean): SetupContext['text'] {
  const { name, stat, desc, bars, enchant } = PANEL;
  const bottom = (hasBars ? bars.labelY : enchant.headY) - 6;
  // 名字与说明共享余高，属性各占一个行距。说明顶端的额外间隔与 stat.gap 相等。
  const available = (bottom - name.y - stat.gap - rows * stat.pitch) * k;
  let nameHeight = 0;
  return {
    ...ctx.text,
    create(opts) {
      const line = ctx.text.create(opts);
      if (opts.maxWidth === undefined) return line;
      const title = opts.maxWidth === name.maxW * k;
      let limit = stat.icon * k;
      if (title) limit = available - (hasDescription ? stat.icon * k : 0);
      else if (opts.maxWidth === desc.maxW * k) limit = available - nameHeight;
      const scale = line.height > limit ? limit / line.height : 1;
      if (title) nameHeight = line.height * scale;
      if (scale === 1) return line;
      line.object.scale.multiplyScalar(scale);
      return { ...line, width: line.width * scale, height: line.height * scale };
    },
  };
}

const template: TemplateModule = {
  async setup(ctx: SetupContext): Promise<TemplateInstance> {
    const { stage, params } = ctx;
    const win = overlayWindows(stage.fps, num(params.inDuration, 0.4), num(params.hold, 4), num(params.outDuration, 0.4));
    const block = panelBlock(stage, str(params.position, 'game'), num(params.scale, 1.2));
    const k = block.k;
    const art = bool(params.art, true);
    const itemId = str(params.item, '');
    const item = art && itemId ? await ctx.resources.item(itemId, { optional: true }) : null;
    const power = Math.round(num(params.power, 18));
    const compare = Math.round(num(params.compare, 0));
    const stats = linesOf(params.stats, 5).map(parseStat);
    const description = str(params.description, '');
    const bars = parseBars(str(params.bars, ''));
    const text = detailText(ctx, k, stats.length, !!description.trim(), bars.length > 0);
    const panel = createItemPanel({ ...ctx, text }, k, {
      name: str(params.name, ''),
      rarity: readRarity(params.rarity),
      gilded: bool(params.gilded, false),
      rarityLabel: str(params.rarityText, ''),
      gildedLabel: str(params.gildedText, ''),
      power,
      better: compare > 0 && power > compare,
      stats, description, bars,
      enchantLabel: str(params.enchantLabel, ''),
      emptyLabel: str(params.emptyLabel, ''),
      slots: str(params.slots, '').split('\n').slice(0, 3).map(parseSlot),
      item,
      art: art ? 1 : 0,
      titleFont: fontOf(params.titleFont),
      bodyFont: fontOf(params.bodyFont),
    });
    ctx.scene.add(panel.root);
    panel.root.position.set(block.x(PAD), block.y(PAD), 1);

    // 暗底：游戏里整个背包是暗色的，叠在视频上时给面板垫一块
    const backdrop = bool(params.backdrop, true);
    const bg = createGui(ctx, k);
    bg.root.position.set(block.x(0), block.y(0), 0);
    const bq = bg.quads(1, null, 0);
    bq.rect(0, 0, 0, PANEL.w + 2 * PAD, PANEL.h + 2 * PAD);
    bq.color(0, '#16151a', num(params.backdropOpacity, 0.92));
    bq.commit();

    if (typeof params.sound === 'string') ctx.audio.cue(params.sound, win.in.start, { gain: num(params.volume, 0.7) });

    // 停留段最后 20% 留给完整面板。时间不够时只加快内容出场，整体滑入和淡出照旧。
    const revealWindow = win.in.end - win.in.start + (win.out.start - win.in.end) * 0.8;
    const revealRate = Math.max(1, panel.revealDuration / revealWindow);
    const slide = 40;
    return {
      duration: win.duration,
      cutTime: null,
      update(t: number) {
        const a = Math.min(1, Math.max(0, (t - win.in.start) / Math.max(1e-6, win.in.end - win.in.start)));
        const o = 1 - Math.min(1, Math.max(0, (t - win.out.start) / Math.max(1e-6, win.out.end - win.out.start)));
        const alpha = Math.min(a * 1.5, 1) * o;
        // 进来时从右边挪进 slide 参考像素
        const e = 1 - Math.pow(1 - a, 3);
        panel.root.position.x = block.x(PAD) + (1 - e) * slide * k;
        panel.update((t - win.in.start) * revealRate, alpha);
        bq.setOpacity(backdrop ? alpha : 0);
      },
      dispose() {
        panel.dispose();
        bq.dispose();
      },
    };
  },
};

export default template;
