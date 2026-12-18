// D010 绿宝石计数 allay.builtin.dungeons-emerald-counter（docs/templates/dungeons-emerald-counter.md）。叠加层：
// 状态栏右头的绿宝石方块和数字；绿宝石从画面里弹出来、再被吸进方块，每到一颗数字涨一次、图标弹一下。
// 只用公开的模板接口；版式、轨迹和数字在 layout.ts（纯函数）。
import type { SetupContext, TemplateInstance, TemplateModule, TextObject } from '@allay/template-sdk';
import { overlayWindows } from '../../_lib/src/timing';
import { fadeInOut } from '../../_lib/src/fade';
import { sampleCues } from '../../_lib/src/cues';
import { createGui, fontOf, num, rgbOf, str } from '../../_lib/src/gui-kit';
import { PANEL_FALLBACK, PANEL_TEXTURES } from '../../_lib/src/dungeons/panel';
import {
  bounceAt,
  counterBlock,
  countAt,
  FLY,
  formatCount,
  GEM_SIZE,
  gemAt,
  type GemPath,
  ICON_CX,
  ICON_CY,
  ICON_SIZE,
  NUM_GAP,
  NUM_SIZE,
  NUM_Y,
  ORIGINS,
  POP,
  spawnTimes,
  TILE_H,
  TILE_W,
} from './layout';

const template: TemplateModule = {
  async setup(ctx: SetupContext): Promise<TemplateInstance> {
    const { stage, params } = ctx;
    const win = overlayWindows(stage.fps, num(params.inDuration, 0.3), num(params.hold, 3), num(params.outDuration, 0.4));
    const block = counterBlock(stage, str(params.position, 'game'), num(params.scale, 2.5));
    const k = block.k;
    const gui = createGui(ctx, k);
    gui.root.position.set(block.x(0), block.y(0), 0);

    const [tileTex, gemTex] = await Promise.all([
      ctx.resources.texture(PANEL_TEXTURES.counter, { optional: true, filter: 'linear' }),
      ctx.resources.texture('minecraft:item/emerald', { optional: true }),
    ]);
    const tile = gui.quads(1, tileTex, 0);
    tile.rect(0, 0, 0, TILE_W, TILE_H);
    if (!tileTex) tile.color(0, PANEL_FALLBACK);
    tile.commit();
    const icon = gui.quads(1, gemTex, 0.3);
    if (!gemTex) icon.color(0, '#17c450');

    // 数字：每个会出现的值在 setup 里建好，update 里只切换显示哪一个
    const gems = Math.max(1, Math.round(num(params.gems, 8)));
    const from = Math.max(0, Math.round(num(params.from, 1630)));
    const to = Math.max(0, Math.round(num(params.to, 1637)));
    const font = fontOf(params.numberFont);
    const color = rgbOf(params.numberColor, '#FFFFFF');
    const labels = new Map<string, TextObject>();
    const labelOf: TextObject[] = [];
    for (let i = 0; i <= gems; i++) {
      const s = formatCount(countAt(i, gems, from, to));
      let t = labels.get(s);
      if (!t) {
        t = ctx.text.create({ text: s, size: NUM_SIZE * k, color, align: 'left', font });
        gui.put(t.object, TILE_W + NUM_GAP, NUM_Y, 1);
        t.setOpacity(0);
        labels.set(s, t);
      }
      labelOf.push(t);
    }

    // 宝石：起点按画面比例取，换成块内参考像素；弹出的方向和高度在 setup 里随机好
    const [fx, fy] = ORIGINS[str(params.origin, 'center')] ?? ORIGINS.center!;
    const ox = ((fx - 0.5) * stage.width - block.x(0)) / k;
    const oy = (block.y(0) - (0.5 - fy) * stage.height) / k;
    const rng = ctx.random('gems');
    const paths: GemPath[] = Array.from({ length: gems }, () => ({ ox, oy, dx: rng.range(-170, 170), dy: rng.range(-30, 80), hop: rng.range(70, 150) }));
    const spawns = spawnTimes(gems, win.in.end + 0.1, num(params.interval, 0.12), win.out.start - 0.3);
    const arrivals = spawns.map((s) => s + POP + FLY);
    const flock = gui.quads(gems, gemTex, 0.5);
    if (!gemTex) for (let i = 0; i < gems; i++) flock.color(i, '#17c450');

    if (typeof params.pickupSound === 'string') {
      const gain = num(params.volume, 0.6);
      for (const at of sampleCues(arrivals)) ctx.audio.cue(params.pickupSound, at, { gain });
    }

    return {
      duration: win.duration,
      cutTime: null,
      update(t: number) {
        const a = fadeInOut(t, win);
        let arrived = 0;
        let last = -Infinity;
        for (const at of arrivals)
          if (t >= at) {
            arrived++;
            last = at;
          }
        const b = bounceAt(t - last);
        const half = (ICON_SIZE * b) / 2;
        icon.rect(0, ICON_CX - half, ICON_CY - half, half * 2, half * 2);
        icon.commit();
        const current = labelOf[arrived]!;
        for (const l of labels.values()) l.setOpacity(l === current ? a : 0);
        current.object.scale.setScalar(1 + (b - 1) * 0.5);
        for (let i = 0; i < gems; i++) {
          const g = gemAt(paths[i]!, t - spawns[i]!);
          if (!g) flock.hide(i);
          else {
            const h = (GEM_SIZE * g.s) / 2;
            flock.rect(i, g.x - h, g.y - h, h * 2, h * 2);
          }
        }
        flock.commit();
        for (const q of [tile, icon, flock]) q.setOpacity(a);
      },
      dispose() {
        for (const q of [tile, icon, flock]) q.dispose();
      },
    };
  },
};

export default template;
