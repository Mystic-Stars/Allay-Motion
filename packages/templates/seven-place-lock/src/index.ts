// C138 七位锁存屏 allay.builtin.seven-place-lock（docs/templates/seven-place-lock.md）。
// 绿色像素字的读数放在一个带边框的深色框里：进场时字符在原位逐个冒出来、框淡入并长到原宽；随后匀速计数到终值，
// 千位用逗号分隔、不补前导零，框宽跟着读数的字数变；停一会儿后淡出。节奏按参考片量出的包围盒定（见 layout.ts）。
// 只用公开的模板接口：THREE 和所有辅助函数都从 ctx 拿，只从 template-sdk 做类型导入（04-templates.md 4.9）。
import type { SetupContext, TemplateInstance, TemplateModule, TextObject } from '@allay/template-sdk';
import { anchorTopLeft, type Anchor } from '../../_lib/src/gui';
import { alphaOf, bool, fontOf, num, rgbOf, str } from '../../_lib/src/gui-kit';
import { softRectTexture } from '../../_lib/src/soft-texture';
import { overlayWindows } from '../../_lib/src/timing';
import { boxAt, charReveal, countWindow, formatValue, frameTime, ghostAt, ghostValue, MAX_CHARS, opacityAt, valueAt } from './layout';

type Three = SetupContext['THREE'];
type BasicMaterial = InstanceType<Three['MeshBasicMaterial']>;

const ANCHORS: readonly Anchor[] = ['topLeft', 'top', 'topRight', 'left', 'center', 'right', 'bottomLeft', 'bottom', 'bottomRight'];
/** 一个字体像素多少设计单位（字高 7 个字体像素 ≈ 175 设计单位，参考片字高约画高 17%） */
const FONT_PX = 25;
/** 框的内边距（设计单位） */
const PAD_X = 100;
const PAD_Y = 55;
/** 边框粗细：参考片约 4 像素 / 720 */
const BORDER = 6;

