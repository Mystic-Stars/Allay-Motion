import type { SetupContext, TemplateModule } from '@allay/template-sdk';
import { num, str } from '../../_lib/src/gui-kit';
import { refDurations, refFrameAt, timeAtRef } from '../../_lib/src/ref-track';
import { overlayWindows } from '../../_lib/src/timing';
import { chargeFit, CUES, mergePose, PLUS, SEG } from './layout';

const DEG = Math.PI / 180;
type Pose = ReturnType<typeof mergePose>;

async function input(ctx: SetupContext, id: string, powder: boolean, unit: number) {
  const { params } = ctx;
  const handle = await ctx.resources.item(id);
  const model = handle.single({ view: 'model' });
  const tinted = powder && id === 'minecraft:gunpowder';
  // 原版火药墨迹宽 12、高 11 像素；自制原料的包围框为 68×74。三叉戟占格内 15×15。
  const width = tinted ? 90.5 : powder ? 98 : 80.5;
  const height = tinted ? 106.6 : width;
  model.scale.set(width * unit, height * unit, width * unit * (handle.kind === 'item' ? num(params.thickness, 2) : 1));
  model.rotation.y = num(params.yaw, 0) * DEG;
  const extent = 180 * unit;
  const layer = ctx.compositions.create({ width: extent, height: extent });
  layer.scene.add(model);
  layer.setEffects({
    shadow: num(params.shadow, 0.4), shadowX: 3 * unit, shadowY: -3 * unit, shadowRadius: 0,
    ...(tinted ? {
      brightness: 0.28, contrast: 0.95, tint: 1,
      tintColor: Number.parseInt(str(params.powderColor, '#18CD11').slice(1), 16),
    } : {}),
  });
  ctx.scene.add(layer.object);
  return layer;
}

// 实体自带充能层。按各部件自己的中心调整外扩，保持原模型、贴图和滚动控制量。
async function chargedMob(ctx: SetupContext, unit: number) {
  const { THREE, params, scene } = ctx;
  const entity = await ctx.resources.entity('minecraft:creeper', { variant: 'charged', optional: true });
  if (!entity) return null;
  const actor = new THREE.Group();
  actor.rotation.set(30 * DEG, -45 * DEG, 0);
  entity.object.position.y = -13 / 16 - 0.001;
  actor.add(entity.object);
  entity.object.traverse((node) => {
    if (!(node instanceof THREE.Mesh)) return;
    const part = node.parent?.name;
    const fit = chargeFit(part);
    const material = node.material;
    if (material instanceof THREE.ShaderMaterial) {
      // R1 正脸与右面都偏暗，顶面偏亮。主光朝向相机左上，三个面照度约为 .72、.52、.91。
      const key = material.uniforms.light0?.value;
      const fill = material.uniforms.light1?.value;
      if (key instanceof THREE.Vector3 && fill instanceof THREE.Vector3) {
        key.set(-.24, .47, .88).normalize();
        fill.set(0, 0, -1);
      }
      if (part?.endsWith('_leg')) node.position.y = -fit.lift;
      return;
    }
    if (!(material instanceof THREE.MeshBasicMaterial) || material.blending !== THREE.AdditiveBlending) return;
    node.scale.set(fit.width, fit.height, part === 'body' ? 5.6 / 8 : fit.width);
    node.position.y = fit.center * (1 - fit.height) - fit.lift;
    // 同一面只参与一次投影，避免透过外壳把背面滚动贴图也加在轮廓上。
    material.side = THREE.FrontSide;
  });

  // 电流在轮廓外是亮青白，叠在实体上时较淡。背层和正面共享实体的滚动贴图。
  const rim = ctx.compositions.create({ width: 150 * unit, height: 265 * unit });
  const shell = actor.clone();
  shell.traverse((node) => {
    if (!(node instanceof THREE.Mesh)) return;
    const material = node.material;
    if (material instanceof THREE.MeshBasicMaterial && material.blending === THREE.AdditiveBlending) {
      const rimMaterial = material.clone();
      if (!(rimMaterial instanceof THREE.MeshBasicMaterial)) return;
      rimMaterial.color.setRGB(1, 1, 1);
      node.material = rimMaterial;
      material.color.setRGB(.08, .3, .135);
    } else {
      node.visible = false;
    }
  });
  rim.scene.add(shell);
  rim.setEffects({ brightness: .59, tint: .98, tintColor: Number.parseInt(str(params.chargeColor, '#B2EEFF').slice(1), 16) });
  rim.object.position.z = -150 * unit;
  scene.add(rim.object, actor);
  return {
    update(pose: Pose) {
      actor.visible = rim.object.visible = pose.block > 0;
      const scale = pose.block * unit;
      actor.scale.setScalar(scale);
      shell.scale.setScalar(scale);
      actor.position.y = shell.position.y = -scale * 0.018;
      entity.setPose({ controls: { age: pose.age } });
    },
    dispose() {
      scene.remove(actor);
      rim.dispose();
    },
  };
}

const template: TemplateModule = {
  async setup(ctx) {
    const { THREE, stage, scene, params } = ctx;
    const defaults = refDurations(SEG);
    const win = overlayWindows(stage.fps, num(params.inDuration, defaults.inDuration), num(params.hold, defaults.hold), num(params.outDuration, defaults.outDuration));
    const unit = Math.min(stage.height / 360, stage.width / 322) * num(params.scale, 1);
    const powder = await input(ctx, str(params.item1, 'minecraft:gunpowder'), true, unit);
    const trident = await input(ctx, str(params.item2, 'minecraft:trident'), false, unit);
    const mob = await chargedMob(ctx, unit);

    const plus = new THREE.Group();
    const white = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const bar = new THREE.PlaneGeometry(PLUS.size, PLUS.stroke);
    const vertical = new THREE.Mesh(bar, white);
    vertical.rotation.z = Math.PI / 2;
    plus.add(new THREE.Mesh(bar, white), vertical);
    scene.add(plus);

    const gain = num(params.volume, 0.4);
    if (typeof params.sound === 'string') {
      for (const n of [CUES.powder, CUES.plus, CUES.trident]) ctx.audio.cue(params.sound, timeAtRef(n, win, SEG), { gain });
    }
    if (typeof params.mergeSound === 'string') ctx.audio.cue(params.mergeSound, timeAtRef(CUES.charge, win, SEG), { gain });

    function place(object: InstanceType<SetupContext['THREE']['Object3D']>, p: Pose['powder'], factor: number) {
      object.visible = p.scale > 0;
      object.position.set((p.x - 320) * unit, (180 - p.y) * unit, 0);
      object.scale.setScalar(p.scale * factor);
    }

    return {
      duration: win.duration,
      cutTime: null,
      update(t: number) {
        const frame = Math.max(SEG.inStart, Math.min(SEG.outEnd, refFrameAt(t, win, SEG)));
        const pose = mergePose(frame);
        place(powder.object, pose.powder, 1);
        place(trident.object, pose.trident, 1);
        place(plus, pose.plus, unit);
        mob?.update(pose);
      },
      dispose() {
        powder.dispose();
        trident.dispose();
        mob?.dispose();
        scene.remove(plus);
        bar.dispose();
        white.dispose();
      },
    };
  },
};

export default template;
