// 088 投票条 allay.builtin.vote-bars（docs/templates/vote-bars.md）。叠加层。
// 上下两条 Boss 栏各代表一个选项，名字在栏上面、百分比在右边；两条你追我赶地涨到各自的百分比，赢的那条闪几下。
// 贴图按“1.20.2 起的精灵 → 旧图集 gui/bars → 纯色”取（同 039 boss-bar）。数值在 layout.ts。
import type { SetupContext, TemplateInstance, TemplateModule, TextObject } from '@allay/template-sdk';
import { fadeInOut } from '../../_lib/src/fade';
import { fitScale, guiLayout } from '../../_lib/src/gui';
import { createGui, fontOf, num, rgbOf, str, type Quads } from '../../_lib/src/gui-kit';
import { overlayWindows } from '../../_lib/src/timing';
import { atlasRegion, BAR_H, BAR_W, digitsOf, FIRST_BAR_TOP, filledWidth, flashOn, PLAIN_COLORS, RACE_SHARE, raceValue, sprite, toBarColor, voteLayout, winner, type BarColor } from './layout';

type Texture = InstanceType<SetupContext['THREE']['Texture']>;

interface BarDraw {
  bg: Quads;
  fg: Quads;
  /** 进度贴图的 uv：[u0, v0, u1, v1]，裁切时 u1 按露出的宽度换算 */
  uv: [number, number, number, number];
}

