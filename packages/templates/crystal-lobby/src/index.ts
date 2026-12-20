// C156 晶门接入 allay.builtin.crystal-lobby（docs/templates/crystal-lobby.md）。真正的转场：剪辑点前后整帧不透明。
// 进入：像素台阶的圆从画面底边中点长大，盖满画面（近黑的底、洋红的像素闪光）；上下栏随之滑入。
// 停留：服务器卡片从上方滑下、名字逐字打出；光标移过去点一下，卡片变绿放大；上下栏退场，“加入中”标题和进度条出现。
// 退出：像素台阶的洞从中心打开，界面先被吞掉。只是动画，不连任何服务器；除了用户选的图标物品，全部程序生成。
// 只用公开的模板接口：THREE 和所有辅助函数都从 ctx 拿，只从 template-sdk 做类型导入（04-templates.md 4.9）。
import type { FontStyle, SetupContext, TemplateInstance, TemplateModule, TextObject } from '@allay/template-sdk';
import { fontOf, num, rgbOf, spaceWidth, str } from '../../_lib/src/gui-kit';
import { linearColor, shaderQuad } from '../../_lib/src/shader-kit';
import { transitionWindows } from '../../_lib/src/timing';
import { BACKDROP_FRAGMENT, LOBBY_MASK } from './backdrop';
import { beats, between, cardDrop, cardScale, cardSelected, COVER_DROP, coverAt, coverRadius, cursorAt, CUT_AT, easeOut, EDGE_PX, holeAt, holeRadius, lerpKeys, lobbyMotion, lobbyPose, percentAt, refTime, popScale, revealOrder, sparkAt } from './layout';

type Three = SetupContext['THREE'];
type Object3D = InstanceType<Three['Object3D']>;
type BasicMaterial = InstanceType<Three['MeshBasicMaterial']>;
type Mesh = InstanceType<Three['Mesh']>;

/** 一行逐字出现的文字：每个字一个文字对象 */
interface CharRow {
  group: Object3D;
  chars: TextObject[];
  width: number;
}

const smoothAddress = (p: number) => .3 * easeOut(p) + .7 * p;

