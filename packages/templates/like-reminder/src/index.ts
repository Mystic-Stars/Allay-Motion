// 081 点赞提醒 allay.builtin.like-reminder（docs/templates/like-reminder.md）。叠加层。
// 一颗空的生命值心弹出来，一步步被填满（从下往上，或者游戏里那样先半颗再一颗），每填一步心闪一下、轻轻弹一下；
// 满了以后跳一下、迸出几颗小爱心（particle/heart），旁边一行字。不画任何视频平台的图形：用游戏里的心代替拇指。
import type { SetupContext, TemplateInstance, TemplateModule } from '@allay/template-sdk';
import { sampleIndices } from '../../_lib/src/cues';
import { anchorTopLeft, fitScale, guiLayout, type Anchor } from '../../_lib/src/gui';
import { createGui, firstTexture, fontOf, num, rgbOf, str, type Quads } from '../../_lib/src/gui-kit';
import { overlayWindows, progress } from '../../_lib/src/timing';
import {
  BLINK,
  burstParticle,
  BURST_LIFE,
  enterExit,
  filledHalves,
  filledRows,
  HEART,
  HEART_STYLES,
  heartAtlas,
  heartSprites,
  jump,
  PLAIN,
  PLAIN_CONTAINER,
  stepAt,
  stepPop,
  stepTimes,
  TEXT_GAP,
  TEXT_H,
} from './layout';

const ANCHORS: readonly Anchor[] = ['topLeft', 'top', 'topRight', 'left', 'center', 'right', 'bottomLeft', 'bottom', 'bottomRight'];
type Three = SetupContext['THREE'];
type Texture = InstanceType<Three['Texture']>;

/** 心的一部分：一个矩形，贴图是单张精灵（整张）、旧图集的一块，或者纯色 */
interface Part {
  quads: Quads;
  uv: [number, number, number, number];
}

