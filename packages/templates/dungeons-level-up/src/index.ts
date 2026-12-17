// D012 升级 allay.builtin.dungeons-level-up（docs/templates/dungeons-level-up.md）。叠加层：
// 状态栏心形右下的“LV n”和紫色经验条；经验条涨满，数字翻到下一级并放大回弹、金色光环扩散，附魔点图标带“+1”飘起。
// 只用公开的模板接口；版式和时间公式在 layout.ts（纯函数）。
import type { SetupContext, TemplateInstance, TemplateModule, TextObject } from '@allay/template-sdk';
import { overlayWindows } from '../../_lib/src/timing';
import { fadeInOut } from '../../_lib/src/fade';
import { createGui, fontOf, num, rgbOf, str } from '../../_lib/src/gui-kit';
import { glowTexture } from '../../_lib/src/dungeons/glow';
import {
  BAR_ROWS,
  BAR_W,
  BAR_X,
  BAR_Y,
  floatAt,
  LABEL_SIZE,
  LABEL_X,
  LABEL_Y,
  type LevelPlan,
  levelBlock,
  levelsAt,
  levelUpTimes,
  NUM_SIZE,
  NUM_X,
  NUM_Y,
  popScale,
  ringAt,
  TRACK,
  xpAt,
} from './layout';

/** 附魔点图标（贴图 17 × 18 个美术像素）在块里的位置：数字上方 */
const POINT_W = 17;
const POINT_H = 18;

