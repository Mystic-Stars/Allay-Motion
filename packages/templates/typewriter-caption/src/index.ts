// 070 打字机字幕 allay.builtin.typewriter-caption（docs/templates/typewriter-caption.md）。叠加层：底部居中的字幕一个字一个字打出来，带闪烁的光标和半透明黑底。
// 只用公开的模板接口；布局按界面像素，数值和时间公式在 layout.ts。文字对象建好后不能改内容，所以每句按前缀长度各建一个，update 里只切换可见。
import type { SetupContext, TemplateInstance, TemplateModule } from '@allay/template-sdk';
import { overlayWindows, progress } from '../../_lib/src/timing';
import { sampleCues } from '../../_lib/src/cues';
import { createGui, fontOf, linesOf, num, parseFormatted, plainText, rgbOf, richText, spaceWidth, str } from '../../_lib/src/gui-kit';
import {
  type Anchor,
  blockTop,
  charsOf,
  currentSentence,
  cursorOn,
  fitScale,
  keyTimes,
  LINE_GAP,
  MAX_SENTENCES,
  PAD_X,
  PAD_Y,
  plateOpen,
  plateWidth,
  prefixSegments,
  typedCount,
  typePlan,
} from './layout';

type Object3D = InstanceType<SetupContext['THREE']['Object3D']>;

interface Prefix {
  /** 只有空格的前缀没有文字对象 */
  text: { object: Object3D; setOpacity(a: number): void } | null;
  /** 含行尾空格的宽度，界面像素（未缩放） */
  width: number;
}

const ANCHORS: readonly Anchor[] = ['bottom', 'center', 'top'];

