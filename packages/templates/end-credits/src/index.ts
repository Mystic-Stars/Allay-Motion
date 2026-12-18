// 035 片尾滚动 allay.builtin.end-credits（docs/templates/end-credits.md）。标题：压暗的平铺背景跟着慢慢往上走，多行文字从下往上滚，
// 章节标题居中、条目两栏，四周压暗角。默认不显示游戏标志。只用公开的模板接口；文字格式和滚动在 layout.ts。
import type { SetupContext, TemplateInstance, TemplateModule, TextObject } from '@allay/template-sdk';
import { fadeInOut } from '../../_lib/src/fade';
import { fitScale } from '../../_lib/src/gui';
import { bool, createGui, fontOf, num, str, type Quads } from '../../_lib/src/gui-kit';
import { overlayWindows } from '../../_lib/src/timing';
import { loadPanoramaFaces, panorama, type Panorama } from '../../_lib/src/ui-panorama';
import { linearDarkenAlpha, tiledRect, vignette, type Tiled, type Vignette } from '../../_lib/src/ui-screen';
import {
  BG_BRIGHTNESS,
  BG_SPEED,
  BG_TILE,
  contentHeight,
  COLUMN_W,
  HEADER_COLOR,
  lineTop,
  lineVisible,
  LOGO_H,
  LOGO_W,
  NAME_COLOR,
  PAIR_GAP,
  parseCredits,
  ROLE_COLOR,
  scrollAt,
  scrollSpeed,
  START_FRACTION,
} from './layout';

type Object3D = InstanceType<SetupContext['THREE']['Object3D']>;

/**
 * 图片的宽高比；读不到时取 fallback。用 in 收窄而不是类型断言：打包后的 JS 没有断言，checkJs 下 image 是 unknown
 */
function aspectOf(image: unknown, fallback: number): number {
  if (typeof image !== 'object' || image === null || !('width' in image) || !('height' in image)) return fallback;
  const { width, height } = image;
  return typeof width === 'number' && typeof height === 'number' && width > 0 && height > 0 ? width / height : fallback;
}

/** 背景颜色：亮度 96 / 255 的灰去乘贴图 */
const BG_TINT = '#606060';

