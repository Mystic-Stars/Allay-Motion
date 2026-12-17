// 085 对决 allay.builtin.versus-screen（docs/templates/versus-screen.md）。标题。
// 背景从两边推进来、斜着分成两种颜色；两张皮肤头像（脸 + 帽子层）带着名字从两边越冲越快、在中间撞上：
// 白闪、画面抖一下、头像被弹回一点，中间砸下一个“VS”，分界线亮起来；停留时头像轻轻浮动；退出时背景退回去、整体淡出。
// 横屏左右对撞，竖屏上下对撞。数值在 layout.ts。
import type { SetupContext, TemplateInstance, TemplateModule } from '@allay/template-sdk';
import { createGui, firstTexture, fontOf, num, rgbOf, str, type Quads } from '../../_lib/src/gui-kit';
import { overlayWindows, progress } from '../../_lib/src/timing';
import { bob, cubicIn, cubicOut, FACE, flash, HAT, HAT_SCALE, headDistance, IN_HEADS, IN_PANELS, panelQuads, shake, skinUv, sub, versusLayout, vsScale } from './layout';

/** 1.19.3 之前默认皮肤在 entity/steve、entity/alex：原版默认皮肤按“新路径 → 旧路径”试 */
const LEGACY_SKINS: Readonly<Record<string, string>> = {
  'minecraft:entity/player/wide/steve': 'minecraft:entity/steve',
  'minecraft:entity/player/wide/alex': 'minecraft:entity/alex',
  'minecraft:entity/player/slim/alex': 'minecraft:entity/alex',
};
/** 没有皮肤贴图时头像的颜色 */
const FACE_FALLBACK = ['#B4845C', '#E0A878'] as const;

