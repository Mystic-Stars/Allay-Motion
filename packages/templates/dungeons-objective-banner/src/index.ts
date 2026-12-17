// D004 目标提示 allay.builtin.dungeons-objective-banner（docs/templates/dungeons-objective-banner.md）。叠加层：
// 右上角白色粗像素字的当前目标、下面一行金色的任务名；目标一条接一条：从右边滑进来，完成时变金、亮一下，再往右滑走，换下一条。
// 可以再滑进一块“新事件”面板（暗底、左白字、右灰字、金色六边形）。
// 只用公开的模板接口；版式和时刻在 layout.ts（纯函数）。
import type { SetupContext, TemplateInstance, TemplateModule, TextObject } from '@allay/template-sdk';
import { overlayWindows } from '../../_lib/src/timing';
import { fadeInOut } from '../../_lib/src/fade';
import { sampleCues } from '../../_lib/src/cues';
import { bool, createGui, fontOf, linesOf, num, rgbOf, str } from '../../_lib/src/gui-kit';
import { glowTexture } from '../../_lib/src/dungeons/glow';
import {
  alignOf,
  bannerBlock,
  HEX,
  hexOutline,
  lineAt,
  objectiveTimes,
  PANEL,
  PANEL_LABEL_X,
  PANEL_NAME_RIGHT,
  PANEL_TEXT_SIZE,
  panelAt,
  SUB_DELAY,
  SUB_SIZE,
  SUB_Y,
  TITLE_SIZE,
  TITLE_Y,
} from './layout';

/** 截图取的颜色：任务名和六边形的金、面板右边的灰字 */
const GOLD = '#FDD248';

