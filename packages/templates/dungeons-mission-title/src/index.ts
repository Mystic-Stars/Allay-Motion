// D003 关卡开场标题 allay.builtin.dungeons-mission-title（docs/templates/dungeons-mission-title.md）。标题：
// 上方居中白色粗像素字的任务名（带几乎全黑的硬投影），从略大处落定淡入；下面一行金色的副标题稍晚进来；
// 可选的装饰线从副标题两边长出去；停留后整体上浮淡出。
// 只用公开的模板接口；版式和动作在 layout.ts（纯函数）。
import type { SetupContext, TemplateInstance, TemplateModule, TextObject } from '@allay/template-sdk';
import { overlayWindows } from '../../_lib/src/timing';
import { bool, createGui, fontOf, num, rgbOf, str } from '../../_lib/src/gui-kit';
import {
  CENTER_X,
  diamondCoverage,
  ORN_DIAMOND,
  ORN_GAP,
  ORN_LEN,
  ORN_THICK,
  ornamentAt,
  SHADOW_COLOR,
  SHADOW_OFFSET,
  SUB_GAP,
  SUB_SIZE,
  TITLE_MAX_W,
  TITLE_SIZE,
  TITLE_Y,
  titleAt,
  titleBlock,
} from './layout';

const GOLD = '#F3CD4E';

const template: TemplateModule = {
  async setup(ctx: SetupContext): Promise<TemplateInstance> {
    const { stage, params, THREE } = ctx;
    const win = overlayWindows(stage.fps, num(params.inDuration, 0.6), num(params.hold, 2.6), num(params.outDuration, 0.6));
    const block = titleBlock(stage, str(params.position, 'top'), num(params.scale, 1));
    const k = block.k;
    const gui = createGui(ctx, k);
    gui.root.position.set(block.x(0), block.y(0), 0);
    const ts = Math.max(0.2, num(params.titleScale, 1));

    // 标题：投影一份（几乎全黑，往右下偏）、正文一份；放进一个组里一起缩放、上浮
    const titleGroup = new THREE.Object3D();
    gui.root.add(titleGroup);
    const titleFont = { ...fontOf(params.titleFont), shadow: false };
    const titleText = str(params.title, '');
    const mk = (color: string) => ctx.text.create({ text: titleText, size: TITLE_SIZE * ts * k, color, align: 'center', font: titleFont, maxWidth: TITLE_MAX_W * k });
    const body = mk(rgbOf(params.titleColor, '#FFFFFF'));
    const useShadow = bool(params.titleShadow, true);
    const shadow = useShadow ? mk(rgbOf(params.shadowColor, SHADOW_COLOR)) : null;
    const titleH = body.height / k;
    // 组的原点放在标题的中心，缩放绕中心
    const cy = TITLE_Y + titleH / 2;
    titleGroup.position.set(CENTER_X * k, -cy * k, 0);
    body.object.position.set(0, 0, 0.2);
    titleGroup.add(body.object);
    if (shadow) {
      const off = SHADOW_OFFSET * ts;
      shadow.object.position.set(off * k, -off * k, 0.1);
      titleGroup.add(shadow.object);
    }

    // 副标题和装饰线
    const subText = str(params.subtitle, '').trim();
    const subY = TITLE_Y + titleH + SUB_GAP * ts;
    let sub: TextObject | null = null;
    if (subText) {
      sub = ctx.text.create({ text: subText, size: SUB_SIZE * ts * k, color: rgbOf(params.subtitleColor, GOLD), align: 'center', font: fontOf(params.subtitleFont), maxWidth: TITLE_MAX_W * k });
      gui.putText(sub, CENTER_X, subY, 0.2);
    }
    const subH = sub ? sub.height / k : SUB_SIZE * 7 * ts;
    const subW = sub ? sub.width / k : 0;
    const ornament = bool(params.ornament, false);
    const ornColor = rgbOf(params.ornamentColor, GOLD);
    const dsize = 32;
    const dData = new Uint8Array(dsize * dsize * 4);
    for (let y = 0; y < dsize; y++) for (let x = 0; x < dsize; x++) dData.set([255, 255, 255, Math.round(diamondCoverage(x + 0.5, y + 0.5, dsize) * 255)], (y * dsize + x) * 4);
    const dTex = new THREE.DataTexture(dData, dsize, dsize, THREE.RGBAFormat, THREE.UnsignedByteType);
    dTex.colorSpace = THREE.SRGBColorSpace;
    dTex.magFilter = THREE.LinearFilter;
    dTex.minFilter = THREE.LinearFilter;
    dTex.generateMipmaps = false;
    dTex.needsUpdate = true;
    const lines = gui.quads(2, null, 0.1);
    const diamonds = gui.quads(2, dTex, 0.15);
    for (let i = 0; i < 2; i++) {
      lines.color(i, ornColor);
      diamonds.color(i, ornColor);
    }
    const ornY = subY + subH / 2;
    const half = subW / 2 + ORN_GAP * ts;
    const len = ORN_LEN * ts;

    if (typeof params.sound === 'string') ctx.audio.cue(params.sound, win.in.start, { gain: num(params.volume, 0.8) });

    const w = { inStart: win.in.start, inEnd: win.in.end, outStart: win.out.start, outEnd: win.out.end };
    const grow = 1 + Math.max(0, num(params.grow, 0.12));
    const rise = Math.max(0, num(params.riseDistance, 40));
    return {
      duration: win.duration,
      cutTime: null,
      update(t: number) {
        const s = titleAt(t, w, grow, rise);
        titleGroup.scale.setScalar(s.scale);
        titleGroup.position.y = -(cy - s.rise) * k;
        body.setOpacity(s.alpha);
        shadow?.setOpacity(s.alpha);
        const ss = titleAt(t, w, 1, rise, 0.15);
        if (sub) {
          sub.object.position.y = -(subY - ss.rise) * k - sub.height / 2;
          sub.setOpacity(ss.alpha);
        }
        const o = ornament ? ornamentAt(t, w.inStart, w.inEnd) : 0;
        if (o <= 0) {
          lines.hide(0);
          lines.hide(1);
          diamonds.hide(0);
          diamonds.hide(1);
        } else {
          const l = len * o;
          const y = ornY - ss.rise;
          lines.rect(0, CENTER_X - half - l, y - (ORN_THICK * ts) / 2, l, ORN_THICK * ts);
          lines.rect(1, CENTER_X + half, y - (ORN_THICK * ts) / 2, l, ORN_THICK * ts);
          const d = ORN_DIAMOND * ts;
          diamonds.rect(0, CENTER_X - half - l - d / 2, y - d / 2, d, d);
          diamonds.rect(1, CENTER_X + half + l - d / 2, y - d / 2, d, d);
        }
        lines.commit();
        diamonds.commit();
        lines.setOpacity(ss.alpha);
        diamonds.setOpacity(ss.alpha);
      },
      dispose() {
        lines.dispose();
        diamonds.dispose();
        dTex.dispose();
      },
    };
  },
};

export default template;
