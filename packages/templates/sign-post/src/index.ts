// 069 告示牌 allay.builtin.sign-post（docs/templates/sign-post.md）。叠加层：立式告示牌从画面下沿插上来、晃一下站稳，
// 或者悬挂式告示牌挂着链子从上沿垂下来、像钟摆一样摆几下；牌上四行字（可以逐字打出、可以是发光的字）。
// 正面视图：牌面、木棍、链子是告示牌贴图里正面的那几块；一个贴图像素 = scale 个设计单位。数值在 layout.ts。
import type { SetupContext, TemplateInstance, TemplateModule, TextObject } from '@allay/template-sdk';
import { overlayWindows, progress } from '../../_lib/src/timing';
import { bool, createGui, firstTexture, fontOf, num, str } from '../../_lib/src/gui-kit';
import {
  cubicIn,
  cubicOut,
  DYE_TEXT,
  fitTexel,
  HANGING,
  LINES,
  lineTop,
  MOVE_SHARE,
  SIGN_TEX_H,
  SIGN_TEX_W,
  signColors,
  STANDING,
  typedCounts,
  typingSpeed,
  WOOD_COLORS,
  wobble,
  type Region,
} from './layout';

/** 逐字打出时默认每秒几个字 */
const CPS = 14;

const template: TemplateModule = {
  async setup(ctx: SetupContext): Promise<TemplateInstance> {
    const { stage, params } = ctx;
    const win = overlayWindows(stage.fps, num(params.inDuration, 0.8), num(params.hold, 3), num(params.outDuration, 0.6));
    const hanging = bool(params.hanging, false);
    const wood = typeof params.wood === 'string' && params.wood in WOOD_COLORS ? params.wood : 'oak';
    const dye = typeof params.dye === 'string' && params.dye in DYE_TEXT ? params.dye : 'black';
    const glowing = bool(params.glowing, false);
    const spec = hanging ? HANGING : STANDING;
    const margin = Math.max(0, num(params.margin, 80));

    // 整块的大小（贴图像素）：立式是牌面加下面的木棍；悬挂式是牌面加上面到画面上沿的链子（链子长度另算）
    const signW = spec.board[2];
    const signH = hanging ? HANGING.board[3] + 12 : STANDING.board[3] + STANDING.stick[3];
    const P = fitTexel(stage, Math.max(1, num(params.scale, 24)), signW, signH, margin);
    const gui = createGui(ctx, P);

    // 横向位置
    const side = params.position === 'left' ? -1 : params.position === 'right' ? 1 : 0;
    const restX = side * (stage.width / 2 - margin - (signW * P) / 2);

    // 贴图：新路径没有时（旧版本没有这个木种、没有原版素材）画纯色
    const texId = hanging ? `minecraft:entity/signs/hanging/${wood}` : `minecraft:entity/signs/${wood}`;
    const tex = (await firstTexture(ctx, [texId]))?.texture ?? null;
    const [boardColor, stickColor] = WOOD_COLORS[wood]!;

    // 枢轴：立式在木棍底端（画面下沿），悬挂式在画面上沿（链子的顶端）。gui 坐标 y 向下，原点在枢轴
    const quadCount = hanging ? 1 + 2 * 16 : 2;
    const q = gui.quads(quadCount, tex, 0);
    const put = (i: number, region: Region, gx: number, gy: number, gw = region[2], gh = region[3], fill = boardColor) => {
      q.rect(i, gx, gy, gw, gh);
      if (tex) q.uv(i, region[0] / SIGN_TEX_W, region[1] / SIGN_TEX_H, (region[0] + region[2]) / SIGN_TEX_W, (region[1] + region[3]) / SIGN_TEX_H);
      else q.color(i, fill);
    };
    let boardTop: number;
    if (hanging) {
      // 链子：牌面上沿离画面上沿约画面高度的 12%（至少 6 个贴图像素），链子按 6 个贴图像素一节往上铺到画面外
      const chainLen = Math.max(6, Math.round((stage.height * 0.12) / P));
      boardTop = chainLen;
      put(0, HANGING.board, -HANGING.board[2] / 2, boardTop);
      const links = Math.min(16, Math.ceil(chainLen / 6) + 1);
      for (let k = 0; k < 16; k++) {
        for (let s = 0; s < 2; s++) {
          const i = 1 + k * 2 + s;
          if (k >= links) {
            q.hide(i);
            continue;
          }
          const cx = (s === 0 ? -1 : 1) * HANGING.chainX;
          put(i, HANGING.chain, cx - 1.5, boardTop - 6 * (k + 1), 3, 6, stickColor);
        }
      }
    } else {
      boardTop = -(STANDING.board[3] + STANDING.stick[3]);
      put(0, STANDING.board, -STANDING.board[2] / 2, boardTop);
      put(1, STANDING.stick, -STANDING.stick[2] / 2, -STANDING.stick[3], STANDING.stick[2], STANDING.stick[3], stickColor);
    }
    q.commit();

    // 文字：四行，每行居中、上边按游戏的行距；一行超过最大宽度时这一行缩小（游戏里打不进去）
    const fontSize = P / spec.fontPerTexel;
    const colors = signColors(dye, glowing);
    const font = { ...fontOf(params.font), shadow: false, ...(glowing ? { outline: colors.outline } : {}) };
    const raw = str(params.lines, '').split('\n').slice(0, LINES);
    const boardMid = boardTop + spec.board[3] / 2;
    const rows: { prefixes: TextObject[]; length: number }[] = [];
    const typed = params.reveal !== 'instant';
    for (let i = 0; i < LINES; i++) {
      const chars = Array.from((raw[i] ?? '').replace(/\s+$/, ''));
      const full = chars.join('');
      const prefixes: TextObject[] = [];
      if (full.trim() !== '') {
        const make = (s: string) => ctx.text.create({ text: s, size: fontSize, color: colors.text, align: 'center', font });
        const whole = make(full);
        const k = Math.min(1, (spec.maxLineWidth * fontSize) / Math.max(1e-6, whole.width));
        const gy = boardMid + lineTop(i, spec.lineHeight) / spec.fontPerTexel;
        // 逐字打出：每个前缀一段文字，同一时刻只显示一段（游戏的编辑界面里文字也是居中、边打边重新居中）
        const list = typed ? chars.map((_, n) => (n === chars.length - 1 ? whole : make(chars.slice(0, n + 1).join('')))) : [whole];
        for (const t of list) {
          t.object.scale.setScalar(k);
          gui.putText(t, 0, gy, 1);
          t.object.visible = false;
          prefixes.push(t);
        }
      }
      rows.push({ prefixes, length: typed ? prefixes.length : prefixes.length > 0 ? 1 : 0 });
    }

    // 时间：进入阶段的前 70% 移到位（落定），之后晃；文字在落定后开始打，停留阶段结束前打完
    const landAt = win.in.start + (win.in.end - win.in.start) * MOVE_SHARE;
    const moveWin = { start: win.in.start, end: landAt };
    const typeStart = landAt + 0.15;
    const total = rows.reduce((a, r) => a + r.length, 0);
    const cps = typingSpeed(total, typeStart, win.out.start - 0.2, Math.max(1, num(params.typingSpeed, CPS)));

    // 进出的位移：立式从画面下沿以下整块升上来；悬挂式从画面上沿以上整块垂下来
    const travel = (hanging ? boardTop + HANGING.board[3] : -boardTop) * P + 40;
    const pivotY = hanging ? stage.height / 2 + 2 : -stage.height / 2 - 2;
    const amp = (hanging ? 7 : 4) * (Math.PI / 180);
    const freq = hanging ? 0.9 : 2.2;
    const damping = hanging ? 1.1 : 3.2;
    // 立式退出时往画面中间歪着沉下去（逆时针为正：右边的往左歪，居中时也往左）
    const lean = hanging ? 0 : side === 0 ? 1 : side;

    if (typeof params.sound === 'string') {
      const toBlocks = 8 / (stage.width / 2);
      ctx.audio.cue(params.sound, landAt, { gain: num(params.volume, 0.8), position: { x: restX * toBlocks, y: 0, z: -6 } });
    }

    return {
      duration: win.duration,
      cutTime: null,
      update(t: number) {
        const pin = cubicOut(progress(t, moveWin));
        const pout = cubicIn(progress(t, win.out));
        gui.root.visible = pin > 0 && pout < 1;
        // 立式：升上来（+y）；悬挂式：垂下来（−y）。退出时反方向收回去
        const dir = hanging ? 1 : -1;
        const offset = dir * travel * (1 - pin + pout);
        // 晃动：落定后阻尼摆动；退出时随位移一起带一点反向的倾斜
        const tilt = wobble(t - landAt, amp, freq, damping) + lean * pout * 0.12;
        gui.root.position.set(restX, pivotY + offset, 0);
        gui.root.rotation.z = tilt;
        const counts = typed ? typedCounts(t, typeStart, cps, rows.map((r) => r.length)) : rows.map((r) => (t > landAt ? r.length : 0));
        rows.forEach((r, i) => {
          const n = counts[i] ?? 0;
          r.prefixes.forEach((p, k) => (p.object.visible = typed ? k === n - 1 : n > 0));
        });
      },
      dispose() {
        q.dispose();
      },
    };
  },
};

export default template;
