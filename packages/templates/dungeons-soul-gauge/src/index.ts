// D009 灵魂条 allay.builtin.dungeons-soul-gauge（docs/templates/dungeons-soul-gauge.md）。叠加层：
// 状态栏上的细灵魂条和左头的灵魂图标；青色光点从画面里飞进条，条一段段涨，满了亮一下；可以接着消耗一下掉空。
// 只用公开的模板接口；版式、灵魂数和轨迹在 layout.ts（纯函数）。
import type { SetupContext, TemplateInstance, TemplateModule } from '@allay/template-sdk';
import { overlayWindows } from '../../_lib/src/timing';
import { fadeInOut } from '../../_lib/src/fade';
import { sampleCues } from '../../_lib/src/cues';
import { bool, createGui, num, str } from '../../_lib/src/gui-kit';
import { glowTexture } from '../../_lib/src/dungeons/glow';
import {
  BAR_W,
  BAR_X,
  BAR_Y,
  FILL_H,
  fillAt,
  flashAt,
  fullAt,
  gaugeBlock,
  ICON_H,
  ICON_W,
  launchTimes,
  FLY,
  orbAt,
  type OrbPath,
  ORIGINS,
  pulseAt,
  type SoulPlan,
  soulsAfter,
  TRACK_H,
} from './layout';

const SOUL_CYAN = '#46cbd7';
const SOUL_LIGHT = '#bff6fb';

