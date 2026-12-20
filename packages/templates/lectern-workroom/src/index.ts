// C185 附能书房 allay.builtin.lectern-workroom（docs/templates/lectern-workroom.md）。
// 参考片 116 的结构：浅灰的整幅背景连同原版附魔台界面从画面下面推上来（标题、合着的书、两个空格子、三行收起的报价），
// 青金石（材料余额）、要附魔的物品先后弹进两格；书翻开，三行报价出现；光标从下面上来停在选中的一行，那一行高亮；
// 点下去扣掉材料、物品带上附魔光效，三行报价收起；界面慢慢放大，光标走掉，最后整幅往右滑出。
// 每一档能不能成交、扣多少都由同一张价表（cost1..3 和余额 stock）决定；余额不够的档是锁着的样子，点下去什么都不变。
// 界面底图、三行报价、等级徽章、书都取资源栈里的原版贴图（缺的时候退回纯色）；格子和光标自绘；物品用资源栈的物品（可替换）。
// 只用公开的模板接口：THREE 和所有辅助函数都从 ctx 拿，只从 template-sdk 做类型导入（04-templates.md 4.9）。
import type { TemplateModule } from '@allay/template-sdk';
import { alphaOf, createGui, fontOf, num, rgbOf, str } from '../../_lib/src/gui-kit';
import { enchantmentBook, enchantmentFont } from '../../_lib/src/enchantment-book';
import { recipeClock } from '../../_lib/src/recipe-grid';
import { loadPiece, pieceBatch } from '../../_lib/src/ui-piece';
import {
  affordable, BADGE, BOOK, bookFlipAt, bookOpenAt, CLEAR, CLICK, CUES, CURSOR_SHOW, cursorAt, cursorTiltAt, enterOffsetAt, exitOffsetAt, gx, highlightAt, iconSize, ITEM, ITEM_START, LAPIS_START, LEVEL, materialVisible,
  OFFERS_FROM, PANEL, popAt, rowTop, ROWS, RUNE, SEG, SLOT, slotCenter, SLOTS, stockAfter, TITLE, U, ZOOM_CENTER, zoomAt,
} from './layout';

// 以箭尖为旋转中心，外轮廓与白色内芯分层，斜边由真实几何覆盖。
const POINTER: [number, number][] = [[0, 0], [24, 24], [14, 24], [18.5, 33], [12.5, 36], [8, 26.5], [0, 34]];
const POINTER_FILL: [number, number][] = [[2, 5], [19, 22], [11, 22], [15.8, 32], [13.5, 33.2], [8.6, 23], [2, 29]];

const ENCHANT_ATLAS = 'minecraft:gui/container/enchanting_table';
const SPRITES = 'minecraft:gui/sprites/container/enchanting_table/';
const D = Math.PI / 180;