const template: TemplateModule = {
  setup(ctx: SetupContext): TemplateInstance {
    const { stage, params } = ctx;
    const win = overlayWindows(stage.fps, num(params.inDuration, 0.3), num(params.hold, 6), num(params.outDuration, 0.4));
    const hold = win.out.start - win.in.end;
    const unit = Math.max(1, num(params.guiScale, 6));
    const gw = stage.width / unit;
    const gh = stage.height / unit;
    const gui = createGui(ctx, unit);
    gui.root.position.set(-stage.width / 2, stage.height / 2, 0);

    const font = fontOf(params.font);
    const color = rgbOf(params.textColor, '#FFFFFF');
    const bgOpacity = num(params.bgOpacity, 0.5);
    const stack = str(params.mode, 'replace') === 'stack';
    const cursorStyle = str(params.cursor, 'underscore');
    const anchorParam = str(params.anchor, 'bottom');
    const anchor: Anchor = (ANCHORS as readonly string[]).includes(anchorParam) ? (anchorParam as Anchor) : 'bottom';
    const margin = num(params.margin, 20);
    const space = spaceWidth(ctx, unit, font) / unit;

    // 一行的高度（界面像素）：原版字体 8；更高的字体（系统字体）时跟着变高
    const probe = ctx.text.create({ text: 'A', size: unit, align: 'left', font });
    const lineH = Math.max(8, Math.ceil(probe.height / unit - 1e-6));

    const base = { color, bold: false, italic: false, underline: false, strikethrough: false };
    const sentences = linesOf(params.text, MAX_SENTENCES)
      .map((line) => ({ segments: parseFormatted(line, base), chars: charsOf(plainText(line)) }))
      .filter((s) => s.chars.length > 0);

    // 每句的每个前缀一个文字对象
    const prefixes: Prefix[][] = sentences.map((s) =>
      s.chars.map((_, i) => {
        const n = i + 1;
        const plain = s.chars.slice(0, n).join('');
        if (plain.trim() === '') return { text: null, width: n * space };
        const rich = richText(ctx, prefixSegments(s.segments, n), unit, font, true);
        gui.put(rich.object, 0, 0, 2);
        rich.object.visible = false;
        return { text: rich, width: rich.width / unit };
      }),
    );
    const fullWidth = prefixes.map((p) => p[p.length - 1]?.width ?? 0);
    // 所有句子用同一个缩小比例（字幕大小前后一致）
    const k = Math.min(1, ...fullWidth.map((w) => fitScale(w, gw)));
    for (const list of prefixes) for (const p of list) p.text?.object.scale.setScalar(k);

    const lh = lineH * k;
    const rows = stack ? sentences.length : 1;
    const blockH = rows * lh + Math.max(0, rows - 1) * LINE_GAP + 2 * PAD_Y;
    const top = blockTop(anchor, gh, blockH, margin);
    const cx = gw / 2;
    const lineMid = (row: number) => top + PAD_Y + row * (lh + LINE_GAP) + lh / 2;
    const lineLeft = (k2: number) => cx - (fullWidth[k2]! * k) / 2;
    const widest = Math.max(0, ...fullWidth) * k;

    const plan = typePlan(
      sentences.map((s) => s.chars.length),
      win.in.end,
      hold,
      num(params.charsPerSecond, 14),
    );

    // 光标：下划线是一个“_”字（同聊天输入栏）；竖线、方块用矩形
    const underscore = cursorStyle === 'underscore' && sentences.length > 0 ? ctx.text.create({ text: '_', size: unit, color, align: 'left', font }) : null;
    if (underscore) {
      underscore.object.scale.setScalar(k);
      gui.put(underscore.object, 0, 0, 2);
    }
    const PLATE = 0;
    const CURSOR = 1;
    const plates = gui.quads(2, null, 0);
    plates.hide(PLATE);
    plates.hide(CURSOR);
    const quadCursor = (cursorStyle === 'bar' || cursorStyle === 'block') && sentences.length > 0;

    if (typeof params.keySound === 'string' && sentences.length > 0) {
      const gain = num(params.keyVolume, 0.3);
      const rng = ctx.random('keySound');
      for (const at of sampleCues(keyTimes(sentences.map((s) => s.chars), plan).filter((at) => at < win.duration))) {
        // 每下的音高略有不同，听着不像同一个采样在重复
        ctx.audio.cue(params.keySound, at, { gain, rate: rng.range(0.9, 1.1) });
      }
    }

    return {
      duration: win.duration,
      cutTime: null,
      update(t: number) {
        const pIn = progress(t, win.in);
        const pOut = progress(t, win.out);
        // 退出：字先在前一半淡掉，底板随后从两边收回
        const textAlpha = 1 - Math.min(1, pOut * 2);
        const open = plateOpen(pIn, Math.min(1, Math.max(0, (pOut - 0.25) / 0.75)));

        for (const list of prefixes) for (const p of list) if (p.text) p.text.object.visible = false;
        if (underscore) underscore.object.visible = false;
        plates.hide(CURSOR);

        if (sentences.length === 0 || open <= 0) {
          plates.hide(PLATE);
          plates.commit();
          return;
        }

        const cur = currentSentence(t, plan);
        // 底板：累积时一开始就是整块的大小；替换时随句子的宽度过渡
        const inner = stack ? widest : plateWidth(t, plan.start[cur]!, (cur > 0 ? fullWidth[cur - 1]! : fullWidth[0]!) * k, fullWidth[cur]! * k);
        const w = (inner + 2 * PAD_X) * open;
        plates.rect(PLATE, cx - w / 2, top, w, blockH);
        plates.color(PLATE, '#000000', bgOpacity);

        const typing = t >= win.in.end && textAlpha > 0;
        let cursorX = 0;
        let cursorRow = 0;
        const first = stack ? 0 : cur;
        for (let s = first; s <= cur && typing; s++) {
          const row = stack ? s : 0;
          const n = s < cur ? sentences[s]!.chars.length : typedCount(t, plan.start[s]!, sentences[s]!.chars.length, plan.speed);
          const left = lineLeft(s);
          if (n > 0) {
            const p = prefixes[s]![n - 1]!;
            if (p.text) {
              p.text.object.visible = true;
              p.text.object.position.set(left * unit, -lineMid(row) * unit, 2);
              p.text.setOpacity(textAlpha);
            }
          }
          if (s === cur) {
            cursorX = left + (n > 0 ? prefixes[s]![n - 1]!.width * k : 0);
            cursorRow = row;
          }
        }

        if (typing && cursorOn(t - win.in.end)) {
          if (underscore) {
            underscore.object.visible = true;
            underscore.object.position.set(cursorX * unit, -lineMid(cursorRow) * unit, 2);
            underscore.setOpacity(textAlpha);
          } else if (quadCursor) {
            const cw = cursorStyle === 'bar' ? Math.max(0.5, k) : 5 * k;
            plates.rect(CURSOR, cursorX, lineMid(cursorRow) - lh / 2, cw, lh);
            plates.color(CURSOR, color, textAlpha * (cursorStyle === 'block' ? 0.85 : 1));
          }
        }
        plates.commit();
      },
      dispose() {
        plates.dispose();
      },
    };
  },
};

export default template;