const template: TemplateModule = {
  async setup(ctx: SetupContext): Promise<TemplateInstance> {
    const { THREE, stage, scene, params } = ctx;
    const W = stage.width;
    const H = stage.height;
    // 剪辑点放在参考片的 1.6 s（停留段的 0.446 处，卡片按下的那一刻）
    const win = lobbyMotion(transitionWindows(stage.fps, num(params.inDuration, 0.6), num(params.hold, 2.24), num(params.outDuration, 0.81), CUT_AT));
    const b = beats(win);
    const font = fontOf(params.uiFont);
    const R1 = coverRadius(W, H);
    const R2 = holeRadius(W, H);

    const mask = {
      opening: { value: 0 }, reveal: { value: 0 }, stepWidth: { value: EDGE_PX },
      coverCenter: { value: -H * (.5 + COVER_DROP + 2.5 / 360) },
      viewSize: { value: new THREE.Vector2(W, H) }, feather: { value: 0 },
    };
    const aperture = ctx.post(LOBBY_MASK, mask);
    // 底幕
    const quad = shaderQuad(ctx, {
      fragment: BACKDROP_FRAGMENT,
      uniforms: {
        uGlow: { value: 0 },
        uTime: { value: 0 },
        // 闪光网格：参考片每行间距约 146.6、行内间距约 296（1080 高的设计单位），隔行错开半格，正中没有
        uCell: { value: new THREE.Vector2(296, 147) },
        uZoom: { value: 1 },
        uSize: { value: 1 },
        uDot: { value: 19 },
        uSeed: { value: Math.round(num(params.seed, 7)) },
        uBg: { value: linearColor(ctx, params.backdrop, '#000005') },
        uSpark: { value: linearColor(ctx, params.sparkle, '#FF22F4') },
        uCore: { value: linearColor(ctx, '#FFC8FB', '#FFC8FB') },
        uHalo: { value: linearColor(ctx, '#5A0060', '#5A0060') },
      },
    });
    quad.mesh.position.z = -10;

    const plane = new THREE.PlaneGeometry(1, 1);
    const mats: BasicMaterial[] = [];
    const geos: { dispose(): void }[] = [plane];
    const textures: { dispose(): void }[] = [];
    const mat = (hex: string): BasicMaterial => {
      const m = new THREE.MeshBasicMaterial({ color: new THREE.Color(hex), transparent: true, depthWrite: false, depthTest: false });
      mats.push(m);
      return m;
    };
    const rect = (parent: Object3D, m: BasicMaterial, w: number, h: number, x: number, y: number, z = 0): Mesh => {
      const mesh = new THREE.Mesh(plane, m);
      mesh.scale.set(w, h, 1);
      mesh.position.set(x, y, z);
      parent.add(mesh);
      return mesh;
    };
    const texts: { obj: TextObject; base: number }[] = [];
    // 都是居中的；align 写成字面量（打包后的 JS 里变量会被推成 string，复制出去按公开类型面 checkJs 过不了）
    const label = (parent: Object3D, text: string, size: number, color: string, x: number, y: number, style: FontStyle = font): TextObject => {
      const t = ctx.text.create({ text, size, color, align: 'center', font: style });
      t.object.position.set(x, y, 1);
      parent.add(t.object);
      texts.push({ obj: t, base: 1 });
      return t;
    };
    const charRow = (parent: Object3D, text: string, size: number, color: string, style: FontStyle = font): CharRow => {
      const group = new THREE.Object3D();
      parent.add(group);
      const chars: TextObject[] = [];
      let x = 0;
      const sp = spaceWidth(ctx, size, style);
      for (const ch of Array.from(text)) {
        if (ch === ' ') {
          x += sp;
          continue;
        }
        const t = ctx.text.create({ text: ch, size, color, align: 'left', font: style });
        t.object.position.set(x, 0, 1);
        group.add(t.object);
        chars.push(t);
        x += t.width;
      }
      return { group, chars, width: x };
    };

    // 界面整体的缩放：卡片和标题按宽度放不下时缩小；下栏按 1920 宽排，窄画幅等比缩
    const k = Math.min(1, (W - 96) / 1100);
    const kb = Math.min(1, W / 1920);

    // 上栏
    const top = new THREE.Object3D();
    scene.add(top);
    // 上下栏几乎全黑（参考片取样 #050407），闪光只隐约透出
    const barMat = mat('#050407');
    rect(top, barMat, W, 168, 0, 0);
    const titleText = label(top, str(params.title, '').toUpperCase(), 5.8 * k, '#FFF75B', 0, 11);
    titleText.object.scale.set(Math.min(1.055, (W - 24) / Math.max(1, titleText.width)), .86, 1);

    // 下栏：两侧箭头框、两个按钮
    const bottom = new THREE.Object3D();
    scene.add(bottom);
    const bottomBarMat = mat('#050407');
    rect(bottom, bottomBarMat, W, 204, 0, 0);
    const btnMat = mat('#242125');
    const btnEdgeMat = mat('#8C8C8C');
    const btnDarkMat = mat('#242125');
    const arrowX = W / 2 - 100 * kb;
    rect(bottom, btnMat, 129 * kb, 123 * kb, -arrowX, 3);
    // 参考片里除了左箭头框，其余都比画面中线对称的位置往右偏约 9 设计单位
    rect(bottom, btnMat, 129 * kb, 123 * kb, arrowX + 8 * kb, 3);
    label(bottom, '<', 7 * kb, '#E6E6E6', -arrowX, 3);
    label(bottom, '>', 7 * kb, '#E6E6E6', arrowX + 8 * kb, 3);
    rect(bottom, btnMat, 612 * kb, 135 * kb, -331 * kb, 3);
    rect(bottom, btnEdgeMat, 618 * kb, 141 * kb, 349 * kb, 3);
    rect(bottom, btnDarkMat, 606 * kb, 129 * kb, 349 * kb, 3, 0.1);
    label(bottom, str(params.leftLabel, '').toUpperCase(), 4.1 * kb, '#A8A8A8', -331 * kb, 3);
    label(bottom, str(params.rightLabel, '').toUpperCase(), 4.1 * kb, '#F2F2F2', 349 * kb, 3);

    // 服务器卡片
    const card = new THREE.Object3D();
    scene.add(card);
    const cardW = 956;
    const cardH = 232;
    const edgeMat = mat('#EDEDED');
    const fillMat = mat('#1F1E23');
    const edgeOff = new THREE.Color('#EDEDED');
    const edgeOn = new THREE.Color(rgbOf(params.selectColor, '#36FF4A'));
    const fillOff = new THREE.Color('#1F1E23');
    const fillOn = new THREE.Color('#0A2210');
    // 边框是四条边（不是整块），半透明的底下面不会透出边框色
    const E = 5;
    rect(card, edgeMat, cardW + 2 * E, E, 0, cardH / 2 + E / 2);
    rect(card, edgeMat, cardW + 2 * E, E, 0, -cardH / 2 - E / 2);
    rect(card, edgeMat, E, cardH, -cardW / 2 - E / 2, 0);
    rect(card, edgeMat, E, cardH, cardW / 2 + E / 2, 0);
    rect(card, fillMat, cardW, cardH, 0, 0, 0.1);
    // 图标框（参考片取样）：青色的边、底边金色，里面上紫下蓝的竖向渐变
    const iconX = -cardW / 2 + 114;
    const tileGeo = new THREE.PlaneGeometry(1, 1);
    geos.push(tileGeo);
    const top3 = new THREE.Color('#5E1A66');
    const bot3 = new THREE.Color('#173048');
    const pos = tileGeo.getAttribute('position');
    const cols: number[] = [];
    // PlaneGeometry 一定有 position；类型上可能为空，收窄一下
    for (let i = 0; pos && i < pos.count; i++) {
      const c = pos.getY(i) > 0 ? top3 : bot3;
      cols.push(c.r, c.g, c.b);
    }
    tileGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(cols), 3));
    const iconBackMat = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, depthTest: false });
    mats.push(iconBackMat);
    const tile = new THREE.Mesh(tileGeo, iconBackMat);
    tile.scale.set(156, 156, 1);
    tile.position.set(iconX, 0, 0.2);
    card.add(tile);
    const tileEdge = mat('#3CE3F0');
    const tileGold = mat('#EBB526');
    const TE = 6;
    rect(card, tileEdge, 168, TE, iconX, 84 - TE / 2, 0.25);
    rect(card, tileGold, 168, TE, iconX, -84 + TE / 2, 0.25);
    rect(card, tileEdge, TE, 168 - 2 * TE, iconX - 84 + TE / 2, 0, 0.25);
    rect(card, tileEdge, TE, 168 - 2 * TE, iconX + 84 - TE / 2, 0, 0.25);
    const icon = (await ctx.resources.item(str(params.icon, 'minecraft:amethyst_shard'))).single({ view: 'gui' });
    icon.scale.setScalar(136);
    icon.position.set(iconX, 0, 2);
    card.add(icon);
    // 卡片的面都不做深度测试、在透明通道里按顺序画；原版物品的材质是不透明的，会先画、再被卡底盖住。
    // 把图标也放进透明通道、排在卡片之后画（光标排在更后面）
    icon.traverse((o) => {
      o.renderOrder = 1;
      // 打包后类型断言没了，用 instanceof 收窄（复制出去的模板按公开类型面做 checkJs）
      if (!(o instanceof THREE.Mesh)) return;
      const m = o.material;
      for (const one of Array.isArray(m) ? m : [m]) {
        one.transparent = true;
        one.depthTest = false;
        one.depthWrite = false;
      }
    });
    // 字号和位置按参考片：名字（粗体游戏字体）一个字体像素约 5.45 设计单位；地址是大写
    const nameRow = charRow(card, str(params.server, ''), 5.45, rgbOf(params.nameColor, '#FC5AFF'), fontOf(params.nameFont));
    nameRow.group.position.set(-cardW / 2 + 238, 22, 0.3);
    const addrRow = charRow(card, str(params.address, '').toUpperCase(), 5, '#CFCFCF');
    addrRow.group.position.set(-cardW / 2 + 238, -44, 0.3);
    nameRow.group.scale.set(Math.min(1, 680 / Math.max(1, nameRow.width)), 1.08, 1);
    const addrScale = Math.min(1, 360 / Math.max(1, addrRow.width));
    addrRow.group.scale.set(addrScale, .85, 1);
    addrRow.group.position.y = -53;
    const nameX = nameRow.chars.map((c) => c.object.position.x);
    const nameRank = revealOrder(nameRow.chars.length, Math.round(num(params.seed, 7)));
    const addrX = -cardW / 2 + 238;
    // 地址从图标底下往右滑出来：图标框的右边以左的字藏起来（图标框画在字上面）
    const iconRight = -cardW / 2 + 108 + 84;

    // 光标：自己画的像素箭头（参考片是白色、没有黑边，约 70 × 79 设计单位，比系统箭头胖）
    // 七个顶点、手工分好的五个三角形（尖、左边、缺口、尾巴、右边的尖）
    const pts: [number, number][] = [[0, 0], [0, -10.5], [2, -8.5], [3, -11], [4.4, -10.5], [3.5, -7], [9.3, -6.5]];
    const arrowGeo = new THREE.BufferGeometry();
    arrowGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pts.flatMap(([x, y]) => [x, y, 0])), 3));
    arrowGeo.setIndex([0, 1, 2, 0, 2, 5, 0, 5, 6, 2, 3, 4, 2, 4, 5]);
    geos.push(arrowGeo);
    const cursor = new THREE.Object3D();
    scene.add(cursor);
    const cursorEdgeMat = mat('#000000');
    const cursorFillMat = mat('#FFFFFF');
    // 底下一层很淡的暗影（往右下错开一点），白箭头在上
    const ce = new THREE.Mesh(arrowGeo, cursorEdgeMat);
    ce.scale.set(7.5, 7.5, 1);
    ce.position.set(4, -4, 0);
    const cf = new THREE.Mesh(arrowGeo, cursorFillMat);
    cf.scale.set(7.5, 7.5, 1);
    cf.position.z = 0.1;
    cursor.add(ce, cf);
    ce.renderOrder = 2;
    cf.renderOrder = 3;

    // “加入中”标题、进度条、百分比
    const joinRow = charRow(scene, str(params.joinTitle, '').toUpperCase(), 6.2, '#4CFF4C');
    const trackMat = mat('#0A1F0C');
    const progMat = mat('#58FF4E');
    const progress = new THREE.Object3D();
    scene.add(progress);
    const track = rect(progress, trackMat, 1, 12, 0, 0);
    const fillBar = rect(progress, progMat, 1, 12, 0, 0, 0.1);
    // 百分比：粗体白字（参考片的百分比又大又粗）
    const pctFont: FontStyle = { ...fontOf(params.nameFont), bold: true };
    const digits = '0123456789';
    const pctSlots: TextObject[][] = [];
    for (let s = 0; s < 3; s++) {
      const row: TextObject[] = [];
      for (const d of digits) {
        const t = ctx.text.create({ text: d, size: 8, color: '#FFFFFF', align: 'left', font: pctFont });
        t.object.visible = false;
        progress.add(t.object);
        row.push(t);
      }
      pctSlots.push(row);
    }
    const pctSign = ctx.text.create({ text: '%', size: 8, color: '#FFFFFF', align: 'left', font: pctFont });
    progress.add(pctSign.object);

    // 音效：点卡片的那一下
    if (typeof params.sound === 'string') ctx.audio.cue(params.sound, b.press[0], { gain: num(params.volume, 0.4) });

    const u = quad.uniforms;
    return {
      duration: win.duration,
      cutTime: win.cutTime,
      update(t: number) {
        const centerTime = Math.round(t * stage.fps) / stage.fps;
        const f = refTime(t, win) * 60, frame = refTime(centerTime, win) * 60;
        const pose = lobbyPose(f);
        const sp = sparkAt(t, win);
        const covered = t > win.in.start && t < win.out.end && frame >= 4 - 1e-6 && frame < 200 - 1e-6;
        quad.mesh.visible = covered;
        aperture.enabled = covered && (f < 44 || f >= 169.5);
        // 圆已经顶到上缘时，两角还要再刷约八帧。短停留时仍给剪辑点留足快门余量。
        const corner = lerpKeys([[28, 536.4], [31, 552.2], [34, 563.8], [36, 570], [38, 576],
          [41, 581], [43, 584], [44, 595]], f);
        mask.opening.value = f < 28 ? coverAt(t, win, R1, H) : f < 44 ? Math.min(R1, corner * H / 360) : R1;
        mask.reveal.value = holeAt(t, win, R2, H);
        mask.stepWidth.value = H / 360 * lerpKeys([[4, 6], [20, 7], [169, 6.6], [178, 8.8], [186, 9.8], [199, 11]], f);
        mask.feather.value = params.motionBlur !== false && f < 44 ? H / 360 * lerpKeys([[4, 5], [9, 11], [18, 6], [36, 3], [44, 0]], f) : 0;
        if (Math.abs(t - win.cutTime) * stage.fps <= 1.5) aperture.enabled = false;
        (u.uTime as { value: number }).value = f / 60;
        (u.uSize as { value: number }).value = sp.size;
        (u.uZoom as { value: number }).value = sp.zoom;
        (u.uGlow as { value: number }).value = lerpKeys([[20, .32], [36, .29], [60, .132], [85, .074], [130, .023], [155, .014], [175, .09], [190, .32]], f);

        const ui = covered && frame < 175 - 1e-6 ? 1 : 0;
        top.visible = bottom.visible = ui > 0 && frame >= 20 - 1e-6 && frame < 142 - 1e-6;
        top.position.set(0, H / 2 - 11 - pose.title * 3, 5);
        bottom.position.set(0, -H / 2 + (360 - pose.button) * 3 - 70.5, 5);
        barMat.opacity = bottomBarMat.opacity = 0.97 * ui;
        btnMat.opacity = btnEdgeMat.opacity = btnDarkMat.opacity = ui;

        // 卡片：滑下来、按下、变绿放大
        const cin = frame >= 44 - 1e-6 ? 1 : 0;
        const s = (f < 129 ? cardScale(t, b) : pose.height * 3 / (cardH + 2 * E)) * k;
        const sx = f < 129 ? s : pose.width * 3 / (cardW + 2 * E) * k;
        const centerY = (180 - pose.center + 69 * cardDrop(t, b)) * 3;
        card.visible = cin > 0 && ui > 0;
        card.position.set(0, centerY, 3);
        card.scale.set(sx, s, 1);
        const sel = cardSelected(centerTime + 1e-9, b);
        edgeMat.color.copy(sel ? edgeOn : edgeOff);
        fillMat.color.copy(sel ? fillOn : fillOff);
        edgeMat.opacity = cin * ui;
        fillMat.opacity = 0.97 * cin * ui;
        iconBackMat.opacity = tileEdge.opacity = tileGold.opacity = cin * ui;
        icon.visible = cin > 0.3;
        nameRow.chars.forEach((c, i) => {
          const sc = popScale(t, b.typeName, nameRank[i]!, nameRow.chars.length);
          c.object.visible = sc > 0;
          // 从字的中心长大
          c.object.scale.setScalar(Math.max(1e-3, sc));
          c.object.position.x = nameX[i]! + (c.width * (1 - sc)) / 2;
          c.setOpacity(ui);
        });
        const ai = smoothAddress(between(t, b.addrIn));
        const ax = addrX - (addrRow.width * addrScale + addrX - iconRight) * (1 - ai);
        addrRow.group.position.x = ax;
        addrRow.chars.forEach((c) => {
          c.object.visible = ai > 0 && ax + (c.object.position.x + c.width / 2) * addrScale > iconRight;
          c.setOpacity(ui * Math.min(1, ai * 3));
        });

        // 光标
        const cur = cursorAt(t, b);
        cursor.visible = cur.visible && ui > 0;
        cursor.position.set(cur.x, cur.y, 8);
        cursorFillMat.opacity = cur.opacity * ui;
        cursorEdgeMat.opacity = 0.35 * cur.opacity * ui;

        // “加入中”标题（逐字）、进度条、百分比
        const joinZoom = lerpKeys([[131, .99], [150, 1.07], [160, 1.13], [175, 1.3]], f) * k;
        const joinY = lerpKeys([[131, 94], [150, 92], [160, 89], [170, 79], [175, 73]], f);
        joinRow.group.position.set(-(joinRow.width * joinZoom) / 2, (180 - joinY) * 3, 6);
        joinRow.group.scale.set(joinZoom, joinZoom * .8, 1);
        const jt = Math.floor(between(t, b.joinTitle) * joinRow.chars.length + 1e-9);
        joinRow.chars.forEach((c, i) => {
          c.object.visible = covered && frame < 180 && i < jt;
          c.setOpacity(1);
        });
        // 百分比按帧取整：一帧里的运动模糊子帧取同一个数，不叠影
        const pct = percentAt(Math.round(t * stage.fps) / stage.fps, b);
        progress.visible = centerTime >= b.progress[0] - 1e-9 && ui > 0;
        const squash = sx / Math.max(.001, s);
        progress.scale.x = squash;
        const left = -(cardW / 2 + E) * s;
        const trackW = -left * 1.455;
        progress.position.set(0, (180 - pose.bar) * 3, 6);
        track.scale.set(trackW, 27 * k, 1);
        track.position.x = left + trackW / 2;
        fillBar.visible = pose.fill > 0;
        fillBar.scale.set(Math.max(1e-3, trackW * pose.fill), 27 * k, 1);
        fillBar.position.x = left + trackW * pose.fill / 2;
        trackMat.opacity = progMat.opacity = ui;
        const txt = String(pct);
        let x = left + cardW * 0.82 * s;
        for (let sIdx = 0; sIdx < 3; sIdx++) {
          for (let d = 0; d < 10; d++) {
            const on = sIdx < txt.length && digits[d] === txt[sIdx];
            const o = pctSlots[sIdx]![d]!;
            o.object.visible = on;
            if (on) {
              o.object.scale.set(k * .92, k * .85, 1);
              o.object.position.set(x, 0, 1);
              o.setOpacity(ui);
            }
          }
          if (sIdx < txt.length) x += pctSlots[sIdx]![Number(txt[sIdx])]!.width * k * .92;
        }
        // 百分号小一号、底边对齐（参考片）
        pctSign.object.scale.setScalar(k * 0.55);
        pctSign.object.position.set(x, -pctSign.height * k * .35, 1);
        pctSign.setOpacity(ui);
        for (const { obj, base } of texts) obj.setOpacity(base * ui);
      },
      dispose() {
        quad.dispose();
        for (const g of geos) g.dispose();
        for (const x of textures) x.dispose();
        for (const m of mats) m.dispose();
      },
    };
  },
};

export default template;