const template: TemplateModule = {
  async setup(ctx: SetupContext): Promise<TemplateInstance> {
    const { stage, params, THREE } = ctx;
    const win = overlayWindows(stage.fps, num(params.inDuration, 0.8), num(params.hold, 12), num(params.outDuration, 0.8));
    const unit = fitScale(stage, Math.max(1, num(params.guiScale, 4)), COLUMN_W + 8, 60);
    const stageW = stage.width / unit;
    const stageH = stage.height / unit;

    // 背景（不缩放的一层）：黑底，上面是平铺的贴图或全景图
    const bg = createGui(ctx, unit);
    bg.root.position.set(-stage.width / 2, stage.height / 2, -3);
    const base = bg.quads(1, null, 0);
    base.rect(0, -1, -1, stageW + 2, stageH + 2);
    base.color(0, '#000000');
    base.commit();
    base.object.renderOrder = -4;
    const kind = str(params.background, 'dirt');
    let tiles: Tiled | null = null;
    let pano: Panorama | null = null;
    let panoDim: Quads | null = null;
    if (kind === 'panorama') {
      const faces = await loadPanoramaFaces(ctx);
      if (faces) {
        pano = panorama(ctx, faces, stage.width, stage.height, -2.5);
        // 前后次序写死：黑底 → 全景图 → 压暗层（同 z 附近的透明物体不靠距离排序）
        pano.object.renderOrder = -3;
        ctx.scene.add(pano.object);
        // 全景图压暗到和平铺背景差不多的亮度，文字才看得清
        panoDim = bg.quads(1, null, 1);
        panoDim.rect(0, -1, -1, stageW + 2, stageH + 2);
        panoDim.color(0, '#000000');
        panoDim.commit();
        panoDim.object.renderOrder = -2;
      }
    } else if (kind !== 'none') {
      const tex =
        kind === 'block'
          ? ((await ctx.resources.block(str(params.backgroundBlock, 'minecraft:stone'), { optional: true }))?.faceTexture('north') ?? null)
          : await ctx.resources.texture(kind === 'menu' ? 'minecraft:gui/menu_background' : 'minecraft:block/dirt', { optional: true });
      if (tex) tiles = tiledRect(ctx, bg, tex, 0, 0, stageW + 1, stageH + 1, BG_TILE, BG_TINT, 0.5);
      if (tiles) tiles.object.renderOrder = -3;
    }

    // 文字（可整体缩小的一层）
    const gui = createGui(ctx, unit);
    const font = fontOf(params.font);
    const lines = parseCredits(str(params.text, ''));
    const make = (text: string, color: string, align: 'left' | 'center' | 'right'): TextObject | null =>
      text === '' ? null : ctx.text.create({ text, size: unit, color, align, font: { ...font, shadow: font.shadow ?? true } });
    // 每一行：两栏的条目最多两段（左边灰、右边白），其余一段
    const rows: { top: number; parts: { text: TextObject; x: 'left' | 'right' | 'center' }[] }[] = [];

    // 标志区：自己的图片 → 游戏标志（开关）→ 没有
    const logoParam = str(params.logoImage, '');
    const logoTex = logoParam !== '' ? await ctx.resources.texture(logoParam, { optional: true }) : bool(params.showLogo, false) ? await ctx.resources.texture('minecraft:gui/title/minecraft', { optional: true }) : null;
    const hasLogo = logoTex !== null;
    let maxW = 0;
    for (const [i, line] of lines.entries()) {
      const parts: { text: TextObject; x: 'left' | 'right' | 'center' }[] = [];
      if (line.kind === 'pair') {
        const role = make(line.text, ROLE_COLOR, 'right');
        const name = make(line.name, NAME_COLOR, 'left');
        if (role) parts.push({ text: role, x: 'left' });
        if (name) parts.push({ text: name, x: 'right' });
        maxW = Math.max(maxW, 2 * (Math.max(role?.width ?? 0, name?.width ?? 0) / unit + PAIR_GAP));
      } else if (line.kind !== 'blank') {
        const t = make(line.text, line.kind === 'header' ? HEADER_COLOR : NAME_COLOR, 'center');
        if (t) parts.push({ text: t, x: 'center' });
        maxW = Math.max(maxW, (t?.width ?? 0) / unit);
      }
      if (parts.length > 0) rows.push({ top: lineTop(i, hasLogo), parts });
    }
    // 最宽的一行放不下时整体缩小
    const k = Math.min(1, (stageW - 8) / Math.max(1, maxW, LOGO_W));
    gui.root.scale.setScalar(k);
    gui.root.position.set(-stage.width / 2, stage.height / 2, 0);
    const guiW = stageW / k;
    const guiH = stageH / k;
    const cx = guiW / 2;

    // 滚动的一组：内容的上边从画面底下开始
    const scroller = new THREE.Object3D();
    // 名单的上边一开始在画面高度的 70% 处
    const startY = guiH * START_FRACTION;
    gui.put(scroller, 0, startY, 0);
    const place = (obj: Object3D, gx: number, gy: number) => {
      obj.position.set(gx * unit, -gy * unit, 1);
      scroller.add(obj);
    };
    // 两栏：左边（灰）右对齐到中线 − 4，右边（白）从中线 + 4 起；居中的行对到中线
    for (const row of rows) {
      for (const p of row.parts) place(p.text.object, p.x === 'left' ? cx - PAIR_GAP : p.x === 'right' ? cx + PAIR_GAP : cx, row.top + p.text.height / unit / 2);
    }
    let logo: { setOpacity(a: number): void; object: Object3D } | null = null;
    if (logoTex) {
      const custom = logoParam !== '';
      const aspect = custom ? aspectOf(logoTex.image, LOGO_W / LOGO_H) : LOGO_W / LOGO_H;
      const w = aspect > LOGO_W / LOGO_H ? LOGO_W : LOGO_H * aspect;
      if (custom) {
        const sprite = ctx.sprite.create(logoTex);
        sprite.setSize(w * unit, (w / aspect) * unit);
        place(sprite.object, cx, LOGO_H / 2);
        logo = sprite;
      } else {
        // 游戏标志：256 × 64 的图上取左上 256 × 44
        const q = gui.quads(1, logoTex, 0);
        q.rect(0, 0, 0, LOGO_W, LOGO_H);
        q.uv(0, 0, 0, 1, LOGO_H / 64);
        q.commit();
        gui.root.remove(q.object);
        q.object.position.set((cx - LOGO_W / 2) * unit, 0, 1);
        scroller.add(q.object);
        logo = q;
      }
    }

    // 暗角：游戏按贴图的亮度压暗四周（片尾用自己的那张，没有就用普通的暗角）
    const strength = Math.max(0, num(params.vignette, 1));
    const vigTex = strength > 0 ? ((await ctx.resources.texture('minecraft:misc/credits_vignette', { optional: true })) ?? (await ctx.resources.texture('minecraft:misc/vignette', { optional: true }))) : null;
    const vig: Vignette | null = vigTex ? vignette(ctx, bg, vigTex, stageW, stageH, 3 / unit, true) : null;
    if (vig) {
      // 暗角盖在文字上面
      bg.root.remove(vig.object);
      vig.object.position.set(0, 0, 5);
      ctx.scene.add(vig.object);
    }

    const total = contentHeight(lines.length, hasLogo);
    const speed = scrollSpeed(bool(params.fit, true), num(params.speed, 10), total, guiH, win.out.end - win.in.start);

    return {
      duration: win.duration,
      cutTime: null,
      update(t: number) {
        const a = fadeInOut(t, win);
        const s = scrollAt(t, win.in.start, speed);
        scroller.position.y = (-startY + s) * unit;
        // 只画看得见的行（绘制调用不随行数增长）
        for (const row of rows) {
          const on = lineVisible(startY + row.top - s, guiH);
          for (const p of row.parts) {
            p.text.object.visible = on;
            if (on) p.text.setOpacity(a);
          }
        }
        if (logo) {
          const top = startY - s;
          logo.object.visible = top < guiH && top + LOGO_H > 0;
          logo.setOpacity(a);
        }
        base.setOpacity(a);
        tiles?.setOffset(-s * BG_SPEED * k);
        tiles?.setOpacity(a);
        pano?.setYaw(-t * 2);
        pano?.setOpacity(a);
        // 压在自己的全景图上：在线性空间里混合，要压到 sRGB 上的 96/255 亮度，不透明度按 1 − (96/255)^2.2 算
        panoDim?.setOpacity(a * linearDarkenAlpha(1 - BG_BRIGHTNESS));
        vig?.setStrength(strength * a);
      },
      dispose() {
        base.dispose();
        tiles?.dispose();
        pano?.dispose();
        panoDim?.dispose();
        vig?.dispose();
      },
    };
  },
};

export default template;