const template: TemplateModule = {
  async setup(ctx: SetupContext): Promise<TemplateInstance> {
    const { stage, params } = ctx;
    const win = overlayWindows(stage.fps, num(params.inDuration, 0.3), num(params.hold, 3), num(params.outDuration, 0.4));
    const block = gaugeBlock(stage, str(params.position, 'game'), num(params.scale, 3));
    const k = block.k;
    const gui = createGui(ctx, k);
    gui.root.position.set(block.x(0), block.y(0), 0);

    const tex = (id: string) => ctx.resources.texture(`allay:dungeons/${id}`, { optional: true });
    const [trackTex, fillTex, iconTex, litTex] = await Promise.all([tex('hud/soul_gauge_frame'), tex('hud/soul_gauge_fill'), tex('icons/soul'), tex('icons/soul_lit')]);
    const glow = glowTexture(ctx, 64, 0.2);

    // 从下往上：条的柔光、空槽、填充、满时的白闪、条头的闪光、图标、光点
    const barGlow = gui.quads(1, glow, 0);
    barGlow.color(0, SOUL_CYAN);
    barGlow.rect(0, BAR_X - 24, BAR_Y - 22, BAR_W + 48, FILL_H + 44);
    const track = gui.quads(1, trackTex, 0.1);
    track.rect(0, BAR_X, BAR_Y, BAR_W, TRACK_H);
    if (!trackTex) track.color(0, '#383738');
    const fill = gui.quads(1, fillTex, 0.2);
    if (!fillTex) fill.color(0, SOUL_CYAN);
    const flash = gui.quads(1, null, 0.3);
    flash.color(0, '#ffffff');
    const head = gui.quads(1, glow, 0.35);
    head.color(0, SOUL_LIGHT);
    const icon = gui.quads(1, iconTex, 0.4);
    const lit = gui.quads(1, litTex, 0.4);
    icon.rect(0, 0, 0, ICON_W, ICON_H);
    lit.rect(0, 0, 0, ICON_W, ICON_H);
    if (!iconTex) icon.color(0, '#77787a');
    if (!litTex) lit.color(0, '#ffffff');
    for (const q of [track, icon, lit, barGlow]) q.commit();

    const max = Math.max(1, num(params.max, 100));
    const from = Math.min(max, Math.max(0, num(params.soulsFrom, 20)));
    const to = Math.min(max, Math.max(0, num(params.soulsTo, 100)));
    const launches = launchTimes(num(params.orbs, 8), win.in.end + 0.1, num(params.interval, 0.14), win.out.start - 0.35);
    const arrivals = launches.map((s) => s + FLY);
    const consume = bool(params.consume, false);
    const plan: SoulPlan = { from, to, max, arrivals, consumeAt: consume ? win.in.end + num(params.consumeAt, 2.2) : null };
    const full = fullAt(plan);

    // 光点：起点按画面比例，换成块内参考像素；终点是它到达后条头的位置；控制点随机，让每个光点弯得不一样
    const [fx, fy] = ORIGINS[str(params.origin, 'center')] ?? ORIGINS.center!;
    const x0 = ((fx - 0.5) * stage.width - block.x(0)) / k;
    const y0 = (block.y(0) - (0.5 - fy) * stage.height) / k;
    const rng = ctx.random('orbs');
    const paths: OrbPath[] = arrivals.map((_, i) => {
      const x1 = BAR_X + (BAR_W * soulsAfter(plan, i + 1)) / max;
      const y1 = BAR_Y + FILL_H / 2;
      const sx = rng.range(-0.35, 0.35) * Math.abs(x1 - x0) + rng.range(-120, 120);
      return { x0: x0 + rng.range(-40, 40), y0: y0 + rng.range(-30, 30), cx: (x0 + x1) / 2 + sx, cy: Math.min(y0, y1) - rng.range(120, 320), x1, y1 };
    });
    const ORB = 34;
    const CORE = 10;
    const halos = gui.quads(paths.length, glow, 0.5);
    const cores = gui.quads(paths.length, glow, 0.55);

    const gain = num(params.volume, 0.6);
    if (typeof params.pickupSound === 'string') for (const at of sampleCues(arrivals)) ctx.audio.cue(params.pickupSound, at, { gain });
    if (typeof params.fullSound === 'string' && full !== null) ctx.audio.cue(params.fullSound, full, { gain });

    return {
      duration: win.duration,
      cutTime: null,
      update(t: number) {
        const a = fadeInOut(t, win);
        const f = fillAt(plan, t);
        const w = BAR_W * f;
        if (w < 0.05) fill.hide(0);
        else fill.rect(0, BAR_X, BAR_Y, w, FILL_H);
        fill.commit();

        const fl = full === null ? 0 : flashAt(t - full) * (plan.consumeAt !== null && t >= plan.consumeAt ? 0 : 1);
        if (fl <= 0 || w < 0.05) flash.hide(0);
        else {
          flash.rect(0, BAR_X, BAR_Y, w, FILL_H);
          flash.color(0, '#ffffff', 0.75 * fl);
        }
        flash.commit();
        barGlow.color(0, SOUL_CYAN, 0.55 * fl);
        barGlow.commit();

        let pulse = 0;
        for (const at of arrivals) pulse = Math.max(pulse, pulseAt(t - at));
        if (pulse <= 0 || w < 0.05) head.hide(0);
        else {
          const r = 10 + 8 * pulse;
          head.rect(0, BAR_X + w - r, BAR_Y + FILL_H / 2 - r, 2 * r, 2 * r);
          head.color(0, SOUL_LIGHT, pulse);
        }
        head.commit();

        // 有灵魂时图标是白的，空了是灰的
        const on = f > 0.001;
        icon.setOpacity(on ? 0 : a);
        lit.setOpacity(on ? a : 0);

        paths.forEach((p, i) => {
          const o = orbAt(p, t - launches[i]!);
          if (!o) {
            halos.hide(i);
            cores.hide(i);
            return;
          }
          halos.rect(i, o.x - ORB / 2, o.y - ORB / 2, ORB, ORB);
          halos.color(i, SOUL_CYAN, 0.85 * o.a);
          cores.rect(i, o.x - CORE / 2, o.y - CORE / 2, CORE, CORE);
          cores.color(i, '#ffffff', o.a);
        });
        halos.commit();
        cores.commit();
        for (const q of [barGlow, track, fill, flash, head, halos, cores]) q.setOpacity(a);
      },
      dispose() {
        for (const q of [barGlow, track, fill, flash, head, icon, lit, halos, cores]) q.dispose();
        glow.dispose();
      },
    };
  },
};

export default template;
