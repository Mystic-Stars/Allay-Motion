// 072 书页卡片 allay.builtin.written-book-card（docs/templates/written-book-card.md）。
// 进入：成书的阅读界面（BookViewScreen 的一页，192 × 192 个界面像素）弹出来，同时响翻书声。
// 停留：页眉是“第 1 页/共 N 页”，正文一个字一个字写出来（行宽 114、行高 9、每页 14 行，黑字不带阴影），最后一行下面是署名；
// 页数大于 1 时右下角有“下一页”按钮。退出：缩小一点、淡出。书页用 _lib/src/item-book.ts（和 024 book-flip 共用）。
// 只用公开的模板接口：THREE 和所有辅助函数都从 ctx 拿，只从 template-sdk 做类型导入（04-templates.md 4.9）。
import type { SetupContext, TemplateInstance, TemplateModule, TextObject } from '@allay/template-sdk';
import { fadeInOut } from '../../_lib/src/fade';
import { anchorTopLeft, fitScale, guiLayout, type Anchor } from '../../_lib/src/gui';
import { createGui, fontOf, num, rgbOf, str, type Quads } from '../../_lib/src/gui-kit';
import {
  BOOK_ATLAS,
  BOOK_INK,
  BOOK_OPAQUE,
  BOOK_SIZE,
  bookTexture,
  LEATHER_PLAIN,
  LINE_HEIGHT,
  LINES_PER_PAGE,
  PAGE_BUTTON_SIZE,
  PAGE_FORWARD,
  PAGE_LABEL_RIGHT,
  PAGE_LABEL_TOP,
  PAPER_PLAIN,
  TEXT_LEFT,
  TEXT_TOP,
  TEXT_WIDTH,
} from '../../_lib/src/item-book';
import { eased, overlayWindows } from '../../_lib/src/timing';
import { formatAuthor, formatPageLabel, lineReveal, popScale, wrapLines, writtenChars } from './layout';

const ANCHORS: readonly Anchor[] = ['topLeft', 'top', 'topRight', 'left', 'center', 'right', 'bottomLeft', 'bottom', 'bottomRight'];
/** 署名的颜色（深灰，凭记忆） */
const AUTHOR_COLOR = '#3F3F3F';

