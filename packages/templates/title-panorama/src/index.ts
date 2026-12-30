// 036 主菜单 allay.builtin.title-panorama（docs/templates/title-panorama.md）。标题：全景图慢慢转，中间是自己的标题，
// 右上方斜着的黄色标语一胀一缩，下面一排按钮。默认不用游戏标志（开关 showLogo）。只用公开的模板接口；版式在 layout.ts。
import type { SetupContext, TemplateInstance, TemplateModule } from '@allay/template-sdk';
import { fitScale } from '../../_lib/src/gui';
import { videoPlane } from '../../_lib/src/channel-image';
import { bool, createGui, fontOf, num, str, type Quads } from '../../_lib/src/gui-kit';
import { eased, progress, overlayWindows } from '../../_lib/src/timing';
import { createButton, loadButtonSkin } from '../../_lib/src/ui-button';
import { loadPanoramaFaces, panorama, type Panorama } from '../../_lib/src/ui-panorama';
import {
  buttonBoxes,
  CORNER_Y_FROM_BOTTOM,
  EDITION_DX,
  EDITION_DY,
  EDITION_H,
  EDITION_UV,
  EDITION_W,
  introAlpha,
  LOGO_H,
  LOGO_UV_H,
  LOGO_W,
  LOGO_Y,
  neededSize,
  parseMenu,
  SPLASH_ANGLE,
  SPLASH_COLOR,
  SPLASH_DX,
  SPLASH_Y,
  splashScale,
} from './layout';

/**
 * 图片的宽高比；读不到时取 fallback。用 in 收窄而不是类型断言：打包后的 JS 没有断言，checkJs 下 image 是 unknown
 */
function aspectOf(image: unknown, fallback: number): number {
  if (typeof image !== 'object' || image === null || !('width' in image) || !('height' in image)) return fallback;
  const { width, height } = image;
  return typeof width === 'number' && typeof height === 'number' && width > 0 && height > 0 ? width / height : fallback;
}

/** 没有全景图时的底色 */
const PLAIN_BACKGROUND = '#202020';