const template: TemplateModule = {
  async setup(ctx: SetupContext): Promise<TemplateInstance> {
    const { stage, params, THREE } = ctx;
    const win = overlayWindows(stage.fps, num(params.inDuration, 0.35), num(params.hold, 6), num(params.outDuration, 0.4));
    const position = str(params.position, 'game');
    const block = bannerBlock(stage, position, num(params.scale, 1.6));
    const al = alignOf(position);
    // 打包成 JS 后 alignOf 的返回值会被推成 string：align 在 create 的参数里直接用字面量写，复制出去的模板做 checkJs 才过
    const px = al.panelX;
    const k = block.k;
    const gui = createGui(ctx, k);
    gui.root.position.set(block.x(0), block.y(0), 0);

    const lines = linesOf(params.objectives, 6);
    if (lines.length === 0) lines.push(' ');
    const titleFont = fontOf(params.titleFont);
    const color = rgbOf(params.titleColor, '#FFFFFF');
    const done = rgbOf(params.doneColor, GOLD);
    const { list, squeeze } = objectiveTimes(lines.length, win.in.start, win.out.start, bool(params.completeLast, true));

    // 每条目标两份：本色和完成色，update 里交叉淡；后面垫一块柔光做完成时的一闪
    const glow = glowTexture(ctx, 64, 0.3);
    const flashes = gui.quads(lines.length, glow, 0);
    const rows = lines.map((text) => {
      const make = (c: string) => {
        const t = ctx.text.create({ text, size: TITLE_SIZE * k, color: c, align: al.align === 'left' ? 'left' : al.align === 'center' ? 'center' : 'right', font: titleFont });
        gui.putText(t, al.x, TITLE_Y, 0.2);
        t.setOpacity(0);
        return t;
      };
      return { base: make(color), gold: make(done) };
    });

    const missionText = str(params.mission, '').trim();
    let sub: TextObject | null = null;
    if (missionText) {
      sub = ctx.text.create({ text: missionText, size: SUB_SIZE * k, color: rgbOf(params.missionColor, GOLD), align: al.align === 'left' ? 'left' : al.align === 'center' ? 'center' : 'right', font: fontOf(params.missionFont) });
      gui.putText(sub, al.x, SUB_Y, 0.2);
      sub.setOpacity(0);
    }

    // 事件面板：暗底、左标签、右名字、六边形（setup 里画一张描边贴图）
    const event = bool(params.event, true);
    const eventAt = event ? win.in.start + Math.max(0, num(params.eventAt, 0.8)) : null;
    const panelRoot = new THREE.Object3D();
    gui.root.add(panelRoot);
    const putIn = (obj: TextObject['object'], gx: number, gy: number, z: number) => {
      obj.position.set(gx * k, -gy * k, z);
      panelRoot.add(obj);
    };
    const back = gui.quads(1, null, 0.05);
    panelRoot.add(back.object);
    back.rect(0, px, PANEL.y, PANEL.w, PANEL.h);
    back.color(0, '#000000', 0.62);
    back.commit();
    const hexTexSize = 64;
    const hexData = new Uint8Array(hexTexSize * hexTexSize * 4);
    for (let y = 0; y < hexTexSize; y++)
      for (let x = 0; x < hexTexSize; x++) {
        const a = hexOutline(x + 0.5, y + 0.5, hexTexSize, hexTexSize, 7);
        hexData.set([255, 255, 255, Math.round(a * 255)], (y * hexTexSize + x) * 4);
      }
    const hexTex = new THREE.DataTexture(hexData, hexTexSize, hexTexSize, THREE.RGBAFormat, THREE.UnsignedByteType);
    hexTex.colorSpace = THREE.SRGBColorSpace;
    hexTex.magFilter = THREE.LinearFilter;
    hexTex.minFilter = THREE.LinearFilter;
    hexTex.generateMipmaps = false;
    hexTex.needsUpdate = true;
    const hex = gui.quads(1, hexTex, 0.15);
    panelRoot.add(hex.object);
    hex.rect(0, px + PANEL.w - HEX.right - HEX.w, PANEL.y + (PANEL.h - HEX.h) / 2, HEX.w, HEX.h);
    hex.color(0, rgbOf(params.eventColor, GOLD));
    hex.commit();
    const panelFont = fontOf(params.eventFont);
    const label = ctx.text.create({ text: str(params.eventLabel, ''), size: PANEL_TEXT_SIZE * k, color: '#FFFFFF', align: 'left', font: { ...panelFont, bold: true } });
    putIn(label.object, px + PANEL_LABEL_X, PANEL.y + PANEL.h / 2, 0.2);
    const name = ctx.text.create({ text: str(params.eventName, ''), size: PANEL_TEXT_SIZE * k, color: '#9C9C9C', align: 'right', font: panelFont });
    putIn(name.object, px + PANEL.w - PANEL_NAME_RIGHT, PANEL.y + PANEL.h / 2, 0.2);
    panelRoot.visible = event;

    const gain = num(params.volume, 0.7);
    const newSound = typeof params.newSound === 'string' ? params.newSound : null;
    const doneSound = typeof params.completeSound === 'string' ? params.completeSound : null;
    if (newSound) for (const at of sampleCues([...list.map((o) => o.enter), ...(eventAt !== null ? [eventAt] : [])].sort((a, b) => a - b))) ctx.audio.cue(newSound, at, { gain });
    if (doneSound) for (const at of sampleCues(list.flatMap((o) => (o.complete === null ? [] : [o.complete])))) ctx.audio.cue(doneSound, at, { gain });

    return {
      duration: win.duration,
      cutTime: null,
      update(t: number) {
        const a = fadeInOut(t, win);
        list.forEach((o, i) => {
          const s = lineAt(o, t, squeeze);
          const row = rows[i]!;
          for (const txt of [row.base, row.gold]) txt.object.position.x = (al.x + al.dir * s.dx) * k;
          row.base.setOpacity(a * s.alpha * (1 - s.gold));
          row.gold.setOpacity(a * s.alpha * s.gold);
          if (s.flash <= 0 || s.alpha <= 0) flashes.hide(i);
          else {
            const w = row.base.width / k + 80;
            const f = al.align === 'left' ? 0 : al.align === 'center' ? 0.5 : 1;
            flashes.rect(i, al.x + al.dir * s.dx - f * (w - 80) - 40, TITLE_Y - 30, w, 82);
            flashes.color(i, done, 0.55 * s.flash * s.alpha);
          }
        });
        flashes.commit();
        flashes.setOpacity(a);
        if (sub) {
          // 任务名跟着第一条进来，留到最后
          const s = lineAt({ enter: list[0]!.enter, complete: null, leave: null }, t, squeeze, SUB_DELAY);
          sub.object.position.x = (al.x + al.dir * s.dx) * k;
          sub.setOpacity(a * s.alpha);
        }
        const p = panelAt(eventAt, t);
        panelRoot.position.x = al.dir * p.dx * k;
        const pa = a * p.alpha;
        back.setOpacity(pa);
        hex.setOpacity(pa);
        label.setOpacity(pa);
        name.setOpacity(pa);
      },
      dispose() {
        for (const q of [flashes, back, hex]) q.dispose();
        glow.dispose();
        hexTex.dispose();
      },
    };
  },
};

export default template;
