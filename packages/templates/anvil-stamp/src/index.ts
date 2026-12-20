// C139 铁砧落印 allay.builtin.anvil-stamp（docs/templates/anvil-stamp.md）。
// 参考片 56 的结构：浅灰的整幅背景从画面下面推上来，原版风格的铁砧界面跟着升上来：上面一条深色名字栏，
// 中间“格子 + 格子 → 格子”，下面一个绿色按钮。两件原料先后弹进前两格；按下按钮（缩一下）的同一刻，名字栏变成浅褐色、
// 写上新名字，前两格清空，成品弹进第三格。最后界面滑下去，背景往下退出。
// 背景、名字栏、格子、加号、箭头、按钮都按参考片量的 GUI 像素自绘；物品用资源栈的物品（可替换）。
// 只用公开的模板接口：THREE 和所有辅助函数都从 ctx 拿，只从 template-sdk 做类型导入（04-templates.md 4.9）。
import type { TemplateModule } from '@allay/template-sdk';
import { alphaOf, createGui, fontOf, num, rgbOf, str } from '../../_lib/src/gui-kit';
import { recipeClock } from '../../_lib/src/recipe-grid';
import {
  ARROW, backdropOffsetAt, BUTTON, CUES, INPUT_START, ITEM, labelScaleAt, NAME, PLUS, popAt, pressAt, resultAt, SEG, SLOT, slotCenter, SLOTS, STAMP, travelFrame, U, uiOffsetAt,
} from './layout';