const template: TemplateModule = {
  async setup(ctx: SetupContext): Promise<TemplateInstance> {
    const { THREE, stage, scene, params } = ctx;
    const W = stage.width;
    const H = stage.height;
    const win = overlayWindows(stage.fps, num(params.inDuration, 0.35), num(params.hold, 4), num(params.outDuration, 0.3));
    const ease = ctx.ease.from(params.easing ?? 'backOut');
    const anchor = (ANCHORS as readonly string[]).includes(str(params.anchor, '')) ? (str(params.anchor, 'center') as Anchor) : 'center';
    const margin = num(params.margin, 40);
    const u = fitScale(stage, num(params.guiScale, 4), BOOK_SIZE, BOOK_SIZE, margin);
    const tl = anchorTopLeft(guiLayout(stage, u), anchor, BOOK_SIZE, BOOK_SIZE, margin / u);

    // 书的中心是弹出的轴心；界面坐标的原点（书页左上角）挂在它下面
    const pivot = new THREE.Object3D();
    pivot.position.set(-W / 2 + (tl.x + BOOK_SIZE / 2) * u, H / 2 - (tl.y + BOOK_SIZE / 2) * u, 0);
    scene.add(pivot);
    const gui = createGui(ctx, u);
    pivot.add(gui.root);
    gui.root.position.set((-BOOK_SIZE / 2) * u, (BOOK_SIZE / 2) * u, 0);

    // 书页：gui/book 左上 192 × 192；没有素材时皮面色的底加纸色的里子
    const quads: Quads[] = [];
    const texture = await bookTexture(ctx);
    if (texture) {
      const q = gui.quads(1, texture, 0);
      q.rect(0, 0, 0, BOOK_SIZE, BOOK_SIZE);
      q.region(0, [0, 0, BOOK_SIZE, BOOK_SIZE], BOOK_ATLAS);
      q.commit();
      quads.push(q);
    } else {
      const [x, y, w, h] = BOOK_OPAQUE;
      const q = gui.quads(2, null, 0);
      q.rect(0, x, y, w, h);
      q.color(0, LEATHER_PLAIN);
      q.rect(1, x + 5, y + 5, w - 12, h - 10);
      q.color(1, PAPER_PLAIN);
      q.commit();
      quads.push(q);
    }
    const tint = rgbOf(params.pageTint, '#FFFFFF');
    if (tint !== '#FFFFFF') for (const q of quads) for (let i = 0; i < (texture ? 1 : 2); i++) q.color(i, tint);
    for (const q of quads) q.commit();

    // 页数大于 1 时的“下一页”按钮：1.20.2 起是单张精灵，之前在 gui/book 的 (0, 192)（凭记忆）
    const pageCount = Math.max(1, Math.round(num(params.pageCount, 1)));
    const page = Math.min(pageCount, Math.max(1, Math.round(num(params.page, 1))));
    if (page < pageCount) {
      const sprite = await ctx.resources.texture('minecraft:gui/sprites/widget/page_forward', { optional: true });
      const [bw, bh] = PAGE_BUTTON_SIZE;
      if (sprite || texture) {
        const q = gui.quads(1, sprite ?? texture, 0.1);
        q.rect(0, PAGE_FORWARD[0], PAGE_FORWARD[1], bw, bh);
        if (sprite) q.uv(0, 0, 0, 1, 1);
        else q.region(0, [0, 192, bw, bh], BOOK_ATLAS);
        q.commit();
        quads.push(q);
      }
    }

    const ink = rgbOf(params.textColor, BOOK_INK);
    const texts: TextObject[] = [];
    // 页码：右边对齐到 148，黑字
    const label = formatPageLabel(str(params.pageLabel, 'Page %1$s of %2$s'), page, pageCount);
    if (label.trim() !== '') {
      const t = ctx.text.create({ text: label, size: u, color: ink, align: 'right', font: fontOf(params.labelFont) });
      gui.putText(t, PAGE_LABEL_RIGHT, PAGE_LABEL_TOP, 0.2);
      texts.push(t);
    }

    // 正文：按字的前进宽度折行（量一次每个不同的字），每行按前缀预建文字对象，update 里只切换显示哪一个
    const bodyFont = fontOf(params.textFont);
    const widthCache = new Map<string, number>();
    const charWidth = (ch: string): number => {
      let w = widthCache.get(ch);
      if (w === undefined) {
        // 空格量不出宽度（没有墨），拿“a a”减“aa”
        w = ch === ' ' ? ctx.text.create({ text: 'a a', size: 1, font: bodyFont }).width - ctx.text.create({ text: 'aa', size: 1, font: bodyFont }).width : ctx.text.create({ text: ch, size: 1, font: bodyFont }).width;
        widthCache.set(ch, w);
      }
      return w;
    };
    const author = str(params.author, '').trim();
    // 有署名时正文最多 13 行，最后一行留给署名
    const maxLines = author !== '' ? LINES_PER_PAGE - 1 : LINES_PER_PAGE;
    const lines = wrapLines(str(params.text, ''), TEXT_WIDTH, charWidth, maxLines);
    const lineChars = lines.map((l) => Array.from(l));
    const prefixes: TextObject[][] = lineChars.map((chars, i) =>
      chars.map((_, k) => {
        const t = ctx.text.create({ text: chars.slice(0, k + 1).join(''), size: u, color: ink, align: 'left', font: bodyFont });
        gui.putText(t, TEXT_LEFT, TEXT_TOP + i * LINE_HEIGHT, 0.2);
        t.object.visible = false;
        return t;
      }),
    );
    const total = lineChars.reduce((s, c) => s + c.length, 0);

    // 署名：写完正文之后出现在最后一行，右对齐到行尾
    let signature: TextObject | null = null;
    if (author !== '') {
      signature = ctx.text.create({ text: formatAuthor(str(params.authorFormat, 'by %1$s'), author), size: u, color: rgbOf(params.authorColor, AUTHOR_COLOR), align: 'right', font: fontOf(params.authorFont) });
      gui.putText(signature, TEXT_LEFT + TEXT_WIDTH, TEXT_TOP + (LINES_PER_PAGE - 1) * LINE_HEIGHT, 0.2);
      signature.object.visible = false;
    }

    // 音效：打开时翻书声
    ctx.audio.cue(typeof params.sound === 'string' ? params.sound : null, win.in.start, { gain: num(params.volume, 0.8) });

    const holdStart = win.in.end;
    const holdLength = win.out.start - win.in.end;
    const speed = num(params.writeSpeed, 30);
    const doneAt = holdStart + (total > 0 ? Math.min(total / Math.max(1e-6, speed), 0.85 * holdLength) : 0);

    return {
      duration: win.duration,
      cutTime: null,
      update(t: number) {
        const a = fadeInOut(t, win);
        const k = eased(t, win.in, ease);
        const o = eased(t, win.out, (x) => x);
        pivot.scale.setScalar(popScale(k, o));
        for (const q of quads) q.setOpacity(a);
        for (const x of texts) x.setOpacity(a);
        const reveal = lineReveal(
          lineChars.map((c) => c.length),
          writtenChars(t, holdStart, holdLength, total, speed),
        );
        prefixes.forEach((row, i) => {
          const n = reveal[i]!;
          row.forEach((obj, j) => {
            const on = j === n - 1;
            obj.object.visible = on;
            if (on) obj.setOpacity(a);
          });
        });
        if (signature) {
          const on = t >= doneAt && a > 0;
          signature.object.visible = on;
          if (on) signature.setOpacity(a * Math.min(1, (t - doneAt) / 0.25));
        }
      },
      dispose() {
        for (const q of quads) q.dispose();
      },
    };
  },
};

export default template;
