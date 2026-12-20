// C192 任务收件格（docs/templates/quest-inbox.md）
import type { TemplateModule } from '@allay/template-sdk';
import { iconTile } from './badge';
import { CUES, SEG, itemPose, pose, titleLetter } from './layout';
import { createGui, fontOf, num, str } from '../../_lib/src/gui-kit';
import { recipeClock, recipeInk, recipePiece } from '../../_lib/src/recipe-grid';
import { clipGlyph } from '../../_lib/src/clip-glyph';
const template: TemplateModule = {
  async setup(ctx) {
    const {
      params,
      stage
    } = ctx;
    const clock = recipeClock(ctx, SEG);
    CUES.forEach((at, i) => clock.cue(at, i === 0 ? 'sound' : `sound${i + 1}`));
    const fit = Math.min(stage.width / 640, stage.height / 360) * num(params.scale, 1);
    const gui = createGui(ctx, 1);
    const unit = Math.min(stage.width / 335, stage.height / 120, Math.max(fit, Math.min(stage.width / 375, stage.height / 360) * num(params.scale, 1)));
    const panel = gui.quads(6, null, -90);
    const { rect } = recipeInk(panel);
    for (const [i, color] of ['#000000', '#838383', str(params.back, '#202020')].entries()) {
      const inset = i * 3.65;
      const y = -39.5 + inset;
      const w = 279.6 - 2 * inset, h = 79 - 2 * inset;
      rect(inset + 3.8, y, w - 7.6, h, color);
      rect(inset, y + 3.8, w, h - 7.6, color);
    }
    panel.commit();
    const badge = iconTile(ctx, str(params.slot, '#65DC08'));
    gui.put(badge.object, 0, 0, -80);
    const redstone = params.item === 'minecraft:redstone';
    const icon = await recipePiece(ctx, gui, 'item', 32, 0, redstone ? 47 : 43);
    const copy = new ctx.THREE.Group();
    gui.root.add(copy);
    const title = [...str(params.title, '')].map(text => {
      const color = str(params.titleColor, '#35FF00');
      const letter = clipGlyph(ctx, {
        text, font: fontOf(params.font), size: 1.85, top: color, bottom: color,
        shadow: { color: '#114A0B', offset: .82 }
      });
      return {
        letter,
        w: text.trim() ? letter.width : 4.4
      };
    });
    const width = title.reduce((sum, v) => sum + v.w, 0);
    const sx = Math.min(1.38, 184.6 / Math.max(1, width));
    let left = 36;
    for (const {
      letter,
      w
    } of title) {
      letter.object.scale.set(sx, 1.04, 1);
      gui.put(letter.object, left + letter.width * sx / 2, -12, 45);
      copy.add(letter.object);
      left += w * sx;
    }
    const detail = clipGlyph(ctx, {
      text: str(params.detail, ''),
      size: 1.95,
      font: fontOf(params.font),
      top: '#FFFFFF',
      bottom: '#FFFFFF',
      shadow: {
        color: '#3E3E3E',
        offset: 1
      }
    });
    const dx = Math.min(1.10, 220 / Math.max(1, detail.width));
    detail.object.scale.set(dx, 1.04, 1);
    gui.put(detail.object, 36 + detail.width * dx / 2, 11, 45);
    copy.add(detail.object);
    return {
      duration: clock.duration,
      cutTime: null,
      update(t) {
        const {
          f, frame,
          visible
        } = clock.sample(t);
        // 参考的图标格在横移最快时仍有硬边，字母与说明保留各自的连续动画。
        const p = pose(frame + .18 * (f - frame));
        const k = unit * p.scale;
        gui.root.visible = visible && p.x < 650;
        gui.root.scale.setScalar(k);
        gui.root.position.set(stage.width / 2 + (p.x - 640) * unit, stage.height / 2 - 47.48 * unit, 0);
        panel.object.position.x = copy.position.x = (p.panel - p.x) / p.scale;
        badge.object.visible = p.pop > 0;
        badge.object.position.x = 32 * p.pop;
        badge.object.scale.setScalar(p.pop);
        const model = itemPose(p, redstone);
        badge.shadow.set(model.shadowX, model.shadowY, p.icon);
        icon.pose(p.icon);
        icon.holder.position.set(model.x, -model.y, 4);
        icon.holder.scale.set(model.sx * p.icon, model.sy * p.icon, p.icon);
        icon.holder.rotation.z = redstone ? .29 * p.icon : 0;
        for (const [i, {
          letter
        }] of title.entries()) {
          const wave = titleLetter(f, i * Math.min(1, 12 / Math.max(1, title.length - 1)));
          letter.object.position.y = 11.45 + wave.rise;
          letter.object.scale.set(sx * wave.scale, 1.04 * wave.scale, 1);
          letter.object.visible = wave.scale > 0;
        }
        detail.object.visible = frame >= 47 - 1e-6;
        detail.object.position.y = -pose(f).y;
        detail.setClipY(gui.root.position.y - 30.65 * k);
      },
      dispose() {
        badge.dispose();
        panel.dispose();
        for (const { letter } of title) letter.dispose();
        detail.dispose();
      }
    };
  }
};
export default template;
