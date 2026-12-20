import type { TemplateModule } from '@allay/template-sdk';
import { createGui, fontOf, num, rgbOf, str } from '../../_lib/src/gui-kit';
import { recipeClock, recipeInk, recipePiece } from '../../_lib/src/recipe-grid';
import { arrivals, digitAnchor, gridShift, iconMetrics, pieceAt, position, SEG, slideAt } from './layout';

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
    paper.color(0, '#C9C7CA');
    paper.commit();
    const ink = gui.quads(36, null, -60);
    const { slot, arrow } = recipeInk(ink);
    const starts = arrivals(num(params.fillGap, 0.09));
    const pieces = await Promise.all(starts.map(async (_, i) => {
      const { x, y } = position(i, vertical);
      slot(x, y, i === 4 ? 103 : 99.5, i === 4 ? 4 : 5.6, '#908E91');
      const key = i === 4 ? 'result' : `cell${i + 1}`;
      const id = str(params[key], '');
      const { size, dx, dy } = iconMetrics(id, i === 4);
      const piece = await recipePiece(ctx, gui, key, x + dx, y + dy, size);
      if (!piece.present) return { ...piece, digit: null, layer: null };
      // 在最终显示尺寸取样物品，让投影跟着物品弹入，不把数量或槽边一起模糊。
      const side = Math.ceil((size + 36) * fit);
      const layer = ctx.compositions.create({ width: side, height: side });
      const icon = new ctx.THREE.Group();
      icon.add(...piece.holder.children);
      icon.scale.setScalar(fit);
      layer.scene.add(icon);
      layer.object.scale.setScalar(1 / fit);
      piece.holder.add(layer.object);
      const slime = i === 4 && id === 'minecraft:slime_ball';
      layer.setEffects({
        shadow: num(params.shadow, 0.43), shadowRadius: 16 * fit, shadowY: -fit, blur: 0.65 * fit,
        ...(slime ? {
          tint: 1, tintColor: Number.parseInt(rgbOf(params.resultTint, '#79FFC6').slice(1), 16),
          brightness: 0.48, contrast: -0.38,
        } : {}),
      });
      const digit = i === 4 ? null : ctx.text.create({
        text: String(i + 1), font: fontOf(params.font), size: 3.4, align: 'right', color: '#FFFFFF',
      });
      if (digit) gui.put(digit.object, x, y, 65);
      return { ...piece, digit, layer };
    }));
    arrow(vertical ? 0 : 42, vertical ? 48 : 5.5, 3, vertical, '#908E91');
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
        gui.root.position.x = back.root.position.x + gridShift(p, vertical) * fit;
        gui.root.scale.setScalar(fit * p.zoom);
        pieces.forEach((piece, i) => {
          const state = pieceAt(i, starts[i]!, f, frame);
          piece.pose(state.scale);
          if (!piece.digit) return;
          const cell = position(i, vertical);
          const anchor = digitAnchor(state.digit);
          piece.digit.object.visible = state.digit > 0;
          piece.digit.object.position.set(cell.x + anchor.x, -cell.y - anchor.y, 65);
          piece.digit.object.scale.setScalar(state.digit);
        });
      },
      dispose() {
        for (const piece of pieces) piece.layer?.dispose();
        ink.dispose();
        paper.dispose();
        ctx.scene.remove(gui.root, back.root);
      },
    };
  },
};
export default template;