const template: TemplateModule = {
  async setup(ctx: SetupContext): Promise<TemplateInstance> {
    const { stage, params } = ctx;
    const win = overlayWindows(stage.fps, num(params.inDuration, 0.3), num(params.hold, 3), num(params.outDuration, 0.4));
    const block = levelBlock(stage, str(params.position, 'game'), num(params.scale, 3));
    const k = block.k;
    const gui = createGui(ctx, k);
    gui.root.position.set(block.x(0), block.y(0), 0);

    const [ringTex, pointTex] = await Promise.all([
      ctx.resources.texture('allay:dungeons/fx/level_ring', { optional: true, filter: 'linear' }),
      ctx.resources.texture('allay:dungeons/icons/enchant_point', { optional: true }),
    ]);
    const glow = ringTex ? null : glowTexture(ctx, 64, 0.5);
    const gold = rgbOf(params.glowColor, '#FFD45A');

    // 经验条：空槽一块，填充四行（各行颜色照截图）
    const track = gui.quads(1, null, 0);
    track.color(0, TRACK);
    const fill = gui.quads(BAR_ROWS.length, null, 0.1);
    BAR_ROWS.forEach((c, i) => fill.color(i, c));
    const barFlash = gui.quads(1, null, 0.2);
    const ring = gui.quads(1, ringTex ?? glow, 0.3);

    // 文字：“LV”和每一级的数字（白的、金的各一份，升级时金的盖上去再淡掉），都在 setup 里建好
    const levelFrom = Math.max(0, Math.round(num(params.levelFrom, 27)));
    const levels = Math.max(1, Math.round(num(params.levels, 1)));
    const label = str(params.label, 'LV');
    const labelText = label
      ? ctx.text.create({ text: label, size: LABEL_SIZE * k, color: rgbOf(params.labelColor, '#B4B4B4'), align: 'left', font: fontOf(params.labelFont) })
      : null;
    if (labelText) gui.put(labelText.object, LABEL_X, LABEL_Y, 1);
    // “LV”比数字窄时数字左沿跟着往左（截图里两者隔 4 像素）
    const numX = labelText ? Math.max(NUM_X, LABEL_X + labelText.width / k + 4) : LABEL_X;
    const numFont = fontOf(params.numberFont);
    const white: TextObject[] = [];
    const golden: TextObject[] = [];
    for (let i = 0; i <= levels; i++) {
      const s = String(levelFrom + i);
      const w = ctx.text.create({ text: s, size: NUM_SIZE * k, color: rgbOf(params.numberColor, '#FFFFFF'), align: 'left', font: numFont });
      const g = ctx.text.create({ text: s, size: NUM_SIZE * k, color: gold, align: 'left', font: numFont });
      gui.put(w.object, numX, NUM_Y, 1);
      gui.put(g.object, numX, NUM_Y, 1.1);
      white.push(w);
      golden.push(g);
    }
    const numCx = numX + white[levels]!.width / k / 2;

    // 附魔点：图标加“+N”，从数字上方飘起
    const points = Math.max(0, Math.round(num(params.enchantPoints, 1)));
    const pointIcon = points > 0 ? gui.quads(1, pointTex, 1.2) : null;
    if (pointIcon && !pointTex) pointIcon.color(0, '#cf98d9');
    const plus = points > 0 ? ctx.text.create({ text: `+${points}`, size: NUM_SIZE * 0.8 * k, color: rgbOf(params.numberColor, '#FFFFFF'), align: 'left', font: numFont }) : null;
    if (plus) gui.root.add(plus.object);

    const plan: LevelPlan = { start: win.in.end + 0.15, levels, xpFrom: num(params.xpFrom, 0.55), xpTo: num(params.xpTo, 0.15) };
    const ups = levelUpTimes(plan);
    const gain = num(params.volume, 0.7);
    for (const u of ups) {
      if (typeof params.sound === 'string') ctx.audio.cue(params.sound, u, { gain });
      if (typeof params.pointSound === 'string' && points > 0) ctx.audio.cue(params.pointSound, u + 0.15, { gain });
    }

    return {
      duration: win.duration,
      cutTime: null,
      update(t: number) {
        const a = fadeInOut(t, win);
        const xp = xpAt(plan, t);
        track.rect(0, BAR_X, BAR_Y, BAR_W, BAR_ROWS.length);
        track.commit();
        BAR_ROWS.forEach((_, i) => {
          if (xp * BAR_W < 0.05) fill.hide(i);
          else fill.rect(i, BAR_X, BAR_Y + i, BAR_W * xp, 1);
        });
        fill.commit();

        const n = levelsAt(plan, t);
        const last = n > 0 ? ups[n - 1]! : -Infinity;
        const dt = t - last;
        // 升级那一下：整条经验条白闪 0.3 秒
        const flash = dt >= 0 && dt < 0.3 ? 1 - dt / 0.3 : 0;
        if (flash > 0) {
          barFlash.rect(0, BAR_X, BAR_Y - 1, BAR_W, BAR_ROWS.length + 2);
          barFlash.color(0, '#ffffff', flash);
        } else barFlash.hide(0);
        barFlash.commit();

        const r = ringAt(dt);
        if (r) {
          ring.rect(0, numCx - r.r, NUM_Y - r.r, 2 * r.r, 2 * r.r);
          ring.color(0, gold, r.a);
        } else ring.hide(0);
        ring.commit();

        const s = popScale(dt);
        const goldA = dt >= 0 && dt < 0.6 ? 1 - dt / 0.6 : 0;
        white.forEach((w, i) => {
          w.setOpacity(i === n ? a : 0);
          golden[i]!.setOpacity(i === n ? a * goldA : 0);
          if (i === n) {
            w.object.scale.setScalar(s);
            golden[i]!.object.scale.setScalar(s);
          }
        });

        const f = floatAt(t - (last + 0.15));
        if (pointIcon) {
          if (f) {
            const w = POINT_W * f.s;
            const h = POINT_H * f.s;
            pointIcon.rect(0, numCx - w - 1, -h - 6 + f.dy, w, h);
            pointIcon.color(0, pointTex ? '#ffffff' : '#cf98d9', f.a);
          } else pointIcon.hide(0);
          pointIcon.commit();
          pointIcon.setOpacity(a);
        }
        if (plus) {
          if (f) {
            plus.object.position.set((numCx + 2) * k, -(-POINT_H / 2 - 6 + f.dy) * k, 1.2);
            plus.object.scale.setScalar(f.s);
          }
          plus.setOpacity(f ? a * f.a : 0);
        }
        labelText?.setOpacity(a);
        for (const q of [track, fill, barFlash, ring]) q.setOpacity(a);
      },
      dispose() {
        for (const q of [track, fill, barFlash, ring, pointIcon]) q?.dispose();
        glow?.dispose();
      },
    };
  },
};

export default template;