const template: TemplateModule = {
  async setup(ctx: SetupContext): Promise<TemplateInstance> {
    const { THREE, stage, scene, params } = ctx;
    const win = overlayWindows(stage.fps, num(params.inDuration, 0.3), num(params.hold, 2.067), num(params.outDuration, 0.13));
    const count = countWindow(win);
    const from = num(params.start, 670000);
    const to = num(params.end, 1000000);
    const separators = bool(params.separators, true);
    const ease = ctx.ease.from(params.easing ?? 'linear');
    const digitColor = rgbOf(params.digitColor, '#05FF30');
    const font = fontOf(params.digitFont);
    const size = FONT_PX * num(params.scale, 1);

    // 每个字符位一组字形（0–9 和逗号），按当前读数的字串取用；字宽从字形对象量，不假定等宽。
    // 参考片的字是常规粗细的游戏字体，每个像素下面有一条往正下方错开约半个字体像素的深绿“底影”（不是游戏那种右下的阴影）：
    // 每个字形画两份，底影在后
    const glyphs = '0123456789,';
    const dropColor = rgbOf(params.dropColor, '#009017');
    const drop = num(params.drop, 0.55) * size;
    type Glyph = { holder: InstanceType<Three['Object3D']>; main: TextObject; under: TextObject | null };
    const root = new THREE.Object3D();
    scene.add(root);
    const textLayer = new THREE.Object3D();
    textLayer.position.z = 0.2;
    root.add(textLayer);
    const makeSlots = (): Glyph[][] => {
      const out: Glyph[][] = [];
      for (let i = 0; i < MAX_CHARS; i++) {
        const row: Glyph[] = [];
        for (const g of glyphs) {
          const holder = new THREE.Object3D();
          holder.visible = false;
          textLayer.add(holder);
          let under: TextObject | null = null;
          if (drop > 0) {
            under = ctx.text.create({ text: g, size, color: dropColor, align: 'left', font });
            under.object.position.set(0, -drop, 0);
            holder.add(under.object);
          }
          const main = ctx.text.create({ text: g, size, color: digitColor, align: 'left', font });
          main.object.position.z = 0.05;
          holder.add(main.object);
          row.push({ holder, main, under });
        }
        out.push(row);
      }
      return out;
    };
    const slots = makeSlots();
    // 到达终值那一帧叠在上面的旧读数（参考片有一帧新旧重叠）
    const ghostSlots = makeSlots();
    const glyphWidth = (ch: string) => slots[0]![glyphs.indexOf(ch)]!.main.width;
    const glyphH = slots[0]![0]!.main.height;
    const textHeight = glyphH + drop;
    const widthOf = (s: string) => {
      let w = 0;
      for (const ch of s) w += glyphWidth(ch);
      return w;
    };

    // 框：边框（外）+ 底（内，半透明）
    const plane = new THREE.PlaneGeometry(1, 1);
    const mats: BasicMaterial[] = [];
    const mat = (hex: string, opacity: number) => {
      const m = new THREE.MeshBasicMaterial({ color: new THREE.Color(hex), transparent: true, opacity, depthWrite: false });
      mats.push(m);
      return m;
    };
    const borderMat = mat(rgbOf(params.borderColor, '#12AC28'), 1);
    const fillAlpha = alphaOf(params.panelColor ?? '#042004E6');
    const fillMat = mat(rgbOf(params.panelColor, '#042004'), fillAlpha);
    // 边框是四条边（不是整块），半透明的底下面不会透出边框色
    const edges = [0, 1, 2, 3].map(() => {
      const m = new THREE.Mesh(plane, borderMat);
      root.add(m);
      return m;
    });
    const fill = new THREE.Mesh(plane, fillMat);
    fill.position.z = 0.1;
    root.add(fill);
    // 框外一圈很淡的辉光（参考片的边框和字都带一点发光）：程序生成的柔光贴图，染成边框色
    const glowTex = softRectTexture(ctx, 0.62, true);
    const glowMat = new THREE.MeshBasicMaterial({ map: glowTex, color: new THREE.Color(rgbOf(params.borderColor, '#12AC28')), transparent: true, depthWrite: false });
    mats.push(glowMat);
    const glow = new THREE.Mesh(plane, glowMat);
    glow.position.z = -0.1;
    root.add(glow);
    const glowStrength = num(params.glow, 0);

    // 停靠：按终值和初值里更宽的那个读数排；放不下时整体缩小
    const widest = Math.max(widthOf(formatValue(from, separators)), widthOf(formatValue(to, separators)));
    const boxH = textHeight + 2 * PAD_Y;
    const margin = num(params.margin, 48);
    const k = Math.min(1, (stage.width - 2 * margin) / (widest + 2 * PAD_X), (stage.height - 2 * margin) / boxH);
    root.scale.setScalar(k);
    const anchorName = str(params.anchor, 'center');
    const anchor: Anchor = (ANCHORS as readonly string[]).includes(anchorName) ? (anchorName as Anchor) : 'center';
    const tl = anchorTopLeft({ width: stage.width, height: stage.height }, anchor, (widest + 2 * PAD_X) * k, boxH * k, margin);
    const cx = tl.x + ((widest + 2 * PAD_X) * k) / 2 - stage.width / 2;
    const cy = stage.height / 2 - (tl.y + (boxH * k) / 2);

    // 音效：读数到达终值时一次
    if (typeof params.sound === 'string') ctx.audio.cue(params.sound, count.end, { gain: num(params.volume, 0.4) });

    return {
      duration: win.duration,
      cutTime: null,
      update(t: number) {
        const op = opacityAt(t, win);
        const box = boxAt(t, win);
        root.visible = op > 0 || box.opacity > 0;
        if (!root.visible) return;
        // 读数按帧取整：一帧里的运动模糊子帧都取同一个数，每帧是一个清楚的读数（不叠影）
        const ft = frameTime(t, stage.fps);
        const s = formatValue(valueAt(ft, count, from, to, ease), separators);
        // 字符排在终点的位置上（整串居中），打字时只是还没冒出来；冒出来时从左上角长大
        const place = (set: Glyph[][], str: string, opacity: number, reveal: boolean, left?: number) => {
          const fullW = widthOf(str);
          let x = left ?? -fullW / 2;
          for (let i = 0; i < MAX_CHARS; i++) {
            const row = set[i]!;
            const ch = i < str.length ? str[i]! : '';
            const r = ch === '' || opacity <= 0 ? 0 : reveal ? charReveal(t, win, i) : 1;
            for (let g = 0; g < glyphs.length; g++) {
              const obj = row[g]!;
              const on = r > 0 && glyphs[g] === ch;
              obj.holder.visible = on;
              if (!on) continue;
              obj.holder.scale.setScalar(r);
              // 字和底影合起来上下居中；缩小时顶边对齐
              obj.holder.position.set(x, drop / 2 + (glyphH / 2) * (1 - r), 0);
              obj.main.setOpacity(opacity);
              obj.under?.setOpacity(opacity);
            }
            if (ch !== '') x += glyphWidth(ch);
          }
          return fullW;
        };
        const fullW = place(slots, s, op, true);
        const g = ghostAt(t, count, stage.fps);
        place(ghostSlots, g > 0 ? formatValue(ghostValue(ft, count, from, to, ease, stage.fps), separators) : '', op * g, false, -fullW / 2);
        const boxW = (fullW + 2 * PAD_X) * box.width;
        edges[0]!.scale.set(boxW, BORDER, 1);
        edges[0]!.position.set(0, boxH / 2 - BORDER / 2, 0);
        edges[1]!.scale.set(boxW, BORDER, 1);
        edges[1]!.position.set(0, -boxH / 2 + BORDER / 2, 0);
        edges[2]!.scale.set(BORDER, boxH, 1);
        edges[2]!.position.set(-boxW / 2 + BORDER / 2, 0, 0);
        edges[3]!.scale.set(BORDER, boxH, 1);
        edges[3]!.position.set(boxW / 2 - BORDER / 2, 0, 0);
        fill.scale.set(Math.max(1e-3, boxW - 2 * BORDER), boxH - 2 * BORDER, 1);
        // 柔光贴图中间 62% 实心：放大到框的 1/0.62 倍，实心区刚好落在框下面
        glow.scale.set(boxW / 0.62, boxH / 0.62, 1);
        glowMat.opacity = box.opacity * glowStrength;
        glow.visible = glowStrength > 0;
        borderMat.opacity = box.opacity;
        fillMat.opacity = box.opacity * fillAlpha;
        root.position.set(cx, cy, 0);
      },
      dispose() {
        plane.dispose();
        glowTex.dispose();
        for (const m of mats) m.dispose();
      },
    };
  },
};

export default template;