const template: TemplateModule = {
  async setup(ctx) {
    const { THREE, stage, params, scene } = ctx;
    const clock = recipeClock(ctx, SEG);
    const fit = num(params.scale, 1) * Math.min(stage.width / 1920, stage.height / 1080);
    const own: { dispose(): void }[] = [];
    const keep = <T extends { dispose(): void }>(x: T) => (own.push(x), x);

    // ---- 整幅背景（舞台坐标，铺满） ----
    const bgColor = rgbOf(params.background, '#C5C5C5');
    const bgAlpha = alphaOf(params.background);
    const backdrop = new THREE.Mesh(keep(new THREE.PlaneGeometry(stage.width, stage.height)), keep(new THREE.MeshBasicMaterial({ color: new THREE.Color(bgColor), transparent: true, opacity: bgAlpha, depthWrite: false })));
    backdrop.position.z = -500;
    backdrop.renderOrder = -100;
    scene.add(backdrop);

    const gui = createGui(ctx, 1);
    gui.root.scale.setScalar(fit);

    // ---- 名字栏（两种颜色各一套，按下按钮时换） ----
    const nameBar = (border: string, light: string, fill: string, shade: string) => {
      const q = keep(gui.quads(5, null, -40));
      const { x, y, w, h } = NAME;
      const r = (i: number, rx: number, ry: number, rw: number, rh: number, c: string) => { q.rect(i, rx, ry, rw, rh); q.color(i, c); };
      r(0, x + U, y + U, w, h, '#FFFFFF');
      r(1, x, y, w, h, border);
      r(2, x + U, y + U, w - U, h - U, shade);
      r(3, x + U, y + U, w - 2 * U, h - 2 * U, light);
      r(4, x + 2 * U, y + 2 * U, w - 3 * U, h - 3 * U, fill);
      q.commit();
      return q;
    };
    const blank = nameBar('#0F0F0F', '#707070', '#3C3C3C', '#141414');
    const tan = rgbOf(params.nameColor, '#9E8E70');
    const named = nameBar('#383838', '#DAC8A0', tan, '#534B37');
    const nameText = str(params.name, '').trim();
    let labelFit = 1;
    const label = nameText ? ctx.text.create({ text: nameText, font: { ...fontOf(params.nameFont), shadow: true }, size: 8.9, color: '#FFFFFF', align: 'center' }) : null;
    if (label) {
      labelFit = Math.min(1, (NAME.w - 6 * U) / Math.max(1, label.width));
      // 文字以可见墨迹居中，阴影不计入行宽。
      gui.put(label.object, 4, NAME.textY, -20);
    }

    // ---- 格子、加号、箭头 ----
    const deco = keep(gui.quads(40, null, -40));
    let n = 0;
    const r = (x: number, y: number, w: number, h: number, c: string) => { deco.rect(n, x, y, w, h); deco.color(n++, c); };
    for (const s of SLOTS) {
      r(s.x + U, s.y + U, SLOT, SLOT, '#FFFFFF');
      r(s.x, s.y, SLOT, SLOT, '#373737');
      r(s.x + U, s.y + U, SLOT - U, SLOT - U, '#8A8A8A');
    }
    const gray = '#8A8A8A';
    r(PLUS.x - PLUS.len / 2, PLUS.y - PLUS.thick / 2, PLUS.len, PLUS.thick, gray);
    r(PLUS.x - PLUS.thick / 2, PLUS.y - PLUS.len / 2, PLUS.thick, PLUS.len, gray);
    r(ARROW.x0, ARROW.y - ARROW.thick / 2, ARROW.x1 - ARROW.x0, ARROW.thick, gray);
    for (let k = 0; k < ARROW.headCols; k++) {
      const hh = (15 - 2 * k) * U;
      r(ARROW.x1 + k * U, ARROW.y - hh / 2, U, hh, gray);
    }
    deco.commit();

    // ---- 按钮：黑框、左上亮边、右下暗边、绿底，白字带投影；按下时整体缩一下 ----
    const button = new THREE.Group();
    const cx = BUTTON.x + BUTTON.w / 2, cy = BUTTON.y + BUTTON.h / 2;
    gui.put(button, cx, cy, 0);
    const btn = keep(gui.quads(4, null, -30));
    gui.root.remove(btn.object);
    button.add(btn.object);
    const green = rgbOf(params.buttonColor, '#00C225');
    const b = (i: number, x: number, y: number, w: number, h: number, c: string) => { btn.rect(i, x - cx, y - cy, w, h); btn.color(i, c); };
    b(0, BUTTON.x, BUTTON.y, BUTTON.w, BUTTON.h, '#000000');
    b(1, BUTTON.x + 9, BUTTON.y + 9, BUTTON.w - 18, BUTTON.h - 18, '#005810');
    b(2, BUTTON.x + 9, BUTTON.y + 9, BUTTON.w - 18 - U, BUTTON.h - 18 - U, '#00FB32');
    b(3, BUTTON.x + 9 + U, BUTTON.y + 9 + U, BUTTON.w - 18 - 2 * U, BUTTON.h - 18 - 2 * U, green);
    btn.commit();
    const buttonText = str(params.action, '').trim();
    const action = buttonText ? ctx.text.create({ text: buttonText, font: { ...fontOf(params.actionFont), shadow: true }, size: 9.4, color: '#FFFFFF', align: 'center' }) : null;
    if (action) {
      const s = Math.min(1, (BUTTON.w - 6 * U) / Math.max(1, action.width));
      action.object.scale.set(s, s * 1.035, 1);
      action.object.position.set(4.4, -(BUTTON.textY - cy), 1);
      button.add(action.object);
    }

    // ---- 物品 ----
    const item = async (key: string, fallback: string, slot: number) => {
      const id = str(params[key], fallback).trim();
      const h = id ? await ctx.resources.item(id, { optional: true }) : null;
      if (!h) return null;
      const holder = new THREE.Group();
      const icon = h.single({ view: 'gui' });
      icon.scale.setScalar(ITEM);
      holder.add(icon);
      const c = slotCenter(slot);
      gui.put(holder, c.x, c.y, 10);
      return holder;
    };
    const input1 = await item('input1', 'minecraft:totem_of_undying', 0);
    const input2 = await item('input2', 'minecraft:diamond_pickaxe', 1);
    const result = await item('result', 'minecraft:diamond_sword', 2);

    if (input1) clock.cue(CUES.input1, 'placeSound', 'placeVolume');
    if (input2) clock.cue(CUES.input2, 'placeSound', 'placeVolume');
    clock.cue(CUES.stamp);

    return {
      duration: clock.duration, cutTime: null,
      update(t) {
        const { f, frame, visible } = clock.sample(t);
        // 先在输出帧上换算曝光，再映射到各段，变速或宽快门时也不倒退。
        const tick = t * stage.fps;
        const travel = clock.sample(travelFrame(tick, Math.round(tick)) / stage.fps).f;
        const bgOff = backdropOffsetAt(travel);
        backdrop.visible = visible && bgOff < 1080;
        backdrop.position.y = -bgOff * (stage.height / 1080);
        const off = uiOffsetAt(travel);
        gui.root.visible = visible && off < 1080;
        gui.root.position.y = -off * fit;

        const stamped = frame + 1e-6 >= STAMP;
        blank.object.visible = !stamped;
        named.object.visible = stamped;
        if (label) {
          label.object.visible = stamped;
          const size = labelFit * labelScaleAt(f);
          label.object.scale.set(size, size * 1.04, 1);
        }
        [input1, input2].forEach((h, i) => {
          if (!h) return;
          const k = stamped ? 0 : popAt(f, frame, INPUT_START[i]!);
          h.visible = k > 0;
          h.scale.setScalar(Math.max(1e-4, k));
        });
        if (result) {
          const k = resultAt(f, frame);
          result.visible = k > 0;
          result.scale.setScalar(Math.max(1e-4, k));
        }
        button.scale.setScalar(pressAt(f));
      },
      dispose() {
        for (const o of own) o.dispose();
      },
    };
  },
};
export default template;
