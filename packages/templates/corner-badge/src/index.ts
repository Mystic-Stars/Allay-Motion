// 087 角标 allay.builtin.corner-badge（docs/templates/corner-badge.md）。叠加层：角落里一个物品弹出来，
// 像地上的掉落物那样慢慢自转、上下浮动（转速和浮动照游戏），旁边一行小字从物品后面滑出来；退出时文字先收、物品缩没。
// 物品用游戏的物品模型（ItemHandle.single()，平面物品有 1/16 的厚度），透视相机看得出转动；也可以换成一张自己的图。
import type { SetupContext, TemplateInstance, TemplateModule } from '@allay/template-sdk';
import { overlayWindows, progress } from '../../_lib/src/timing';
import { fontOf, num, rgbOf, str } from '../../_lib/src/gui-kit';
import { cuePosition } from '../../_lib/src/particle-sprites';
import { containSize, loadImage } from '../../_lib/src/channel-image';
import { fallbackBlockColor } from '../../_lib/src/channel-blocks';
import { badgeLayout, badgeState, bobLift, spinAngle, TEXT_SCALE, toCorner } from './layout';

type Three = SetupContext['THREE'];

/** 方块按小方块画：边长是物品的 0.7，略微前倾看得见顶面 */
const BLOCK_SCALE = 0.7;
const BLOCK_TILT = 0.35;

const template: TemplateModule = {
  async setup(ctx: SetupContext): Promise<TemplateInstance> {
    const { THREE, stage, params } = ctx;
    const win = overlayWindows(stage.fps, num(params.inDuration, 0.5), num(params.hold, 5), num(params.outDuration, 0.4));
    const short = Math.min(stage.width, stage.height);
    const S = short * Math.max(0.01, num(params.size, 0.18));
    const margin = short * Math.max(0, num(params.margin, 0.05));
    const spin = Math.max(0, num(params.spin, 1));
    const bob = Math.max(0, num(params.bob, 1));
    const L = badgeLayout(stage.width, stage.height, toCorner(params.corner), S, margin, bob);

    ctx.setCamera(ctx.createStageCamera({ fov: 30 }));
    // pivot：位置和弹出的缩放；spinner：自转；里面是物品本身
    const pivot = new THREE.Group();
    const spinner = new THREE.Group();
    pivot.add(spinner);
    ctx.scene.add(pivot);
    const own: { geometry: InstanceType<Three['BufferGeometry']>; material: InstanceType<Three['Material']> }[] = [];
    const plane = (w: number, h: number, material: InstanceType<Three['MeshBasicMaterial']>) => {
      const geometry = new THREE.PlaneGeometry(w, h);
      own.push({ geometry, material });
      const mesh = new THREE.Mesh(geometry, material);
      spinner.add(mesh);
    };

    const image = await loadImage(ctx, params.image);
    const itemId = str(params.item, 'minecraft:diamond') || 'minecraft:diamond';
    if (image) {
      const fit = containSize(image.aspect, S, S);
      plane(fit.width, fit.height, new THREE.MeshBasicMaterial({ map: image.texture, transparent: true, side: THREE.DoubleSide, depthWrite: false }));
    } else {
      const handle = await ctx.resources.item(itemId, { optional: true });
      if (handle) {
        const obj = handle.single();
        if (handle.kind === 'block') {
          const tilt = new THREE.Group();
          tilt.rotation.x = BLOCK_TILT;
          obj.scale.setScalar(S * BLOCK_SCALE);
          tilt.add(obj);
          spinner.add(tilt);
        } else {
          obj.scale.setScalar(S);
          spinner.add(obj);
        }
      } else {
        // 没有这个物品的贴图：一块纯色的方片（带染料名、矿物名的取近似色）
        plane(S * 0.8, S * 0.8, new THREE.MeshBasicMaterial({ color: fallbackBlockColor(itemId), side: THREE.DoubleSide }));
      }
    }

    // 文字：在物品朝画面中间那一边；放不下时整体缩小
    const labelValue = str(params.label, '').replace(/\n/g, ' ');
    const label =
      labelValue.trim() === ''
        ? null
        : ctx.text.create({ text: labelValue, size: S * TEXT_SCALE, color: rgbOf(params.labelColor, '#FFFFFF'), align: L.align === 'left' ? 'left' : 'right', font: { ...fontOf(params.labelFont) } });
    if (label) {
      label.object.scale.setScalar(Math.min(1, L.labelMax / Math.max(1, label.width)));
      ctx.scene.add(label.object);
    }
    const toward = L.align === 'left' ? -1 : 1;

    if (typeof params.sound === 'string') ctx.audio.cue(params.sound, win.in.start, { gain: num(params.volume, 0.5), position: cuePosition(stage, L.x, L.y) });

    return {
      duration: win.duration,
      cutTime: null,
      update(t: number) {
        const s = badgeState(progress(t, win.in), progress(t, win.out));
        pivot.visible = s.scale > 0;
        pivot.scale.setScalar(Math.max(1e-4, s.scale));
        pivot.position.set(L.x, L.y + bobLift(t, bob, 0) * S, 0);
        spinner.rotation.y = spinAngle(t, spin, 0);
        if (label) {
          label.object.visible = s.text > 0;
          label.object.position.set(L.labelX + toward * s.textShift * S, L.labelY, 0);
          label.setOpacity(s.text);
        }
      },
      dispose() {
        for (const o of own) {
          o.geometry.dispose();
          o.material.dispose();
        }
      },
    };
  },
};

export default template;