const template: TemplateModule = {
  async setup(ctx) {
    const { THREE, stage, params, scene } = ctx;
    const clock = recipeClock(ctx, SEG);
    const fit = num(params.scale, 1) * Math.min(stage.width / 1920, stage.height / 1080);
    const own: { dispose(): void }[] = [];
    const keep = <T extends { dispose(): void }>(x: T) => (own.push(x), x);

    // ---- 价表：余额、三档费用、选哪一档 ----
    const stock = Math.round(Math.min(64, Math.max(0, num(params.stock, 64))));
    const costs = [1, 2, 3].map((i) => Math.round(Math.min(3, Math.max(1, num(params[`cost${i}`], i)))));
    const choice = Math.round(Math.min(3, Math.max(1, num(params.choice, 3))));
    const ok = costs.map((c) => affordable(stock, c));
    const deal = ok[choice - 1]!;
    const left = stockAfter(stock, costs, choice);

    // ---- 整幅背景（舞台坐标，铺满）；界面放在 outer（推入、滑出、整体大小）→ zoom（停留中放大）里 ----
    const backdrop = new THREE.Mesh(
      keep(new THREE.PlaneGeometry(stage.width, stage.height)),
      keep(new THREE.MeshBasicMaterial({ color: new THREE.Color(rgbOf(params.background, '#C5C5C5')), transparent: true, opacity: alphaOf(params.background), depthWrite: false })),
    );
    backdrop.position.z = -500;
    backdrop.renderOrder = -100;
    scene.add(backdrop);
    const outer = new THREE.Group();
    const zoom = new THREE.Group();
    scene.add(outer);
    outer.add(zoom);
    outer.scale.setScalar(fit);
    zoom.position.set(ZOOM_CENTER.x, -ZOOM_CENTER.y, 0);
    const gui = createGui(ctx, 1);
    scene.remove(gui.root);
    zoom.add(gui.root);
    gui.root.position.set(-ZOOM_CENTER.x, ZOOM_CENTER.y, 0);

    // ---- 标题 ----
    const titleText = str(params.title, '').trim();
    if (titleText) {
      const t = ctx.text.create({ text: titleText, font: fontOf(params.titleFont), size: TITLE.size, color: rgbOf(params.titleColor, TITLE.color), align: 'left' });
      const family = fontOf(params.titleFont).family;
      const advance = family === 'embedded:default' || family === 'minecraft:default' ? TITLE.advance : 1;
      const fitTitle = Math.min(1, PANEL.w * U / Math.max(1, t.width * advance));
      t.object.scale.set(advance * fitTitle, fitTitle, 1);
      gui.put(t.object, TITLE.x, TITLE.y + t.height * fitTitle / 2, -20);
    }

    // ---- 报价区底图（原版界面图的那一块：外框和右下白边）；上面再铺三条锁着的底，就是收起时的三行深色格（参考片如此） ----
    const base = await loadPiece(ctx, { sprite: null, atlas: { id: ENCHANT_ATLAS, region: [PANEL.u, PANEL.v, PANEL.w, PANEL.h] }, plain: '#4B4335' });
    const baseBatch = keep(pieceBatch(gui, base, 1, -60));
    baseBatch.draw(0, gx(PANEL.u), rowTop(0) - U, PANEL.w * U, PANEL.h * U);
    baseBatch.commit();

    // ---- 三行报价：可用、锁着、高亮三种底，各一批 ----
    const rowPiece = (name: string, v: number, plain: string) => loadPiece(ctx, { sprite: SPRITES + name, atlas: { id: ENCHANT_ATLAS, region: [0, v, ROWS.w, ROWS.h] }, plain });
    const [rowOn, rowOff, rowHot] = await Promise.all([
      rowPiece('enchantment_slot', 166, '#9D8F72'),
      rowPiece('enchantment_slot_disabled', 185, '#4B4335'),
      rowPiece('enchantment_slot_highlighted', 204, '#B080B0'),
    ]);
    const emptyBatch = keep(pieceBatch(gui, rowOff, 3, -55));
    for (let i = 0; i < 3; i++) {
      emptyBatch.draw(i, gx(ROWS.u), rowTop(i), ROWS.w * U, ROWS.h * U);
      if (rowOff.texture) emptyBatch.tint(i, '#F9F9FF');
    }
    emptyBatch.commit();
    const offers = new THREE.Group();
    gui.root.add(offers);
    const onBatch = keep(pieceBatch(gui, rowOn, 3, -50));
    const offBatch = keep(pieceBatch(gui, rowOff, 3, -50));
    const hotBatch = keep(pieceBatch(gui, rowHot, 1, -49));
    for (const b of [onBatch, offBatch, hotBatch]) {
      gui.root.remove(b.object);
      offers.add(b.object);
    }
    for (let i = 0; i < 3; i++) {
      const b = ok[i] ? onBatch : offBatch;
      b.draw(i, gx(ROWS.u), rowTop(i), ROWS.w * U, ROWS.h * U);
      if ((ok[i] ? rowOn : rowOff).texture) b.tint(i, '#FAFAFD');
    }
    onBatch.commit();
    offBatch.commit();
    hotBatch.draw(0, gx(ROWS.u), rowTop(choice - 1), ROWS.w * U, ROWS.h * U);
    if (rowHot.texture) hotBatch.tint(0, '#F9F0FC');
    hotBatch.commit();

    // 等级徽章（16 × 16，行内 (1, 1)）：费用 1–3 各一张，锁着的用暗的那张
    for (let i = 0; i < 3; i++) {
      const n = costs[i]!;
      const piece = await loadPiece(ctx, {
        sprite: `${SPRITES}level_${n}${ok[i] ? '' : '_disabled'}`,
        atlas: { id: ENCHANT_ATLAS, region: [16 * (n - 1), ok[i] ? 223 : 239, 16, 16] },
        plain: ok[i] ? '#7EC82A' : '#3E5A1E',
      });
      const b = keep(pieceBatch(gui, piece, 1, -45));
      b.draw(0, gx(ROWS.u + 1) + BADGE.dx, rowTop(i) + U + BADGE.dy, 16 * U, 16 * U);
      b.commit();
      gui.root.remove(b.object);
      offers.add(b.object);
    }
    const runeFont = await enchantmentFont(ctx, fontOf(params.runeFont));
    // 符文（行内 (20, 2)，最宽 86 个界面像素）和等级要求（右对齐、绿字带投影）
    for (let i = 0; i < 3; i++) {
      const rune = str(params[`rune${i + 1}`], '').trim();
      if (rune) {
        const t = ctx.text.create({ text: rune, font: runeFont, size: U, color: ok[i] ? RUNE.color : RUNE.disabled, align: 'left', maxWidth: 86 * U });
        gui.putText(t, gx(ROWS.u + RUNE.u), rowTop(i) + RUNE.v * U, -40);
        gui.root.remove(t.object);
        offers.add(t.object);
      }
      const level = str(params[`level${i + 1}`], '').trim();
      if (level) {
        const t = ctx.text.create({ text: level, font: { ...fontOf(params.levelFont), shadow: true }, size: LEVEL.size, color: ok[i] ? LEVEL.color : LEVEL.disabled, align: 'right' });
        gui.putText(t, gx(ROWS.u + LEVEL.right), rowTop(i) + LEVEL.v * U, -40);
        gui.root.remove(t.object);
        offers.add(t.object);
      }
    }

    // ---- 两个格子：#8B8B8B 底、左上 #373737、右下白 ----
    const deco = keep(gui.quads(6, null, -40));
    let n = 0;
    const r = (x: number, y: number, w: number, h: number, c: string) => { deco.rect(n, x, y, w, h); deco.color(n++, c); };
    for (const s of SLOTS) {
      r(s.x + U, s.y + U, SLOT - U, SLOT - U, '#FFFFFF');
      r(s.x, s.y, SLOT - U, SLOT - U, '#373737');
      r(s.x + U, s.y + U, SLOT - 2 * U, SLOT - 2 * U, '#8B8B8B');
    }
    deco.commit();

    // ---- 物品：要附魔的物品（确认前后两份：不带、带附魔光效），青金石带数量（确认前后两份） ----
    const icon = async (key: string, fallback: string, glint: boolean) => {
      const id = str(params[key], fallback).trim();
      const h = id ? await ctx.resources.item(id, { optional: true }) : null;
      if (!h) return null;
      const o = h.single({ view: 'gui', glint });
      o.scale.setScalar(h.kind === 'item' ? iconSize(id) : ITEM);
      if (glint && h.kind === 'item' && id === 'minecraft:diamond_sword') {
        // 仅给本地剑模型的可见像素补蓝紫反光，保留引擎本身的滚动附魔。
        o.traverse((part) => {
          if (!(part instanceof THREE.Mesh) || !(part.material instanceof THREE.MeshBasicMaterial) || !part.material.map) return;
          const light = keep(new THREE.ShaderMaterial({
            uniforms: { image: { value: part.material.map } },
            transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
            vertexShader: `varying vec2 vUv;
              void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
            fragmentShader: `varying vec2 vUv; uniform sampler2D image;
              void main(){
                vec4 c=texture2D(image,vUv);
                if(c.a<.1)discard;
                gl_FragColor=vec4(.095,.018+c.g*.09,.16,c.a);
              }`,
          }));
          part.add(new THREE.Mesh(part.geometry, light));
        });
      }
      return o;
    };
    const countText = (count: number) => {
      const t = ctx.text.create({ text: String(count), font: { ...fontOf(params.font), shadow: true }, size: U * .87, color: '#FFFFFF', align: 'right' });
      // 角标右下对齐槽边，图标留白和数量字号独立。
      t.object.position.set(9 * U, -9 * U + t.height / 2, 6);
      return t.object;
    };
    const target = new THREE.Group();
    const plainItem = await icon('itemToEnchant', 'minecraft:diamond_sword', false);
    const glintItem = deal ? await icon('itemToEnchant', 'minecraft:diamond_sword', true) : null;
    if (plainItem) target.add(plainItem);
    if (glintItem) target.add(glintItem);
    gui.put(target, slotCenter(0).x, slotCenter(0).y, 10);
    const lapis = new THREE.Group();
    const lapisIcon = stock > 0 ? await icon('material', 'minecraft:lapis_lazuli', false) : null;
    const before = new THREE.Group();
    const after = new THREE.Group();
    if (lapisIcon) {
      lapis.add(lapisIcon);
      if (stock > 1) before.add(countText(stock));
      if (params.showBalance && deal && left > 1) after.add(countText(left));
      lapis.add(before, after);
    }
    gui.put(lapis, slotCenter(1).x, slotCenter(1).y, 10);

    // ---- 书：原版 BookModel，贴图 entity/enchantment/enchanting_table_book（64 × 32） ----
    const poseBook = await enchantmentBook(ctx, gui, keep, BOOK);

    // ---- 光标 ----
    const cursor = new THREE.Group();
    gui.put(cursor, 0, 0, 100);
    for (const [layer, points] of [POINTER, POINTER_FILL].entries()) {
      const geometry = keep(new THREE.BufferGeometry());
      const positions = new THREE.BufferAttribute(new Float32Array(points.length * 3), 3);
      const uv = new THREE.BufferAttribute(new Float32Array(points.length * 2), 2);
      for (const [i, [x, y]] of points.entries()) {
        positions.setXYZ(i, x * 3, -y * 3, 0);
        uv.setXY(i, x * 3, -y * 3);
      }
      geometry.setAttribute('position', positions);
      geometry.setAttribute('uv', uv);
      // 两层的凹角都在顶点 2、5。翻转 Y 后按逆时针剖分，保留箭头两侧的缺口。
      geometry.setIndex([0, 6, 5, 5, 4, 3, 2, 1, 0, 0, 5, 3, 3, 2, 0]);
      geometry.computeVertexNormals();
      const face = new THREE.Mesh(geometry, keep(new THREE.MeshBasicMaterial({
        color: layer ? '#FFFFFF' : '#000000', transparent: true, depthWrite: false,
      })));
      face.renderOrder = 20 + layer;
      cursor.add(face);
    }

    // ---- 声音：青金石、物品放进来；点下去时成交发主提示音，余额不够只轻点一下 ----
    if (lapisIcon) clock.cue(CUES.lapis, 'placeSound', 'placeVolume');
    if (plainItem) clock.cue(CUES.item, 'placeSound', 'placeVolume');
    if (deal) clock.cue(CUES.click);
    else clock.cue(CUES.click, 'lockSound', 'lockVolume');

    return {
      duration: clock.duration, cutTime: null,
      update(t) {
        const { f, frame, visible } = clock.sample(t);
        const enter = enterOffsetAt(f) * (stage.height / 1080);
        const exit = exitOffsetAt(f) * (stage.width / 1920);
        const shown = visible && enter < stage.height && exit < stage.width;
        backdrop.visible = shown;
        outer.visible = shown;
        backdrop.position.set(exit, -enter, -500);
        outer.position.set(exit, -enter, 0);
        zoom.scale.setScalar(zoomAt(f));

        const tick = frame + 1e-6;
        const done = deal && tick >= CLICK;
        const k1 = popAt(f, frame, LAPIS_START);
        lapis.visible = k1 > 0 && materialVisible(frame, deal, left, params.showBalance === true);
        lapis.scale.setScalar(Math.max(1e-4, k1));
        before.visible = !done;
        after.visible = done;
        const k2 = popAt(f, frame, ITEM_START);
        target.visible = k2 > 0;
        target.scale.setScalar(Math.max(1e-4, k2));
        if (plainItem) plainItem.visible = !done || !glintItem;
        if (glintItem) glintItem.visible = done;

        offers.visible = tick >= OFFERS_FROM && !(deal && tick >= CLEAR);
        const highlight = highlightAt(frame, ok[choice - 1]!);
        hotBatch.object.visible = highlight > 0;
        hotBatch.setOpacity(highlight);

        poseBook(bookOpenAt(f), bookFlipAt(f));

        const c = cursorAt(f, choice);
        cursor.visible = tick >= CURSOR_SHOW.from && tick < CURSOR_SHOW.to;
        cursor.position.set(c.x, -c.y, 100);
        cursor.rotation.z = -cursorTiltAt(f) * D;
      },
      dispose() {
        for (const o of own) o.dispose();
      },
    };
  },
};
export default template;
