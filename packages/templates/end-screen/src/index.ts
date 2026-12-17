// 082 片尾画面 allay.builtin.end-screen（docs/templates/end-screen.md）。标题类：铺满的背景（方块平铺压暗 / 主菜单全景图 / 纯色），
// 两个 16:9 的视频位由方块框一块块搭出来、框里是半透明的暗底，一个圆形的头像位，上面是标题和一行说明。
// 视频位只标出位置：片尾的视频、订阅元素由创作者在视频平台上放。版式数值在 layout.ts。
import type { SetupContext, TemplateInstance, TemplateModule } from '@allay/template-sdk';
import { overlayWindows, progress } from '../../_lib/src/timing';
import { createGui, fontOf, num, rgbOf, str } from '../../_lib/src/gui-kit';
import { tiledRect, type Tiled } from '../../_lib/src/ui-screen';
import { loadPanoramaFaces, panorama, type Panorama } from '../../_lib/src/ui-panorama';
import { blockKinds, popIn, ringCells, ringOrder, toRingOrder } from '../../_lib/src/channel-blocks';
import { coverUv, loadImage } from '../../_lib/src/channel-image';
import { cuePosition, sampleCueIndices } from '../../_lib/src/block-kit';
import { blockIn, blockLanding, blockOut, cubicIn, cubicOut, dimTint, endLayout, frameCenters, IN, OUT, SLOT_COLS, SLOT_ROWS, sub, toSlotLayout } from './layout';

