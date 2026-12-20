import type { FontStyle, SetupContext, TemplateModule } from '@allay/template-sdk';
import { fontOf, num, rgbOf, str, textAtScale } from '../../_lib/src/gui-kit';
import { refDurations, refFrameAt, timeAtRef } from '../../_lib/src/ref-track';
import { overlayWindows } from '../../_lib/src/timing';
import { capitalSpacing, exitStretch, glyphAt, heading, rowAt, SEG, starts } from './layout';

// 字形按 640 × 360 排版，轨迹里的位移按 1920 × 1080 记录。
const UNIT = 3;

// 同一字号下，资源包大写字和内嵌兜底字的墨高不同。按实际墨迹把两行对齐到测得的 59 / 47 设计单位。
function capMetrics(ctx: SetupContext, font: FontStyle, second: boolean) {
  const ink = ctx.text.rasterize({ text: 'H', font, size: 1, cells: 2 });
  const first = ink.data.indexOf(1);
  const last = ink.data.lastIndexOf(1);
  const top = first < 0 ? 0 : Math.floor(first / ink.width);
  const bottom = last < 0 ? 14 : Math.floor(last / ink.width) + 1;
  const height = Math.max(4, (bottom - top) / 2);
  const sy = (second ? 47 : 59) / (UNIT * height);
  return {
    sx: sy * (second ? 0.84 : 0.88), sy,
    baseline: first < 0 ? 0 : (top + bottom - ink.height) * sy / 4,
  };
}

const template: TemplateModule = {
  async setup(ctx) {
    const { scene, stage, params, THREE } = ctx;
    const d = refDurations(SEG);
    const win = overlayWindows(stage.fps, num(params.inDuration, d.inDuration), num(params.hold, d.hold), num(params.outDuration, d.outDuration));
    const action = str(params.action, '').trim();
    const prefix = heading(str(params.prefix, ''), action, params.colon === true);
    const step = num(params.charStep, 0.03);
    const root = new THREE.Group();
    root.position.set(-stage.width * 0.447, stage.height * (0.5 - 91.5 / 1080), 0);
    scene.add(root);
    const scale = UNIT * num(params.scale, 1);
    const wrap = Math.max(190, stage.width * 0.81 / scale);
    let width = 1, y = 0;
    const rows = [prefix, action].map((line, index) => {
      const second = index === 1;
      const font = fontOf(second ? params.actionFont : params.font);
      const color = second ? rgbOf(params.actionInk, '#F7D95E') : rgbOf(params.ink, '#FFFFFF');
      const { sx, sy, baseline } = capMetrics(ctx, font, second);
      const display = font.bold && font.family === 'embedded:default';
      const offset = second && prefix ? 28 : 0;
      let x = 0;
      const letters = starts(line, step, second).flatMap(({ text, start }) => {
        const spacing = display ? capitalSpacing(text, second) : null;
        if (!text.trim()) {
          if (text.includes('\n')) { x = 0; y -= 28; }
          else x += spacing?.advance ?? 4 * sx;
          return [];
        }
        const glyph = textAtScale(ctx, { text, size: 1, font, align: 'left', color }, scale * sy);
        const advance = spacing?.advance ?? glyph.width * sx;
        // 默认位图字形的前进宽度包含一个空格像素，横向拟合时只拉伸有墨迹的部分。
        const stretch = spacing ? spacing.ink / Math.max(1, glyph.width - 1) : sx;
        if (x && x + advance > wrap) { x = 0; y -= 28; }
        const letter = { object: glyph.object, x, y: y - offset, start, stretch };
        root.add(glyph.object);
        x += advance;
        width = Math.max(width, x);
        return [letter];
      });
      return { second, sy, baseline, letters };
    }).filter(({ letters }) => letters.length > 0);
    root.scale.setScalar(Math.min(scale, stage.width * 0.82 / width, stage.height * 0.8 / (60 - y)));
    if (typeof params.sound === 'string') {
      const peaks = [...(prefix ? [11, 328] : []), ...(action ? [19, 318] : [])];
      for (const f of peaks.sort((a, b) => a - b)) {
        ctx.audio.cue(params.sound, timeAtRef(f, win, SEG), { gain: num(params.volume, 0.3) * (f > 300 ? 0.67 : 1) });
      }
    }
    return {
      duration: win.duration, cutTime: null,
      update(t) {
        // 拍点按输出帧保持。180° 快门的子帧跨度为 ±0.25 帧，只在收束时沿水平方向采样。
        const sample = t * stage.fps;
        const frame = Math.round(sample);
        const f = refFrameAt(frame / stage.fps, win, SEG);
        root.visible = t > win.in.start && t < win.out.end;
        for (const { second, sy, baseline, letters } of rows) {
          const row = rowAt(f, second);
          const scaleX = exitStretch(row.scaleX, row.blur, params.motionBlur === false ? 0 : sample - frame);
          const shift = row.shift / UNIT;
          for (const { object, x, y, start, stretch } of letters) {
            const pose = glyphAt(row, start);
            object.visible = pose.scaleY > 0;
            object.position.set(x * scaleX + shift, y + pose.lift / UNIT + baseline * pose.scaleY, 0);
            object.scale.set(stretch * scaleX, sy * pose.scaleY, 1);
          }
        }
      },
    };
  },
};
export default template;
