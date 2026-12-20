// C199 数量角签。中心物件与读数一起弹出，换位时只移动整串文字。
import type { SetupContext, TemplateInstance, TemplateModule } from '@allay/template-sdk';
import { fontOf, num, str } from '../../_lib/src/gui-kit';
import { overlayWindows } from '../../_lib/src/timing';
import { FINISH } from './finish';
import {
  appearAt, BOX_HEIGHT, BOX_SIDE, DEFAULT_ITEM, FACE_GAIN, FONT_PX, LABEL_TOP, LABEL_X, labelLeft,
  LID_EDGE, poseAt, quantityText, radialSpread,
} from './layout';

// 在潜影盒实体外包两道色带。局部坐标以盒宽为 1，顶面、左右侧面分别受光。
function wrapBox(ctx: SetupContext, pivot: InstanceType<SetupContext['THREE']['Group']>) {
  const { THREE } = ctx;
  const plane = new THREE.PlaneGeometry(1, 1);
  const materials: InstanceType<typeof THREE.MeshBasicMaterial>[] = [];
  const strip = (color: number, width: number, height: number) => {
    const material = new THREE.MeshBasicMaterial({ color });
    materials.push(material);
    const mesh = new THREE.Mesh(plane, material);
    mesh.scale.set(width, height, 1);
    pivot.add(mesh);
    return mesh;
  };
  const top = (color: number, x: number, z: number, w: number, d: number, level: number) => {
    const mesh = strip(color, w / 16, d / 16);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(x / 16, 0.5 + 0.002 * level, z / 16);
  };
  top(0xcd0005, 0, 0, 16, 4, 1);
  top(0xc40004, 0, 0, 4, 16, 2);
  for (const end of [-7, 7]) {
    top(0xd33d42, end, 0, 2, 4, 3);
    top(0xd33d42, 0, end, 4, 2, 3);
  }
  for (const end of [-4, 4]) {
    // 两段扣环之间露出红色带，扣环的亮面都朝向同一光源。
    top(0xda8c0b, end, 0, 3.75, 3.75, 4);
    top(0xf6b63d, end + Math.sign(end), -1, 2, 2, 5);
    top(0xba7808, end - Math.sign(end), 0.8, 1.85, 2.1, 5);
    top(0xe49b0e, 1, end * 0.75, 2, 2, 4);
  }
  top(0xbc7707, 0, 0, 4, 4, 5);
  top(0xf4b652, 0, -1, 4, 2, 6);
  strip(0x520001, 0.25, 1).position.z = 0.502;
  strip(0x6b0004, 0.25, 0.125).position.set(0, 0.4375, 0.504);
  const left = strip(0x790003, 0.25, 1);
  left.rotation.y = -Math.PI / 2;
  left.position.x = -0.502;
  const lip = strip(0x952225, 0.25, 0.125);
  lip.rotation.y = -Math.PI / 2;
  lip.position.set(-0.504, 0.4375, 0);
  return () => {
    plane.dispose();
    for (const material of materials) material.dispose();
  };
}