const template: TemplateModule = {
  async setup(ctx: SetupContext): Promise<TemplateInstance> {
    const { THREE, stage, params } = ctx;
    const W = stage.width;
    const H = stage.height;
    const win = overlayWindows(stage.fps, num(params.inDuration, 1.6), num(params.hold, 10), num(params.outDuration, 0.8));
    const L = endLayout(toSlotLayout(params.layout), W, H);
    const gui = createGui(ctx, 1);
    gui.root.position.set(-W / 2, H / 2, 0);

    // 背景
    const bgKind = str(params.background, 'block');
    const dim = Math.min(1, Math.max(0, num(params.bgDim, 0.75)));
    const speed = num(params.bgSpeed, 2);
    let tiled: Tiled | null = null;
    let pano: Panorama | null = null;
    // 纯色的底（纯色背景，或者缺贴图时）；全景图上面另盖一层黑来压暗
    const solid = gui.quads(1, null, -300);
    solid.rect(0, 0, 0, W, H);
    solid.color(0, rgbOf(params.bgColor, '#1E1E28'));
    solid.commit();
    const shade = gui.quads(1, null, -280);
    shade.rect(0, 0, 0, W, H);
    shade.color(0, '#000000', 0);
    shade.commit();
    if (bgKind === 'block') {
      const handle = await ctx.resources.block(str(params.bgBlock, 'minecraft:dirt'), { optional: true });
      if (handle) {
        tiled = tiledRect(ctx, gui, handle.faceTexture('north'), 0, 0, W, H, Math.max(16, num(params.bgTile, 120) * L.scale), dimTint(dim), -290);
        solid.hide(0);
        solid.commit();
      }
    } else if (bgKind === 'panorama') {
      const faces = await loadPanoramaFaces(ctx);
      if (faces) {
        pano = panorama(ctx, faces, W, H, -295);
        ctx.scene.add(pano.object);
        solid.hide(0);
        solid.commit();
        shade.color(0, '#000000', dim);
        shade.commit();
      }
    }
    const setBgOpacity = (a: number) => {
      tiled?.setOpacity(a);
      pano?.setOpacity(a);
      solid.setOpacity(a);
      shade.setOpacity(a);
    };

    // 视频位的暗底
    const fill = gui.quads(L.slots.length, null, -10);
    const fillColor = rgbOf(params.slotColor, '#000000');
    const fillAlpha = Math.min(1, Math.max(0, num(params.slotOpacity, 0.5)));
    L.slots.forEach((s, i) => {
      fill.rect(i, s.x, s.y, s.w, s.h);
      fill.color(i, fillColor, fillAlpha);
    });
    fill.commit();

    // 框：每个视频位外面一圈 18 × 11 块
    const cells = ringCells(SLOT_COLS + 2, SLOT_ROWS + 2);
    const rng = ctx.random('order');
    const order = toRingOrder(params.buildOrder, 'bottomUp');
    const blocks = L.slots.flatMap((slot, k) => {
      const u = ringOrder(order, cells, SLOT_COLS + 2, SLOT_ROWS + 2, () => rng.next());
      return frameCenters(slot, cells).map(([x, y], i) => ({ x, y, size: slot.block, u: u[i]!, slot: k }));
    });
    const frameRoot = new THREE.Group();
    ctx.scene.add(frameRoot);
    const kinds = await blockKinds(ctx, [str(params.frameBlock, 'minecraft:oak_planks')], [blocks.length], frameRoot);

    // 头像：圆形，用户的图片铺满圆（居中裁切）；没有图片时是一个纯色的圆。外面一圈描边
    const avatar = await loadImage(ctx, params.avatar);
    const avatarRoot = new THREE.Group();
    avatarRoot.position.set(L.avatar.cx - W / 2, H / 2 - L.avatar.cy, 10);
    ctx.scene.add(avatarRoot);
    const ringGeo = new THREE.CircleGeometry(L.avatar.r * 1.08, 64);
    const ringMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(rgbOf(params.ringColor, '#FFFFFF')), transparent: true, depthWrite: false });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    avatarRoot.add(ring);
    const faceGeo = new THREE.CircleGeometry(L.avatar.r, 64);
    if (avatar) {
      const [u0, v0, u1, v1] = coverUv(avatar.aspect, 1);
      const src = faceGeo.getAttribute('uv');
      if (src) {
        const arr = new Float32Array(src.count * 2);
        for (let i = 0; i < src.count; i++) {
          arr[i * 2] = u0 + src.getX(i) * (u1 - u0);
          // 贴图的 v = 1 是顶部；coverUv 的 v 从上往下
          arr[i * 2 + 1] = 1 - (v0 + (1 - src.getY(i)) * (v1 - v0));
        }
        faceGeo.setAttribute('uv', new THREE.BufferAttribute(arr, 2));
      }
    }
    const faceMat = new THREE.MeshBasicMaterial({
      ...(avatar ? { map: avatar.texture } : { color: new THREE.Color(rgbOf(params.avatarColor, '#3C3C46')) }),
      transparent: true,
      depthWrite: false,
    });
    const face = new THREE.Mesh(faceGeo, faceMat);
    face.position.z = 1;
    avatarRoot.add(face);

    // 文字
    const mkText = (value: string, spot: typeof L.title, color: string, font: ReturnType<typeof fontOf>) => {
      if (value.trim() === '') return null;
      const t = ctx.text.create({ text: value, size: spot.size, color, align: 'center', font: { ...font, shadow: font.shadow ?? true } });
      const k = Math.min(1, spot.maxW / Math.max(1, t.width));
      t.object.scale.setScalar(k);
      t.object.position.set(spot.cx - W / 2, H / 2 - spot.y, 20);
      ctx.scene.add(t.object);
      return t;
    };
    const title = mkText(str(params.title, ''), L.title, rgbOf(params.titleColor, '#FFFFFF'), fontOf(params.titleFont));
    const note = mkText(str(params.note, ''), L.note, rgbOf(params.noteColor, '#E0E0E0'), fontOf(params.noteFont));

    // 音效：每块落定时响，最多 12 个，带位置
    const inSpan = win.in.end - win.in.start;
    if (typeof params.placeSound === 'string' && blocks.length > 0) {
      const times = blocks.map((b) => win.in.start + inSpan * blockLanding(b.u, IN.frames[b.slot] ?? IN.frames[0]));
      const gain = num(params.volume, 0.5);
      for (const i of sampleCueIndices(times)) {
        const b = blocks[i]!;
        ctx.audio.cue(params.placeSound, times[i]!, { gain, position: cuePosition(b.x - W / 2, H / 2 - b.y, W) });
      }
    }

    const m = new THREE.Matrix4();
    const pos = new THREE.Vector3();
    const quat = new THREE.Quaternion();
    const scl = new THREE.Vector3();
    const euler = new THREE.Euler();

    return {
      duration: win.duration,
      cutTime: null,
      update(t: number) {
        const pin = progress(t, win.in);
        const pout = progress(t, win.out);
        const bgA = sub(pin, IN.background) * (1 - sub(pout, OUT.background));
        setBgOpacity(bgA);
        tiled?.setOffset(t * speed * 10 * L.scale);
        pano?.setYaw(t * speed);

        blocks.forEach((b, i) => {
          const p = blockIn(pin, b.u, IN.frames[b.slot] ?? IN.frames[0]);
          const s = popIn(p) * blockOut(pout, b.u) * b.size;
          // 从上面一点落下来，落的时候转一点
          const drop = (1 - cubicOut(p)) * b.size * 1.5;
          euler.set(0, 0, (1 - cubicOut(p)) * 0.6);
          quat.setFromEuler(euler);
          pos.set(b.x - W / 2, H / 2 - b.y + drop, 0);
          scl.set(s, s, s);
          m.compose(pos, quat, scl);
          kinds.setMatrix(0, i, m);
        });
        kinds.commit();

        // 暗底在自己那个框搭到一半以后淡入
        L.slots.forEach((_, k) => {
          const [a0, a1] = IN.frames[k] ?? IN.frames[0];
          fill.color(k, fillColor, fillAlpha * sub(pin, [a0 + 0.2, a1]) * (1 - sub(pout, OUT.fill)));
        });
        fill.commit();

        const a = popIn(sub(pin, IN.avatar)) * (1 - cubicIn(sub(pout, OUT.avatar)));
        avatarRoot.scale.setScalar(Math.max(1e-4, a));
        avatarRoot.visible = a > 0;

        const textOut = 1 - sub(pout, OUT.text);
        const tp = sub(pin, IN.title);
        if (title) {
          title.setOpacity(tp * textOut);
          title.object.position.y = H / 2 - L.title.y + (1 - cubicOut(tp)) * 30 * L.scale;
        }
        if (note) note.setOpacity(sub(pin, IN.note) * textOut);
      },
      dispose() {
        tiled?.dispose();
        pano?.dispose();
        solid.dispose();
        shade.dispose();
        fill.dispose();
        kinds.dispose();
        ringGeo.dispose();
        ringMat.dispose();
        faceGeo.dispose();
        faceMat.dispose();
      },
    };
  },
};

export default template;