const template: TemplateModule = {
  async setup(ctx: SetupContext): Promise<TemplateInstance> {
    const { THREE, stage, params } = ctx;
    const win = overlayWindows(stage.fps, num(params.inDuration, 0.9), num(params.hold, 2.2), num(params.outDuration, 0.5));
    const l = versusLayout(stage.width, stage.height, num(params.headScale, 1));
    const W = stage.width / 2;
    const H = stage.height / 2;
    const impact = win.in.end;
    const inSpan = win.in.end - win.in.start;
    const headsStart = win.in.start + inSpan * IN_HEADS[0];

    // 整体（抖动时一起动）
    const root = new THREE.Group();
    ctx.scene.add(root);

    // 背景：两块斜着分开的纯色四边形（一个几何体，顶点色）+ 分界线
    const colorA = new THREE.Color(rgbOf(params.colorA, '#0000AA'));
    const colorB = new THREE.Color(rgbOf(params.colorB, '#AA0000'));
    const bgPos = new Float32Array(8 * 3);
    const bgCol = new Float32Array(8 * 3);
    for (let i = 0; i < 8; i++) bgCol.set(i < 4 ? [colorA.r, colorA.g, colorA.b] : [colorB.r, colorB.g, colorB.b], i * 3);
    const bgGeom = new THREE.BufferGeometry();
    const bgPosAttr = new THREE.BufferAttribute(bgPos, 3);
    bgGeom.setAttribute('position', bgPosAttr);
    bgGeom.setAttribute('color', new THREE.BufferAttribute(bgCol, 3));
    bgGeom.setIndex([0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7]);
    const bgMat = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false });
    const bg = new THREE.Mesh(bgGeom, bgMat);
    bg.frustumCulled = false;
    root.add(bg);

    const lineW = Math.min(stage.width, stage.height) * 0.008;
    const ext = Math.max(stage.width, stage.height);
    const linePts =
      l.orientation === 'row'
        ? [l.tilt - lineW, H + ext * 0.1, -l.tilt - lineW, -H - ext * 0.1, -l.tilt + lineW, -H - ext * 0.1, l.tilt + lineW, H + ext * 0.1]
        : [-W - ext * 0.1, l.tilt + lineW, -W - ext * 0.1, l.tilt - lineW, W + ext * 0.1, -l.tilt - lineW, W + ext * 0.1, -l.tilt + lineW];
    const lineGeom = new THREE.BufferGeometry();
    lineGeom.setAttribute('position', new THREE.BufferAttribute(new Float32Array([0, 1, 2, 3].flatMap((i) => [linePts[i * 2]!, linePts[i * 2 + 1]!, 1])), 3));
    lineGeom.setIndex([0, 1, 2, 0, 2, 3]);
    const lineMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(rgbOf(params.lineColor, '#FFFFFF')), transparent: true, depthWrite: false });
    const line = new THREE.Mesh(lineGeom, lineMat);
    line.frustumCulled = false;
    root.add(line);

    // 头像和名字：每一边一个界面坐标系（一个单位 = 1 个设计单位），原点在头像中心
    const nameFont = fontOf(params.nameFont);
    const sides = await Promise.all(
      (['A', 'B'] as const).map(async (side, k) => {
        const skinId = str(params[`skin${side}`], k === 0 ? 'minecraft:entity/player/wide/steve' : 'minecraft:entity/player/wide/alex');
        const legacy = LEGACY_SKINS[skinId];
        const skin = (await firstTexture(ctx, legacy ? [skinId, legacy] : [skinId]))?.texture ?? null;
        const g = createGui(ctx, 1);
        root.add(g.root);
        g.root.position.z = 2;
        const s = l.head;
        const quads: Quads = g.quads(2, skin, 0);
        quads.rect(0, -s / 2, -s / 2, s, s);
        const hs = s * HAT_SCALE;
        quads.rect(1, -hs / 2, -hs / 2, hs, hs);
        if (skin) {
          const img = skin.image as { width?: number; height?: number } | null;
          const w = img?.width ?? 64;
          const h = img?.height ?? 64;
          const [f0, f1, f2, f3] = skinUv(FACE, w, h);
          const [h0, h1, h2, h3] = skinUv(HAT, w, h);
          quads.uv(0, f0, f1, f2, f3);
          quads.uv(1, h0, h1, h2, h3);
        } else {
          quads.color(0, FACE_FALLBACK[k]!);
          quads.hide(1);
        }
        quads.commit();
        const text = str(params[`name${side}`], '');
        const name =
          text.trim() === ''
            ? null
            : ctx.text.create({ text, size: l.nameSize, color: '#FFFFFF', align: 'center', font: { ...nameFont, shadow: nameFont.shadow ?? true } });
        if (name) {
          name.object.position.set(0, -l.nameOffset, 1);
          g.root.add(name.object);
        }
        const final = k === 0 ? l.a : l.b;
        // 从画面外进来：沿 axis（A）或 −axis（B）
        const dir: [number, number] = k === 0 ? l.axis : [-l.axis[0], -l.axis[1]];
        const dist = l.orientation === 'row' ? W + s + Math.abs(final[0]) : H + s + Math.abs(final[1]);
        return { g, quads, name, final, dir, dist };
      }),
    );

    // VS
    const vsText = str(params.vsText, 'VS');
    const vsFont = fontOf(params.vsFont);
    const vs =
      vsText.trim() === ''
        ? null
        : ctx.text.create({ text: vsText, size: l.vsSize, color: rgbOf(params.vsColor, '#FFFF55'), align: 'center', font: { ...vsFont, shadow: vsFont.shadow ?? true } });
    const vsRoot = new THREE.Group();
    vsRoot.position.set(0, l.orientation === 'row' ? 0.06 * stage.height : (l.a[1] + l.b[1]) / 2, 3);
    if (vs) vsRoot.add(vs.object);
    root.add(vsRoot);

    // 白闪
    const fg = createGui(ctx, 1);
    fg.root.position.set(-W, H, 4);
    const flashQ = fg.quads(1, null, 0);
    flashQ.rect(0, 0, 0, stage.width, stage.height);
    flashQ.color(0, '#FFFFFF');
    flashQ.commit();

    if (typeof params.impactSound === 'string') ctx.audio.cue(params.impactSound, impact, { gain: num(params.volume, 0.8) });
    if (typeof params.vsSound === 'string' && vs) ctx.audio.cue(params.vsSound, impact + 0.08 + 0.25, { gain: num(params.vsVolume, 0.6) });

    const shakeAmp = Math.min(stage.width, stage.height) * 0.02 * Math.max(0, num(params.shake, 1));
    return {
      duration: win.duration,
      cutTime: null,
      update(t: number) {
        const pin = progress(t, win.in);
        const pout = progress(t, win.out);
        const fade = 1 - cubicIn(pout);
        const slide = cubicOut(sub(pin, IN_PANELS)) * (1 - cubicIn(pout));
        const q = panelQuads(stage.width, stage.height, l, slide, slide);
        for (let i = 0; i < 4; i++) {
          bgPos.set([q.a[i * 2]!, q.a[i * 2 + 1]!, 0], i * 3);
          bgPos.set([q.b[i * 2]!, q.b[i * 2 + 1]!, 0], (i + 4) * 3);
        }
        bgPosAttr.needsUpdate = true;
        bg.visible = slide > 0;
        bgMat.opacity = Math.min(1, Math.max(0, num(params.bgOpacity, 1)));

        const [sx, sy] = shake(t, impact, shakeAmp);
        root.position.set(sx, sy, 0);

        const lit = t >= impact ? fade : 0;
        line.visible = lit > 0;
        lineMat.opacity = lit;

        sides.forEach((s, k) => {
          const d = headDistance(t, headsStart, impact, s.dist, l.head);
          const b = bob(t, impact, l.head * 0.03, k * Math.PI);
          const visible = pin > IN_HEADS[0] * 0.999 && t > headsStart && fade > 0;
          s.g.root.visible = visible;
          s.g.root.position.set(s.final[0] + s.dir[0] * d, s.final[1] + s.dir[1] * d + b, 2);
          s.quads.setOpacity(fade);
          s.name?.setOpacity(fade);
        });

        const vk = vsScale(t, impact);
        vsRoot.visible = vk > 0 && fade > 0;
        vsRoot.scale.setScalar(Math.max(1e-6, vk));
        vs?.setOpacity(fade);

        const f = flash(t, impact) * Math.max(0, num(params.flash, 1));
        fg.root.visible = f > 0;
        flashQ.setOpacity(f);
      },
      dispose() {
        bgGeom.dispose();
        bgMat.dispose();
        lineGeom.dispose();
        lineMat.dispose();
        for (const s of sides) s.quads.dispose();
        flashQ.dispose();
      },
    };
  },
};

export default template;
