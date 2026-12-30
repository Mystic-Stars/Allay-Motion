// 090 摄像头边框 allay.builtin.facecam-frame（docs/templates/facecam-frame.md）。叠加层：一圈方块框一块块落位，
// 框住摄像头画面的位置（中间透明），框的下沿垂下一块名称标签那样的名牌、晃几下停住；退出时名牌收回，框倒着拆掉。
// 版式和分段时间在 layout.ts。
import type { SetupContext, TemplateInstance, TemplateModule, VideoHandle } from '@allay/template-sdk';
import { overlayWindows, progress } from '../../_lib/src/timing';
import { createGui, fontOf, num, rgbOf, str } from '../../_lib/src/gui-kit';
import { blockKinds, popIn, ringCells, ringOrder, toRingOrder } from '../../_lib/src/channel-blocks';
import { videoPlane } from '../../_lib/src/channel-image';
import { cuePosition, sampleCueIndices } from '../../_lib/src/block-kit';
import { blockIn, blockLanding, blockOut, cellCenter, cubicIn, cubicOut, frameLayout, IN, OUT, PLATE_ALPHA, sub, swing, toAnchor, type FrameLayout } from './layout';

/** 有视频时才装显示器。屏幕嵌入方块框，边缘、指示灯和底座按一块 16 像素绘制。 */
function monitor(ctx: SetupContext, video: VideoHandle, frame: FrameLayout, cols: number, rows: number) {
  const unit = frame.block / 16;
  const w = cols * 16, h = rows * 16, mid = w / 2, bottom = h + 16;
  const gui = createGui(ctx, unit);
  gui.root.position.set(frame.left + frame.block, frame.top - frame.block, 0);
  const panel = videoPlane(ctx, video, w * unit, h * unit);
  gui.put(panel.object, mid, h / 2, 0);
  const bezel = gui.quads(12, null, frame.block * 0.55);
  const bar = (i: number, x: number, y: number, width: number, height: number, tint: string) => {
    bezel.rect(i, x, y, width, height);
    bezel.color(i, tint);
  };
  // 内缘上暗下亮。右下角是两枚按键和通电的方形指示灯。
  bar(0, -2, -2, w + 4, 2, '#12171E');
  bar(1, -2, 0, 2, h, '#282F39');
  bar(2, w, 0, 2, h, '#535E6A');
  bar(3, -2, h, w + 4, 2, '#7A8893');
  bar(4, w - 23, h + 5, 23, 6, '#171B24');
  bar(5, w - 21, h + 7, 5, 2, '#929CA8');
  bar(6, w - 13, h + 7, 5, 2, '#929CA8');
  bar(7, w - 5, h + 6, 3, 3, '#68F3B0');
  const foot = Math.min(46, Math.floor(w / 3));
  bar(8, mid - 10, bottom, 20, 10, '#313844');
  bar(9, mid - 10, bottom, 3, 10, '#66707E');
  bar(10, mid - foot, bottom + 10, foot * 2, 2, '#88939D');
  bar(11, mid - foot, bottom + 12, foot * 2, 4, '#252A34');
  bezel.commit();
  return {
    update(t: number, opacity: number) {
      gui.root.visible = opacity > 0;
      bezel.setOpacity(opacity);
      panel.update(t, opacity);
    },
    dispose() {
      panel.dispose();
      bezel.dispose();
    },
  };
}

