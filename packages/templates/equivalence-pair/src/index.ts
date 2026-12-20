// C205 等价对照 allay.builtin.equivalence-pair（docs/templates/equivalence-pair.md）。
// 左边一件物品带数量字弹出来，接着“=”，再是右边的一件（方块画成透视下的立体方块）带数量字，排成一道“A ×1 = B ×2”；
// 最后整道算式绕画面中间越缩越快地收没。轨迹按参考片逐帧量（见 layout.ts）。
// 只用公开的模板接口：THREE 和所有辅助函数都从 ctx 拿，只从 template-sdk 做类型导入（04-templates.md 4.9）。
import type { SetupContext, TemplateInstance, TemplateModule } from '@allay/template-sdk';
import { fontOf, num, str } from '../../_lib/src/gui-kit';
import { refPoint } from '../../_lib/src/multi-item';
import { lerpKeys, refDurations, refFrameAt, timeAtRef, type Keys } from '../../_lib/src/ref-track';
import { overlayWindows } from '../../_lib/src/timing';
import { barrelLight, CUBE, EQUALS, EQUALS_S, EXIT_S, LEFT, LEFT_S, PIVOT, RIGHT, RIGHT_S, SEG } from './layout';

type Object3D = InstanceType<SetupContext['THREE']['Object3D']>;

const template: TemplateModule = {
  async setup(ctx: SetupContext): Promise<TemplateInstance> {
    const { THREE, scene, stage, params } = ctx;
    const times = refDurations(SEG);
    const win = overlayWindows(stage.fps, num(params.inDuration, times.inDuration), num(params.hold, times.hold), num(params.outDuration, times.outDuration));
    const H = stage.height;
    const k = Math.min((H / 1080) * num(params.scale, 1), (stage.width - 64) / 940);
    const font = fontOf(params.font);
    const own: { dispose(): void }[] = [];

    // 整道算式挂在 PIVOT 上（收起时整体缩放），各部分按相对 PIVOT 的偏移摆
    // 透视相机：z = 0 平面正好填满画面（平面物品、字和“=”的位置和正交时一样），方块才有参考片里的透视
    ctx.setCamera(ctx.createStageCamera({ fov: CUBE.fov }));
    const root = new THREE.Group();
    const [px, py] = refPoint(PIVOT.x, PIVOT.y, H);
    root.position.set(px, py, 0);
    scene.add(root);
    const at = (o: Object3D, x: number, y: number) => {
      o.position.set((x - PIVOT.x) * k, (PIVOT.y - y) * k, 0);
      root.add(o);
    };

    // 一件物品加数量字：组的原点在图标中心，弹出时整组缩放
    const part = async (id: string, count: number, spec: typeof LEFT) => {
      const g = new THREE.Group();
      // 两边从同一高度冒出。透视方块的中心在停留时更低，偏移也要跟着弹出曲线缩放。
      const origin = new THREE.Group();
      at(origin, spec.x, LEFT.y);
      g.position.y = (LEFT.y - spec.y) * k;
      origin.add(g);
      const handle = await ctx.resources.item(id);
      // 方块（模型是立方体的）按参考片画成透视下的立体方块：转一点露出左面和顶面；平面物品照物品栏画
      const model = handle.single({ view: 'model' });
      const box = new THREE.Box3().setFromObject(model);
      if (box.max.z - box.min.z > 0.5) {
        model.rotation.set(CUBE.pitch, CUBE.yaw, CUBE.roll, 'ZXY');
        model.scale.set(CUBE.width * k, CUBE.height * k, CUBE.depth * k);
        model.position.set(CUBE.dx * k, -CUBE.dy * k, -CUBE.setback * k);
        if (id === 'minecraft:barrel' && model instanceof THREE.Mesh) {
          const colors = model.geometry.getAttribute('color');
          if (colors) {
            for (let i = 0; i < colors.count; i++) {
              const [red, green, blue] = barrelLight(colors.getY(i));
              colors.setXYZ(i, colors.getX(i) * red, colors.getY(i) * green, colors.getZ(i) * blue);
            }
            colors.needsUpdate = true;
          }
        }
        g.add(model);
      } else {
        const item = handle.single({ view: 'gui' });
        item.scale.setScalar(spec.size * k);
        // 物品挤出厚度为 1/16 格。让正面落在 z=0，消除透视带来的半像素横移。
        if (id === 'minecraft:emerald' && item instanceof THREE.Mesh && item.material instanceof THREE.MeshBasicMaterial) {
          item.position.z = -spec.size * k / 32;
          item.material.color.setRGB(1.13, 1.26, 1.02);
        }
        g.add(item);
      }
      if (count > 0) {
        const t = ctx.text.create({ text: `x${Math.round(count)}`, size: spec.count.px * k, align: 'left', font });
        t.object.position.set((spec.count.x - spec.x) * k, (spec.y - spec.count.y) * k, 1);
        // 数量是前景标注，旋转后的近角不能截掉 x 或数字。
        t.object.traverse((node) => {
          if (!(node instanceof THREE.Mesh)) return;
          node.renderOrder = 2;
          if (node.material instanceof THREE.MeshBasicMaterial) node.material.depthTest = false;
        });
        g.add(t.object);
      }
      return origin;
    };
    const left = await part(str(params.item1, 'minecraft:emerald'), num(params.count1, 1), LEFT);
    const right = await part(str(params.item2, 'minecraft:barrel'), num(params.count2, 2), RIGHT);

    // “=”：两道白杠
    const equals = new THREE.Group();
    const barGeo = new THREE.PlaneGeometry(EQUALS.width * k, EQUALS.bar * k);
    const barMat = new THREE.MeshBasicMaterial({ color: str(params.equalsColor, '#FFFFFF'), transparent: true });
    own.push(barGeo, barMat);
    for (const s of [-1, 1]) {
      const bar = new THREE.Mesh(barGeo, barMat);
      bar.position.set((EQUALS.x - 960) * k, (540 - EQUALS.y + (s * EQUALS.gap) / 2) * k, 0);
      equals.add(bar);
    }
    at(equals, 960, 540);

    if (typeof params.sound === 'string') {
      for (const keys of [LEFT_S, EQUALS_S, RIGHT_S]) ctx.audio.cue(params.sound, timeAtRef(keys[1]![0], win, SEG), { gain: num(params.volume, 0.4) });
    }

    const pop = (o: Object3D, keys: Keys, f: number) => {
      const s = lerpKeys(keys, f);
      o.visible = s > 0;
      o.scale.setScalar(Math.max(s, 1e-6));
    };

    return {
      duration: win.duration,
      cutTime: null,
      update(t: number) {
        root.visible = t > win.in.start && t < win.out.end;
        if (!root.visible) return;
        const f = refFrameAt(t, win, SEG);
        pop(left, LEFT_S, f);
        pop(equals, EQUALS_S, f);
        pop(right, RIGHT_S, f);
        const e = lerpKeys(EXIT_S, f);
        root.visible = e > 0;
        root.scale.setScalar(Math.max(e, 1e-6));
      },
      dispose() {
        for (const o of own) o.dispose();
      },
    };
  },
};

export default template;