const template: TemplateModule = {
  async setup(ctx: SetupContext): Promise<TemplateInstance> {
    const { THREE, stage, scene, params } = ctx;
    const win = overlayWindows(stage.fps, num(params.inDuration, 22 / 60), num(params.hold, 88 / 60), num(params.outDuration, 27 / 60));
    const from = Math.max(0, Math.round(num(params.from, 1)));
    const to = Math.max(0, Math.round(num(params.to, 64)));
    const overshoot = num(params.overshoot, 0.13);
    const root = new THREE.Group();
    scene.add(root);
    const id = str(params.item, DEFAULT_ITEM);
    const box = id === DEFAULT_ITEM ? await ctx.resources.entity('minecraft:shulker_box', { variant: 'purple', optional: true }) : null;
    let releaseWrap: (() => void) | undefined;
    if (box) {
      const pivot = new THREE.Group();
      pivot.rotation.set(Math.PI / 6, Math.PI / 4, 0);
      pivot.scale.set(BOX_SIDE, BOX_HEIGHT, BOX_SIDE);
      box.object.position.y = -0.5;
      pivot.add(box.object);
      releaseWrap = wrapBox(ctx, pivot);
      root.add(pivot);
    } else {
      const item = (await ctx.resources.item(id === DEFAULT_ITEM ? 'minecraft:purple_wool' : id)).single({ view: 'gui' });
      item.scale.setScalar(BOX_SIDE / 0.625);
      root.add(item);
    }

    // 只为用得到的位数建字形。实拍的黑色投影比游戏字自带的灰影更靠左。
    const font = fontOf(params.font);
    const glyph = (text: string) => ctx.text.create({
      text, size: FONT_PX, color: '#ffffff', align: 'left', font: { ...font, shadow: false },
    });
    const prefix = glyph('x');
    const slots = Array.from({ length: String(Math.max(from, to)).length }, () =>
      Array.from({ length: 10 }, (_, i) => glyph(String(i))),
    );
    const maxWidth = prefix.width + slots.length * Math.max(...slots[0]!.map((g) => g.width));
    const height = Math.max(prefix.height, ...slots[0]!.map((g) => g.height));
    const right = labelLeft(maxWidth) + maxWidth + 2 * FONT_PX;
    const maxScale = Math.max(1.33, 1 + overshoot);
    const k = Math.min(num(params.scale, 1), (stage.width / 2 - 12) / (right * maxScale));
    const label = ctx.compositions.create({ width: 2 * (right - LABEL_X + 20), height: height + 6 * FONT_PX });
    if (font.shadow) label.setEffects({ shadow: 0.86, shadowX: 5.6, shadowY: -9.3, shadowRadius: 2 });
    label.object.position.set(LABEL_X, LABEL_TOP - height / 2, BOX_SIDE * 1.7);
    label.scene.add(prefix.object);
    for (const row of slots) for (const g of row) label.scene.add(g.object);
    root.add(label.object);

    const boxView = { value: new THREE.Vector2() };
    const spread = { value: 0 };
    const finish = ctx.post(FINISH, {
      boxView, spread, lidEdge: { value: LID_EDGE }, wrapped: { value: box ? 1 : 0 },
      topGain: { value: new THREE.Vector3(...FACE_GAIN.top) },
      leftGain: { value: new THREE.Vector3(...FACE_GAIN.left) },
      rightGain: { value: new THREE.Vector3(...FACE_GAIN.right) },
    });

    if (typeof params.sound === 'string') ctx.audio.cue(params.sound, appearAt(win), { gain: num(params.volume, 0.4) });

    return {
      duration: win.duration,
      cutTime: null,
      update(t: number) {
        const pose = poseAt(t, win, from, to, overshoot);
        root.visible = pose.scale > 0;
        root.scale.setScalar(k * pose.scale);
        spread.value = radialSpread(t, win);
        finish.enabled = root.visible && (box !== null || spread.value > 0);
        boxView.value.set(stage.width, stage.height).multiplyScalar(1 / Math.max(0.001, k * pose.scale));
        // 同一输出帧的子帧共用读数，物体轮廓则连续采样。
        const frameTime = Math.round(t * stage.fps) / stage.fps;
        const text = quantityText(poseAt(frameTime, win, from, to, overshoot).value);
        let width = prefix.width;
        for (let i = 1; i < text.length; i++) width += slots[i - 1]![Number(text[i])]!.width;
        prefix.object.position.x = labelLeft(width) - LABEL_X;
        let x = prefix.object.position.x + prefix.width;
        for (const [i, row] of slots.entries()) {
          const digit = Number(text[i + 1]);
          for (const [j, g] of row.entries()) {
            g.object.visible = digit === j;
            g.object.position.x = x;
          }
          if (i + 1 < text.length) x += row[digit]!.width;
        }
      },
      dispose() {
        releaseWrap?.();
        label.dispose();
      },
    };
  },
};

export default template;