const template: TemplateModule = {
  async setup(ctx: SetupContext): Promise<TemplateInstance> {
    const { stage, params } = ctx;
    const hold = num(params.hold, 4);
    const win = overlayWindows(stage.fps, num(params.inDuration, 0.4), hold, num(params.outDuration, 0.4));
    const colors: [BarColor, BarColor] = [toBarColor(params.colorA, 'blue'), toBarColor(params.colorB, 'red')];
    const targets: [number, number] = [Math.min(100, Math.max(0, num(params.percentA, 62))) / 100, Math.min(100, Math.max(0, num(params.percentB, 38))) / 100];
    const race = Math.max(0, num(params.race, 1));
    const font = fontOf(params.font);
    const textFont = { ...font, shadow: font.shadow ?? true };
    const lay = voteLayout();
    const anchor = str(params.anchor, 'top');
    const margin = 4;
    const G = fitScale(stage, Math.max(1, num(params.guiScale, 6)), BAR_W + 2 * margin, lay.height + FIRST_BAR_TOP * 2);
    const layout = guiLayout(stage, G);
    const left = Math.floor(layout.width / 2) - BAR_W / 2;
    const top = anchor === 'center' ? Math.round((layout.height - lay.height) / 2) : anchor === 'bottom' ? Math.round(layout.height - lay.height - 24) : FIRST_BAR_TOP - lay.barTops[0];
    const gui = createGui(ctx, G);
    gui.root.position.set(layout.x(0), layout.y(0), 0);

    // 贴图：每种颜色的底和进度各一张精灵；缺一张就退回旧图集；再没有画纯色
    const loadSprites = async (c: BarColor): Promise<[Texture, Texture] | null> => {
      const bg = await ctx.resources.texture(sprite(c, 'background'), { optional: true });
      const fg = bg ? await ctx.resources.texture(sprite(c, 'progress'), { optional: true }) : null;
      return bg && fg ? [bg, fg] : null;
    };
    const own = [await loadSprites(colors[0]), await loadSprites(colors[1])];
    const atlas = own[0] && own[1] ? null : await ctx.resources.texture('minecraft:gui/bars', { optional: true });
    const bars: BarDraw[] = colors.map((c, i) => {
      const y = top + lay.barTops[i]!;
      const pair = own[0] && own[1] ? own[i]! : null;
      let bg: Quads;
      let fg: Quads;
      let uv: [number, number, number, number];
      if (pair) {
        bg = gui.quads(1, pair[0], 0);
        fg = gui.quads(1, pair[1], 1);
        uv = [0, 0, 1, 1];
      } else if (atlas) {
        bg = gui.quads(1, atlas, 0);
        fg = gui.quads(1, atlas, 1);
        bg.region(0, atlasRegion(c, 'background'));
        const [x, ry, w, h] = atlasRegion(c, 'progress');
        uv = [x / 256, ry / 256, (x + w) / 256, (ry + h) / 256];
      } else {
        bg = gui.quads(1, null, 0);
        fg = gui.quads(1, null, 1);
        bg.color(0, PLAIN_COLORS[c].track);
        fg.color(0, PLAIN_COLORS[c].fill);
        uv = [0, 0, 1, 1];
      }
      bg.rect(0, left, y, BAR_W, BAR_H);
      if (pair) bg.uv(0, 0, 0, 1, 1);
      bg.commit();
      return { bg, fg, uv };
    });

    // 赢的那条闪：盖一层白（白色栏的进度贴图，或者纯白）
    const whiteTex = own[0] && own[1] ? await ctx.resources.texture(sprite('white', 'progress'), { optional: true }) : atlas;
    const flash = gui.quads(1, whiteTex, 2);
    if (whiteTex && whiteTex === atlas) flash.region(0, atlasRegion('white', 'progress'));
    else if (!whiteTex) flash.color(0, '#FFFFFF', 0.85);

    // 名字（左对齐在栏的左边上方）和百分比（右对齐在栏的右边上方）：百分比的每一位预先建好 0–9
    const names: (TextObject | null)[] = [0, 1].map((i) => {
      const text = str(params[i === 0 ? 'optionA' : 'optionB'], '');
      if (text.trim() === '') return null;
      const o = ctx.text.create({ text, size: G, color: rgbOf(params.textColor, '#FFFFFF'), align: 'left', font: textFont });
      gui.putText(o, left, top + lay.nameTops[i]!, 3);
      return o;
    });
    const pctColor = rgbOf(params.percentColor, '#FFFF55');
    const pct = ctx.text.create({ text: '%', size: G, color: pctColor, align: 'right', font: textFont });
    const digitW = Math.max(...Array.from({ length: 10 }, (_, d) => ctx.text.create({ text: String(d), size: G, align: 'right', font: textFont }).width)) / G;
    const showPercent = params.showPercent !== false;
    const percents = [0, 1].map((i) => {
      const y = top + lay.nameTops[i]!;
      const sign = i === 0 ? pct : ctx.text.create({ text: '%', size: G, color: pctColor, align: 'right', font: textFont });
      gui.putText(sign, left + BAR_W, y, 3);
      const signW = sign.width / G;
      const slots = [0, 1, 2].map((k) =>
        Array.from({ length: 10 }, (_, d) => {
          const o = ctx.text.create({ text: String(d), size: G, color: pctColor, align: 'right', font: textFont });
          gui.putText(o, left + BAR_W - signW - k * digitW, y, 3);
          o.object.visible = false;
          return o;
        }),
      );
      return { sign, slots };
    });

    const raceStart = win.in.end;
    const raceEnd = raceStart + hold * RACE_SHARE;
    const w = winner(targets[0], targets[1]);
    if (typeof params.winSound === 'string' && w !== null) ctx.audio.cue(params.winSound, raceEnd, { gain: num(params.volume, 0.6) });
    if (typeof params.tickSound === 'string') {
      // 比赛中每 0.25 秒“嗒”一声（最多 12 下），音调跟着领先那条的进度升高
      const n = Math.min(12, Math.floor((raceEnd - raceStart) / 0.25));
      for (let k = 0; k < n; k++) ctx.audio.cue(params.tickSound, raceStart + k * 0.25, { gain: num(params.tickVolume, 0.25), rate: 0.8 + (0.6 * k) / Math.max(1, n) });
    }

    const phase = [0, Math.PI];
    return {
      duration: win.duration,
      cutTime: null,
      update(t: number) {
        const a = fadeInOut(t, win);
        gui.root.visible = a > 0;
        const p = Math.min(1, Math.max(0, (t - raceStart) / Math.max(1e-6, raceEnd - raceStart)));
        bars.forEach((b, i) => {
          const v = raceValue(p, targets[i]!, race, phase[i]!);
          const px = filledWidth(v);
          const y = top + lay.barTops[i]!;
          if (px <= 0) b.fg.hide(0);
          else {
            b.fg.rect(0, left, y, px, BAR_H);
            const [u0, v0, u1, v1] = b.uv;
            b.fg.uv(0, u0, v0, u0 + ((u1 - u0) * px) / BAR_W, v1);
          }
          b.fg.commit();
          b.bg.setOpacity(a);
          b.fg.setOpacity(a);
          names[i]?.setOpacity(a);
          // 百分比
          const pc = percents[i]!;
          pc.sign.object.visible = showPercent && a > 0;
          pc.sign.setOpacity(a);
          const digits = digitsOf(v);
          pc.slots.forEach((slot, k) => {
            slot.forEach((o, d) => {
              const on = showPercent && a > 0 && digits[k] === d;
              o.object.visible = on;
              if (on) o.setOpacity(a);
            });
          });
          if (i === w) {
            const on = flashOn(t, raceEnd);
            if (on) {
              flash.rect(0, left, y, filledWidth(targets[i]!), BAR_H);
              if (whiteTex && whiteTex !== atlas) flash.uv(0, 0, 0, filledWidth(targets[i]!) / BAR_W, 1);
              else if (whiteTex) {
                const [x, ry, , h] = atlasRegion('white', 'progress');
                flash.region(0, [x, ry, filledWidth(targets[i]!), h]);
              }
            } else flash.hide(0);
            flash.commit();
            flash.setOpacity(a);
          }
        });
      },
      dispose() {
        for (const b of bars) {
          b.bg.dispose();
          b.fg.dispose();
        }
        flash.dispose();
      },
    };
  },
};

export default template;