const template: TemplateModule = {
  async setup(ctx: SetupContext): Promise<TemplateInstance> {
    const { stage, params } = ctx;
    const inDuration = num(params.inDuration, 0.5);
    const hold = num(params.hold, 2.4);
    const win = overlayWindows(stage.fps, inDuration, hold, num(params.outDuration, 0.4));
    const style = HEART_STYLES.find((s) => s === params.heartStyle) ?? 'normal';
    const halves = params.fillMode === 'halves';
    const steps = halves ? 2 : Math.max(1, Math.round(num(params.fillSteps, 3)));
    const burst = Math.max(0, Math.min(12, Math.round(num(params.burst, 7))));
    const labelText = str(params.label, '');
    const hasLabel = labelText.trim() !== '';
    const font = fontOf(params.labelFont);
    const anchor = ANCHORS.find((a) => a === params.anchor) ?? 'bottomLeft';
    const marginPx = Math.max(0, num(params.margin, 10));

    const textW = hasLabel ? ctx.text.create({ text: labelText, size: 1, align: 'left', font }).width : 0;
    const panelW = HEART + (hasLabel ? TEXT_GAP + textW : 0);
    const G = fitScale(stage, Math.max(1, num(params.guiScale, 12)), panelW + 2 * marginPx, HEART * 1.6 + 2 * marginPx);
    const layout = guiLayout(stage, G);
    const pos = anchorTopLeft(layout, anchor, panelW, HEART, marginPx);

    // 贴图：先试 1.20.2 起的单张精灵，再试旧图集 gui/icons，都没有画纯色
    const names = heartSprites(style);
    const sprites = {
      full: await ctx.resources.texture(names.full, { optional: true }),
      half: await ctx.resources.texture(names.half, { optional: true }),
      container: await ctx.resources.texture(names.container, { optional: true }),
      blinking: await ctx.resources.texture(names.blinking, { optional: true }),
    };
    const atlas = sprites.full && sprites.container ? null : ((await firstTexture(ctx, ['minecraft:gui/icons']))?.texture ?? null);
    const regions = heartAtlas(style);
    const heartGui = createGui(ctx, G);
    heartGui.root.position.set(layout.x(pos.x + HEART / 2), layout.y(pos.y + HEART / 2), 0);
    const part = (key: keyof typeof sprites, z: number, plain: string): Part => {
      const own: Texture | null = sprites.full && sprites.container ? sprites[key] : null;
      if (own) return { quads: heartGui.quads(1, own, z), uv: [0, 0, 1, 1] };
      if (atlas) {
        const [x, y, w, h] = regions[key];
        return { quads: heartGui.quads(1, atlas, z), uv: [x / 256, y / 256, (x + w) / 256, (y + h) / 256] };
      }
      const q = heartGui.quads(1, null, z);
      q.color(0, plain);
      return { quads: q, uv: [0, 0, 1, 1] };
    };
    const container = part('container', 0, PLAIN_CONTAINER);
    const blinking = sprites.blinking || atlas ? part('blinking', 0.5, '#FFFFFF') : null;
    const fill = part('full', 1, PLAIN[style]);
    const half = part('half', 1.5, PLAIN[style]);
    const parts = [container, blinking, fill, half].filter((p): p is Part => p !== null);
    for (const p of parts) p.quads.uv(0, p.uv[0], p.uv[1], p.uv[2], p.uv[3]);
    container.quads.rect(0, -HEART / 2, -HEART / 2, HEART, HEART);
    container.quads.commit();
    if (blinking) {
      blinking.quads.rect(0, -HEART / 2, -HEART / 2, HEART, HEART);
      blinking.quads.commit();
    }

    // 迸发的小爱心：一批贴图矩形，以心的中心为原点
    const fxGui = createGui(ctx, G);
    fxGui.root.position.copy(heartGui.root.position);
    const particleTex = burst > 0 ? await ctx.resources.texture('minecraft:particle/heart', { optional: true }) : null;
    const fx = fxGui.quads(Math.max(1, burst), particleTex, 5);
    if (!particleTex) for (let i = 0; i < burst; i++) fx.color(i, PLAIN.normal);
    const rng = ctx.random('burst');
    const shots = Array.from({ length: burst }, (_, i) => ({
      angle: Math.PI * (0.1 + (0.8 * (i + rng.range(0.2, 0.8))) / Math.max(1, burst)),
      speed: rng.range(40, 70),
      delay: rng.range(0, 0.08),
      size: rng.range(4, 6),
    }));

    // 文字：心右边，竖直居中（HUD 上的字带阴影）
    const label = hasLabel ? ctx.text.create({ text: labelText, size: G, color: rgbOf(params.labelColor, '#FFFFFF'), align: 'left', font: { ...font, shadow: font.shadow ?? true } }) : null;
    const textGui = createGui(ctx, G);
    textGui.root.position.set(layout.x(0), layout.y(0), 0);
    if (label) textGui.putText(label, pos.x + HEART + TEXT_GAP, pos.y + (HEART - TEXT_H) / 2, 2);
    const labelX = label ? label.object.position.x : 0;

    const times = stepTimes(win.in.end, hold, steps);
    const full = times[times.length - 1]!;
    if (typeof params.fillSound === 'string') {
      const gain = num(params.volume, 0.6);
      for (const i of sampleIndices(times.length)) ctx.audio.cue(params.fillSound, times[i]!, { gain, rate: 0.8 + (0.6 * (i + 1)) / times.length });
    }
    if (typeof params.burstSound === 'string') ctx.audio.cue(params.burstSound, full + 0.05, { gain: num(params.burstVolume, 0.5) });

    return {
      duration: win.duration,
      cutTime: null,
      update(t: number) {
        const e = enterExit(progress(t, win.in), progress(t, win.out));
        const k = stepAt(t, times);
        const [jy, js] = jump(t, full);
        const scale = e.heart * stepPop(t, times) * js;
        heartGui.root.visible = scale > 0;
        heartGui.root.scale.setScalar(Math.max(1e-6, scale));
        heartGui.root.position.y = layout.y(pos.y + HEART / 2 + jy);

        // 每填一步容器白闪一下
        const blink = times.some((at) => t >= at && t < at + BLINK);
        if (blinking) blinking.quads.object.visible = blink;
        container.quads.object.visible = !(blink && blinking);

        if (halves) {
          const h = filledHalves(k);
          fill.quads.object.visible = h >= 2;
          half.quads.object.visible = h === 1;
          fill.quads.rect(0, -HEART / 2, -HEART / 2, HEART, HEART);
          half.quads.rect(0, -HEART / 2, -HEART / 2, HEART, HEART);
          fill.quads.uv(0, fill.uv[0], fill.uv[1], fill.uv[2], fill.uv[3]);
        } else {
          // 从下往上露出满心的下面几行
          const rows = filledRows(k, steps);
          const [u0, v0, u1, v1] = fill.uv;
          fill.quads.object.visible = rows > 0;
          half.quads.object.visible = false;
          fill.quads.rect(0, -HEART / 2, HEART / 2 - rows, HEART, rows);
          fill.quads.uv(0, u0, v0 + ((v1 - v0) * (HEART - rows)) / HEART, u1, v1);
        }
        fill.quads.commit();
        half.quads.commit();

        // 迸发：满了之后从心的中心飞出去
        let any = false;
        shots.forEach((s, i) => {
          const [x, y, sc] = burstParticle(t - full - s.delay, s.angle, s.speed);
          const size = s.size * sc * (1 - progress(t, win.out));
          if (size <= 0) {
            fx.hide(i);
            return;
          }
          any = true;
          fx.rect(i, x - size / 2, y - size / 2, size, size);
        });
        fx.commit();
        fxGui.root.visible = any && t < full + BURST_LIFE + 0.1;

        if (label) {
          label.object.position.x = labelX + e.textShift * G;
          label.setOpacity(e.text);
          label.object.visible = e.text > 0;
        }
      },
      dispose() {
        for (const p of parts) p.quads.dispose();
        fx.dispose();
      },
    };
  },
};

export default template;
