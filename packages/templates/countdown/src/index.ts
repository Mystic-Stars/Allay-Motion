// 076 倒计时 allay.builtin.countdown（docs/templates/countdown.md）。标题：屏幕中央的大数字依次砸下来，最后一个词弹出来、停一下、放大淡出。
// 只用公开的模板接口；字号以标题命令的标题为准（界面像素的 4 倍），时间表和每个数字的动作在 layout.ts。
import type { SetupContext, TemplateInstance, TemplateModule, TextObject } from '@allay/template-sdk';
import { progress } from '../../_lib/src/timing';
import { sampleCues } from '../../_lib/src/cues';
import { bool, createGui, fontOf, num, rgbOf, str } from '../../_lib/src/gui-kit';
import { colorFor, finalPose, MAX_FROM, numberPose, type Pose, ringDelay, ringPose, schedule, TITLE_SCALE } from './layout';

/** 方框波纹离字的外框的距离、线宽（界面像素） */
const RING_PAD = 6;
const RING_LINE = 2;
/** 两侧至少留的界面像素：放不下的字缩小 */
const SIDE = 8;

const template: TemplateModule = {
  setup(ctx: SetupContext): TemplateInstance {
    const { stage, params } = ctx;
    const from = Math.min(MAX_FROM, Math.max(1, Math.round(num(params.from, 3))));
    const plan = schedule(stage.fps, from, num(params.interval, 0.9), num(params.finalHold, 1.2), num(params.outDuration, 0.4));
    const unit = Math.max(1, num(params.guiScale, 6));
    const gw = stage.width / unit;
    const gh = stage.height / unit;
    const gui = createGui(ctx, unit);
    gui.root.position.set(-stage.width / 2, stage.height / 2, 0);
    const cx = gw / 2;
    const cy = gh / 2;
    const font = fontOf(params.font);
    const size = unit * TITLE_SCALE;
    const room = gw - 2 * SIDE;

    interface Glyph {
      text: TextObject;
      /** 放不下时的缩小比例 */
      fit: number;
      /** 砸下、退出放大时整体缩放（含 fit）的上限：不超出画面（四边各留 2 个界面像素） */
      cap: number;
      /** 外框的半宽、半高（界面像素，已含 fit） */
      hw: number;
      hh: number;
      color: string;
    }
    const make = (text: string, color: string): Glyph => {
      const t = ctx.text.create({ text, size, color, align: 'center', font });
      const fit = Math.min(1, room / Math.max(1e-6, t.width / unit));
      gui.put(t.object, cx, cy, 2);
      t.object.visible = false;
      const cap = Math.min((gw - 4) / Math.max(1e-6, t.width / unit), (gh - 4) / Math.max(1e-6, t.height / unit));
      return { text: t, fit, cap, hw: (t.width / unit) * fit / 2, hh: (t.height / unit) * fit / 2, color };
    };
    const colors = {
      high: rgbOf(params.colorHigh, '#FFFFFF'),
      three: rgbOf(params.color3, '#FF5555'),
      two: rgbOf(params.color2, '#FFAA00'),
      one: rgbOf(params.color1, '#FFFF55'),
    };
    // 第 k 个显示的数字是 from − k
    const numbers = plan.numbers.map((_, k) => make(String(from - k), colorFor(from - k, colors)));
    const finalStr = str(params.finalText, '').trim();
    const final = finalStr === '' ? null : make(finalStr, rgbOf(params.finalColor, '#55FF55'));

    const ring = bool(params.ring, true);
    const rings = gui.quads(4, null, 1);
    for (let i = 0; i < 4; i++) rings.hide(i);

    const pose = (g: Glyph, p: Pose) => {
      g.text.object.visible = p.alpha > 0;
      if (p.alpha <= 0) return;
      g.text.object.scale.setScalar(Math.min(p.scale * g.fit, Math.max(g.fit, g.cap)));
      g.text.setOpacity(p.alpha);
    };
    /** 方框波纹：四条边 */
    const drawRing = (g: Glyph, age: number) => {
      const r = ringPose(age);
      if (r.alpha <= 0) return false;
      const hw = (g.hw + RING_PAD) * r.scale;
      const hh = (g.hh + RING_PAD) * r.scale;
      const l = RING_LINE;
      rings.rect(0, cx - hw, cy - hh, hw * 2, l);
      rings.rect(1, cx - hw, cy + hh - l, hw * 2, l);
      rings.rect(2, cx - hw, cy - hh + l, l, hh * 2 - 2 * l);
      rings.rect(3, cx + hw - l, cy - hh + l, l, hh * 2 - 2 * l);
      for (let i = 0; i < 4; i++) rings.color(i, g.color, r.alpha);
      return true;
    };

    if (typeof params.tickSound === 'string') {
      const gain = num(params.tickVolume, 0.8);
      for (const at of sampleCues(plan.numbers)) ctx.audio.cue(params.tickSound, at, { gain });
    }
    if (final && typeof params.goSound === 'string' && plan.finalStart < plan.duration) {
      ctx.audio.cue(params.goSound, plan.finalStart, { gain: num(params.goVolume, 0.8) });
    }

    return {
      duration: plan.duration,
      cutTime: null,
      update(t: number) {
        let ringOn = false;
        numbers.forEach((g, k) => {
          const age = t - plan.numbers[k]!;
          pose(g, numberPose(age, plan.interval));
          if (ring && !ringOn && age >= 0 && age < plan.interval) ringOn = drawRing(g, age - ringDelay(plan.interval));
        });
        if (final) {
          const age = t - plan.finalStart;
          pose(final, finalPose(age, progress(t, { start: plan.outStart, end: plan.outEnd })));
          if (ring && !ringOn && age >= 0 && t < plan.outStart) ringOn = drawRing(final, age - ringDelay(null));
        }
        if (!ringOn) for (let i = 0; i < 4; i++) rings.hide(i);
        rings.commit();
      },
      dispose() {
        rings.dispose();
      },
    };
  },
};

export default template;