const template: TemplateModule = {
  async setup(ctx: SetupContext): Promise<TemplateInstance> {
    const { THREE, stage, params } = ctx;
    const W = stage.width;
    const H = stage.height;
    const win = overlayWindows(stage.fps, num(params.inDuration, 1.4), num(params.hold, 4), num(params.outDuration, 0.8));
    const cols = Math.round(num(params.width, 16));
    const rows = Math.round(num(params.height, 9));

    // 名牌：先建文字量出大小
    const nameText = str(params.name, '');
    const size = Math.max(1, num(params.nameSize, 6));
    const font = fontOf(params.nameFont);
    const name = nameText.trim() === '' ? null : ctx.text.create({ text: nameText, size, color: rgbOf(params.nameColor, '#FFFFFF'), align: 'center', font: { ...font, shadow: font.shadow ?? false } });
    const pad = size * 2;
    let plateW = name ? name.width + 3 * pad : 0;
    const plateH = name ? name.height + 2 * pad : 0;

    const video = params.video ? await ctx.resources.video(params.video) : null;
    // 开口仍为 cols × rows，底座单独预留一格高度。名牌挂在底座下方。
    const F = frameLayout(W, H, cols, rows + (video ? 1 : 0), num(params.blockSize, 30), plateH, toAnchor(params.position), num(params.margin, 40));
    const display = video && monitor(ctx, video, F, cols, rows);
    // 名牌比框宽时整体缩小文字
    const textK = name ? Math.min(1, (F.width - pad) / plateW) : 1;
    plateW *= textK;

    // 框
    const cells = ringCells(cols + 2, rows + 2);
    const rng = ctx.random('order');
    const u = ringOrder(toRingOrder(params.buildOrder, 'clockwise'), cells, cols + 2, rows + 2, () => rng.next());
    const centers = cells.map(([c, r]) => cellCenter(F, c, r));
    const tilt = cells.map(() => rng.range(-1, 1));
    const root = new THREE.Group();
    ctx.scene.add(root);
    const kinds = await blockKinds(ctx, [str(params.frameBlock, 'minecraft:oak_planks')], [cells.length], root);

    // 名牌：挂点在框下沿的中点，往下垂；底是名称标签的 25% 黑
    const pivot = new THREE.Group();
    pivot.position.set(F.plateX, F.plateY, F.block);
    ctx.scene.add(pivot);
    const gui = createGui(ctx, 1);
    pivot.add(gui.root);
    gui.root.position.set(-plateW / 2, 0, 0);
    const bg = gui.quads(1, null, 0);
    bg.rect(0, 0, 0, plateW, plateH * textK);
    bg.color(0, '#000000', PLATE_ALPHA * Math.min(1, Math.max(0, num(params.bgOpacity, 1))));
    bg.commit();
    if (name) {
      name.object.scale.setScalar(textK);
      name.object.position.set(plateW / 2, (-plateH * textK) / 2, 1);
      gui.root.add(name.object);
    }
    pivot.visible = false;

    // 音效：每块落定时响，最多 12 个，带位置
    const inSpan = win.in.end - win.in.start;
    const screenAt = win.in.start + inSpan * IN.plate[0];
    const plateLanded = win.in.start + inSpan * IN.plate[1];
    if (typeof params.sound === 'string') {
      const times = u.map((v) => win.in.start + inSpan * blockLanding(v));
      const gain = num(params.volume, 0.5);
      for (const i of sampleCueIndices(times)) ctx.audio.cue(params.sound, times[i]!, { gain, position: cuePosition(centers[i]![0], centers[i]![1], W) });
    }

    const amp = (num(params.swing, 8) * Math.PI) / 180;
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
        for (let i = 0; i < cells.length; i++) {
          const p = blockIn(pin, u[i]!);
          const k = popIn(p) * blockOut(pout, u[i]!) * F.block;
          // 从上面两块高的地方落下来，落的时候带一点转
          const fall = 1 - cubicOut(p);
          euler.set(0, 0, tilt[i]! * 0.5 * fall);
          quat.setFromEuler(euler);
          pos.set(centers[i]![0], centers[i]![1] + fall * F.block * 2, 0);
          scl.set(k, k, k);
          m.compose(pos, quat, scl);
          kinds.setMatrix(0, i, m);
        }
        kinds.commit();

        // 从亮屏时计时，短视频也能看到开头；空名牌不影响播放。
        const open = cubicOut(sub(pin, IN.plate)) * (1 - cubicIn(sub(pout, OUT.plate)));
        display?.update(Math.max(0, t - screenAt), open);
        if (name) {
          // 垂下来（从挂点往下展开），挂好以后晃几下；退出时收回去
          pivot.visible = open > 0;
          pivot.scale.set(1, Math.max(1e-4, open), 1);
          pivot.rotation.z = swing(t - plateLanded, amp) * (1 - sub(pout, OUT.plate));
          name.setOpacity(sub(open, [0.5, 1]));
        }
      },
      dispose() {
        display?.dispose();
        kinds.dispose();
        bg.dispose();
      },
    };
  },
};

export default template;
