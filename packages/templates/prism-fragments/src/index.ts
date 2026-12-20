import type { TemplateModule } from '@allay/template-sdk';
import { num, str } from '../../_lib/src/gui-kit';
import { refFrameAt, timeAtRef } from '../../_lib/src/ref-track';
import { overlayWindows } from '../../_lib/src/timing';
import { cutModel } from './cut';
import { fracture, SHARDS } from './fracture';
import { BREAK, bucketPose, sceneUnit, SEG, SHADOW, SIZE } from './layout';
import { FLIGHT, flightAt, shardScale } from './motion';

const template: TemplateModule = {
  async setup(ctx) {
    const { THREE, stage, scene, params } = ctx;
    const win = overlayWindows(stage.fps, num(params.inDuration, 1), num(params.hold, 16 / 60), num(params.outDuration, 78 / 60));
    const scale = num(params.scale, 1);
    const unit = sceneUnit(stage.width, stage.height) * scale;
    const size = SIZE * unit;
    const seed = num(params.seed, 27);
    const spread = num(params.radius, 70) / 70;
    const rim = new THREE.Color(str(params.crackColor, '#FFFFFF'));
    const item = await ctx.resources.item(str(params.item, 'minecraft:axolotl_bucket'));
    const whole = item.single({ view: 'gui' });
    // 第 60 帧额头、浅灰桶壁、蓝水面与原版的中位色差。保持多层和染色材质的相对明暗。
    const corrected = new Set<InstanceType<typeof THREE.MeshBasicMaterial>>();
    whole.traverse((node) => {
      if (!(node instanceof THREE.Mesh)) return;
      const materials = Array.isArray(node.material) ? node.material : [node.material];
      for (const material of materials) {
        if (material instanceof THREE.MeshBasicMaterial && !corrected.has(material)) {
          corrected.add(material);
          const c = material.color;
          c.setRGB(c.r * 0.964, c.g * 0.947, c.b * 0.979);
        }
      }
    });

    const pattern = fracture(num(params.pieces, SHARDS.length), seed);
    const shards = cutModel(THREE, whole, pattern);
    const debris = new THREE.Group();
    for (const { root } of shards) {
      root.scale.setScalar(size / 24);
      debris.add(root);
    }
    whole.scale.setScalar(size);
    // 柔影在物件附近最强。散开后碎片直接进主场景，保留画面四边的飞出空间。
    const span = Math.min(size * 1.95, 0.92 * Math.sqrt(stage.width * stage.height));
    const local = ctx.compositions.create({ width: span, height: span });
    local.scene.add(whole, debris);
    scene.add(local.object);
    const axis = new THREE.Vector3();
    const normal = new THREE.Vector3();
    const gain = num(params.volume, 0.5);
    if (typeof params.sound === 'string') ctx.audio.cue(params.sound, timeAtRef(5, win, SEG), { gain });
    if (typeof params.breakSound === 'string') ctx.audio.cue(params.breakSound, timeAtRef(BREAK, win, SEG), { gain });

    return {
      duration: win.duration,
      cutTime: null,
      update(t) {
        const f = refFrameAt(t, win, SEG);
        const pose = bucketPose(f);
        const softUntil = BREAK + Math.max(0, Math.min(6, (span / (2 * unit) - SIZE / 2) / (9 * spread)));
        const soft = !pose.broken || f < softUntil;
        const parent = soft ? local.scene : scene;
        if (debris.parent !== parent) parent.add(debris);
        local.object.visible = pose.visible && soft;
        whole.visible = pose.visible && !pose.broken;
        debris.visible = pose.visible && pose.broken;
        if (!pose.visible) return;

        const rise = Math.max(0, (pose.y - 150) / 116);
        const offset = Math.max(0, scale - 1) * SIZE * 0.5 * rise;
        local.object.position.set(pose.x * unit, -(pose.y + offset - Math.min(1.7, Math.max(0, (14 - f) * .19))) * stage.height / 360, 0);
        if (soft) {
          local.setEffects({
            ...SHADOW,
            shadow: SHADOW.shadow * Math.min(1, (softUntil - f) / Math.max(1, softUntil - BREAK)),
            shadowRadius: SHADOW.shadowRadius * unit,
          });
        }
        if (!pose.broken) return;

        const fragmentSize = (size / 24) * (pattern === SHARDS ? shardScale(f) : 1);
        for (const [i, part] of shards.entries()) {
          const state = flightAt(pattern[i]!, i, f, seed, spread);
          const { root, lights } = part;
          root.visible = state.visible;
          if (!root.visible) continue;
          root.scale.setScalar(fragmentSize);
          root.position.set((state.x - 320) * unit, (180 - state.y) * unit, 0);
          axis.set(Math.cos(state.axis), Math.sin(state.axis), FLIGHT.tilt * Math.sin(2 * state.axis)).normalize();
          root.quaternion.setFromAxisAngle(axis, state.spin);
          normal.set(0, 0, 1).applyQuaternion(root.quaternion);
          const diffuse = FLIGHT.ambient + (1 - FLIGHT.ambient) * Math.abs(normal.z);
          const glint = FLIGHT.highlight * Math.max(0, 0.76 * normal.z + 0.65 * normal.y) ** 14;
          for (const { color, base } of lights) {
            color.copy(base).multiplyScalar(diffuse);
            color.setRGB(color.r + rim.r * glint, color.g + rim.g * glint, color.b + rim.b * glint);
          }
        }
      },
      dispose() {
        // 拆下后即使当前帧已切到主场景，也要释放切出来的几何体和克隆材质。
        debris.parent?.remove(debris);
        debris.traverse(o => {
          if (!(o instanceof THREE.Mesh)) return;
          o.geometry.dispose();
          for (const mat of Array.isArray(o.material) ? o.material : [o.material]) mat.dispose();
        });
        local.dispose();
      },
    };
  },
};

export default template;