const template: TemplateModule = {
  async setup(ctx: SetupContext): Promise<TemplateInstance> {
    const { stage, params, THREE } = ctx;
    const win = overlayWindows(stage.fps, num(params.inDuration, 2), num(params.hold, 4), num(params.outDuration, 1));
    const rows = parseMenu(str(params.buttons, ''));
    const need = neededSize(rows);
    const unit = fitScale(stage, Math.max(1, num(params.guiScale, 5)), need.width, need.height);
    const guiW = Math.floor(stage.width / unit);
    const guiH = Math.floor(stage.height / unit);
    const cx = Math.floor(guiW / 2);

    // 视频直接铺在界面背后，不走全景的立方体投影。没有视频时保留原版全景和纯色回退。
    const video = params.video ? await ctx.resources.video(params.video) : null;
    const recording = video && videoPlane(ctx, video, stage.width, stage.height);
    const faces = recording ? null : await loadPanoramaFaces(ctx);
    let pano: Panorama | null = null;
    let plainBg: Quads | null = null;
    const bgGui = createGui(ctx, unit);
    bgGui.root.position.set(-stage.width / 2, stage.height / 2, -2);
    if (recording) {
      recording.object.position.z = -2;
      recording.object.renderOrder = -2;
      ctx.scene.add(recording.object);
    } else if (faces) {
      pano = panorama(ctx, faces, stage.width, stage.height, -2);
      pano.object.renderOrder = -2;
      ctx.scene.add(pano.object);
    } else {
      plainBg = bgGui.quads(1, null, 0);
      plainBg.rect(0, -1, -1, stage.width / unit + 2, stage.height / unit + 2);
      plainBg.color(0, PLAIN_BACKGROUND);
      plainBg.commit();
      plainBg.object.renderOrder = -2;
    }
    const overlayTex = faces ? await ctx.resources.texture('minecraft:gui/title/background/panorama_overlay', { optional: true }) : null;
    const overlay = overlayTex ? ctx.sprite.create(overlayTex) : null;
    if (overlay) {
      overlay.setSize(stage.width, stage.height);
      overlay.object.position.set(0, 0, -1.5);
      overlay.object.renderOrder = -1;
      ctx.scene.add(overlay.object);
    }

    const gui = createGui(ctx, unit);
    gui.root.position.set(-stage.width / 2, stage.height / 2, 0);
    const widgets: { setOpacity(a: number): void }[] = [];

    // 标题区（256 × 44，上边 y = 30）：自己的图片 → 游戏标志（开关）→ 自己的文字
    const image = str(params.image, '');
    const imageTex = image !== '' ? await ctx.resources.texture(image, { optional: true }) : null;
    const showLogo = bool(params.showLogo, false);
    const logoTex = !imageTex && showLogo ? await ctx.resources.texture('minecraft:gui/title/minecraft', { optional: true }) : null;
    const editionTex = logoTex ? await ctx.resources.texture('minecraft:gui/title/edition', { optional: true }) : null;
    let logoQuads: Quads | null = null;
    let logoQuads2: Quads | null = null;
    if (imageTex) {
      const aspect = aspectOf(imageTex.image, LOGO_W / LOGO_H);
      const k = num(params.imageScale, 1);
      const w = (aspect > LOGO_W / LOGO_H ? LOGO_W : LOGO_H * aspect) * k;
      const h = w / aspect;
      const sprite = ctx.sprite.create(imageTex);
      sprite.setSize(w * unit, h * unit);
      gui.put(sprite.object, cx, LOGO_Y + LOGO_H / 2, 1);
      widgets.push(sprite);
    } else if (logoTex) {
      logoQuads = gui.quads(1, logoTex, 1);
      logoQuads.rect(0, cx - LOGO_W / 2, LOGO_Y, LOGO_W, LOGO_H);
      logoQuads.uv(0, 0, 0, 1, LOGO_UV_H);
      logoQuads.commit();
      widgets.push(logoQuads);
      if (editionTex) {
        logoQuads2 = gui.quads(1, editionTex, 1.5);
        logoQuads2.rect(0, cx - LOGO_W / 2 + EDITION_DX, LOGO_Y + EDITION_DY, EDITION_W, EDITION_H);
        logoQuads2.uv(0, 0, 0, EDITION_UV[0], EDITION_UV[1]);
        logoQuads2.commit();
        widgets.push(logoQuads2);
      }
    } else {
      const title = str(params.title, '').trim();
      if (title !== '') {
        const font = fontOf(params.titleFont);
        const size = Math.max(1, num(params.titleSize, 3));
        const text = ctx.text.create({ text: title, size: unit * size, color: '#FFFFFF', align: 'center', font: { ...font, shadow: font.shadow ?? true } });
        // 太宽时缩到标题区的宽（256），不压到右上方的标语
        const k = Math.min(1, (Math.min(LOGO_W, guiW - 16) * unit) / Math.max(1, text.width));
        text.object.scale.setScalar(k);
        gui.putText(text, cx, LOGO_Y + LOGO_H / 2 - (text.height * k) / unit / 2, 1);
        widgets.push(text);
      }
    }

    // 标语：中心在 (w/2 + 90, 70)，斜 20°（右边高），一秒胀缩两次
    const splashStr = str(params.splash, '').trim();
    const splashFont = fontOf(params.splashFont);
    const splashPivot = new THREE.Object3D();
    let splashWidth = 0;
    if (splashStr !== '') {
      const text = ctx.text.create({ text: splashStr, size: unit, color: SPLASH_COLOR, align: 'center', font: { ...splashFont, shadow: splashFont.shadow ?? true } });
      // 游戏把文字的上边放在中心上方 8：文字中线在中心上方 8 − 半个字高
      text.object.position.set(0, (8 - text.height / unit / 2) * unit, 0);
      splashPivot.add(text.object);
      splashPivot.rotation.z = (-SPLASH_ANGLE * Math.PI) / 180;
      gui.put(splashPivot, cx + SPLASH_DX, SPLASH_Y, 3);
      splashWidth = text.width / unit;
      widgets.push(text);
    }

    // 按钮
    const skin = await loadButtonSkin(ctx);
    const buttonFont = fontOf(params.buttonFont);
    const buttons = buttonBoxes(rows, guiW, guiH).map((b) => createButton(ctx, gui, skin, { x: b.x, y: b.y, w: b.w, label: b.label, font: buttonFont, z: 1 }));
    widgets.push(...buttons);

    // 左下角的版本号、右下角的版权行：白字带阴影
    const cornerFont = fontOf(params.cornerFont);
    const corner = (s: string, left: boolean) => {
      if (s.trim() === '') return;
      const text = ctx.text.create({ text: s.trim(), size: unit, color: '#FFFFFF', align: left ? 'left' : 'right', font: { ...cornerFont, shadow: cornerFont.shadow ?? true } });
      gui.putText(text, left ? 2 : guiW - 2, guiH - CORNER_Y_FROM_BOTTOM, 1);
      widgets.push(text);
    };
    corner(str(params.version, ''), true);
    corner(str(params.copyright, ''), false);

    // 悬停、点击：进入完成后 0.6 秒悬停，退出前 0.12 秒点下
    const hovered = buttons[Math.round(num(params.hoverIndex, 0)) - 1] ?? null;
    const hold = Math.max(0, win.out.start - win.in.end);
    const hoverAt = hovered ? win.in.end + Math.min(0.6, hold / 4) : Infinity;
    const clickAt = hovered && bool(params.click, true) ? Math.max(hoverAt + Math.min(0.1, hold / 4), win.out.start - 0.12) : null;
    if (clickAt !== null && typeof params.clickSound === 'string') ctx.audio.cue(params.clickSound, clickAt, { gain: num(params.volume, 0.8) });

    const panSpeed = num(params.panSpeed, 2);

    return {
      duration: win.duration,
      cutTime: null,
      update(t: number) {
        // 进入：全景图先淡入，界面再淡入（游戏第一次打开主菜单时各 1 秒）；退出一起淡出
        const intro = introAlpha(progress(t, win.in));
        const out = 1 - eased(t, win.out, (x) => x);
        const bg = intro.panorama * out;
        const ui = intro.widgets * out;
        recording?.update(t, bg);
        pano?.setYaw(-panSpeed * t);
        pano?.setOpacity(bg);
        plainBg?.setOpacity(bg);
        overlay?.setOpacity(bg);
        gui.root.visible = ui > 0;
        for (const w of widgets) w.setOpacity(ui);
        splashPivot.scale.setScalar(splashScale(t, splashWidth));
        hovered?.setState(t >= hoverAt ? 'hover' : 'normal');
      },
      dispose() {
        recording?.dispose();
        pano?.dispose();
        plainBg?.dispose();
        logoQuads?.dispose();
        logoQuads2?.dispose();
        for (const b of buttons) b.dispose();
      },
    };
  },
};

export default template;
