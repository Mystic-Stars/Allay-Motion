import type { TemplateModule } from '@allay/template-sdk';
import { createGui, num, str } from '../../_lib/src/gui-kit';
import { recipeClock, recipeInk, recipePiece } from '../../_lib/src/recipe-grid';
import { arrivals, pieceAt, position, SEG, slideAt } from './layout';

const template: TemplateModule = {
  async setup(ctx) {
    const { stage, params } = ctx;
    const clock = recipeClock(ctx, SEG);
    const vertical = stage.height > stage.width;
    const fit = Math.min(num(params.scale, 1) * 3, stage.width / (vertical ? 236 : 502), stage.height / (vertical ? 474 : 236));
    const gui = createGui(ctx, 1);
    const back = createGui(ctx, 1);
    const paper = back.quads(1, null, -300);
    paper.rect(0, -stage.width / 2, -stage.height / 2, stage.width, stage.height);
    paper.color(0, '#C8C8C8');
    paper.commit();
    const ink = gui.quads(36, null, -60);
    const { slot, arrow } = recipeInk(ink);
    const starts = arrivals(num(params.fillGap, 0.09));
    const pieces = await Promise.all(starts.map(async (_, i) => {
      const { x, y } = position(i, vertical);
      slot(x, y, i === 4 ? 103 : 99.5, i === 4 ? 4 : 5.6, '#909090');
      const key = i === 4 ? 'result' : `cell${i + 1}`;
      const id = str(params[key], '');
      // 只补偿这几件物品自身的透明留边，换入满格方块时保持正常尺寸。
      const slime = i === 4 && id === 'minecraft:slime_ball';
      const wart = id === 'minecraft:nether_wart';
      const size = slime ? 120 : i === 4 ? 94 : wart ? 93 : id === 'minecraft:wind_charge' ? 78 : 84;
      const piece = await recipePiece(ctx, gui, key, x, y, size, i === 4 ? 0 : i + 1, 87);
      if (slime) piece.holder.position.set(x - 2, -y + 2, 4);
      if (wart) piece.holder.position.y += 5;
      return piece;
    }));
    arrow(vertical ? 0 : 42, vertical ? 48 : 5.5, 3, vertical, '#909090');
    ink.commit();
    clock.cue(7, 'moveSound', 'moveVolume');
    clock.cue(101, 'moveSound', 'moveVolume');
    if (pieces[0]!.present || pieces[1]!.present) clock.cue(starts[1]! + 6, 'fillSound', 'fillVolume');
    if (pieces[2]!.present || pieces[3]!.present) clock.cue(starts[3]! + 11, 'fillSound', 'fillVolume');
    if (pieces[4]!.present) clock.cue(starts[4]! + 14);
    return {
      duration: clock.duration, cutTime: null,
      update(t) {
        const { f, frame, visible } = clock.sample(t);
        const p = slideAt(f);
        gui.root.visible = back.root.visible = visible;
        back.root.position.x = p.edge * stage.width / 640;
        gui.root.position.x = back.root.position.x + p.offset * fit;
        gui.root.scale.setScalar(fit * p.zoom);
        pieces.forEach((piece, i) => {
          const state = pieceAt(i, starts[i]!, f, frame);
          piece.pose(state.scale, state.digit, 1);
        });
      },
      dispose() { ink.dispose(); paper.dispose(); },
    };
  },
};
export default template;
