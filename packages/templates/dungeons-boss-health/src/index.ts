// D011 Boss 血条 allay.builtin.dungeons-boss-health（docs/templates/dungeons-boss-health.md）。叠加层：屏幕上方居中的 Boss 血条和名字。
// 只用公开的模板接口；版式按 1920 × 1080 的参考画面（_lib/src/dungeons/layout.ts），数值和时间公式在 layout.ts。
import type { SetupContext, TemplateInstance, TemplateModule } from '@allay/template-sdk';
import { overlayWindows, progress } from '../../_lib/src/timing';
import { fadeInOut } from '../../_lib/src/fade';
import { createGui, fontOf, num, rgbOf, str } from '../../_lib/src/gui-kit';
import { refBlock } from '../../_lib/src/dungeons/layout';
import { BAR_H, BAR_Y, BLOCK_H, BLOCK_W, DOT, expandAt, healthAt, NAME_SIZE, NAME_Y, phaseMarks, TOP_MARGIN, trailAt } from './layout';

const template: TemplateModule = {
  async setup(ctx: SetupContext): Promise<TemplateInstance> {
    const { stage, params } = ctx;
    const win = overlayWindows(stage.fps, num(params.inDuration, 0.5), num(params.hold, 3), num(params.outDuration, 0.4));
    const block = refBlock(stage, BLOCK_W, BLOCK_H, { anchor: 'top', margin: TOP_MARGIN, scale: num(params.scale, 1) });
    const gui = createGui(ctx, block.k);
    gui.root.position.set(block.x(0), block.y(0), 0);

    // 贴图：内置层的自建素材（线性过滤，条要横着拉）；缺了画纯色
    const tex = (id: string) => ctx.resources.texture(`allay:dungeons/boss/${id}`, { optional: true, filter: 'linear' });
    const [trackTex, trailTex, fillTex, dotTex] = await Promise.all([tex('bar_track'), tex('bar_trail'), tex('bar_fill'), tex('bar_tick')]);
    const track = gui.quads(1, trackTex, 0);
    const trail = gui.quads(1, trailTex, 0.2);
    const fill = gui.quads(1, fillTex, 0.4);
    if (!trackTex) track.color(0, '#2c1717');
    if (!trailTex) trail.color(0, '#f0d0a0');
    if (!fillTex) fill.color(0, '#cd222a');
    const marks = phaseMarks(num(params.phases, 3));
    const dots = gui.quads(Math.max(1, marks.length), dotTex, 0.6);
    if (!dotTex) for (let i = 0; i < marks.length; i++) dots.color(i, '#f4f4f4');
    if (marks.length === 0) dots.hide(0);

    const name = ctx.text.create({ text: str(params.name, ''), size: NAME_SIZE * block.k, color: rgbOf(params.nameColor, '#FFFFFF'), align: 'center', font: fontOf(params.nameFont) });
    gui.put(name.object, BLOCK_W / 2, NAME_Y, 1);

    const from = num(params.from, 1);
    const to = num(params.to, 0.6);
    const hitAt = win.in.end + num(params.changeAt, 0.8);
    const delay = num(params.trailDelay, 0.5);
    const trailDur = num(params.trailDuration, 0.6);

    if (typeof params.appearSound === 'string') ctx.audio.cue(params.appearSound, win.in.start, { gain: num(params.volume, 0.8) });
    if (typeof params.hitSound === 'string' && from !== to) ctx.audio.cue(params.hitSound, hitAt, { gain: num(params.volume, 0.8) });

    const draw = (q: typeof fill, x0: number, w: number, crop: number) => {
      if (w <= 0.01) return q.hide(0);
      q.rect(0, x0, BAR_Y, w, BAR_H);
      // 裁切而不是压扁：渐变跟着整条走
      q.uv(0, 0, 0, crop, 1);
    };

    return {
      duration: win.duration,
      cutTime: null,
      update(t: number) {
        const a = fadeInOut(t, win);
        const open = expandAt(progress(t, win.in));
        const half = (BLOCK_W / 2) * open;
        // 展开时整条（底、血、残血）一起从中间往两边露出
        const left = BLOCK_W / 2 - half;
        const visible = (v: number) => Math.max(0, Math.min(BLOCK_W * v, left + 2 * half) - left);
        track.rect(0, left, BAR_Y, 2 * half, BAR_H);
        const hp = healthAt(t, from, to, hitAt);
        const tr = Math.max(hp, trailAt(t, from, to, hitAt, delay, trailDur));
        draw(trail, left, visible(tr), tr);
        draw(fill, left, visible(hp), hp);
        marks.forEach((m, i) => {
          const x = BLOCK_W * m;
          if (x < left || x > left + 2 * half) dots.hide(i);
          else dots.rect(i, x - DOT / 2, BAR_Y + (BAR_H - DOT) / 2, DOT, DOT);
        });
        for (const q of [track, trail, fill, dots]) {
          q.commit();
          q.setOpacity(a);
        }
        name.setOpacity(a * open);
      },
      dispose() {
        for (const q of [track, trail, fill, dots]) q.dispose();
      },
    };
  },
};

export default template;
