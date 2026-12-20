// C216 掉落物阵雨。按实测轨迹取样，几何和贴图始终使用用户选择的物品。
import type { TemplateModule } from '@allay/template-sdk';
import { num, str } from '../../_lib/src/gui-kit';
import { materialCopies } from '../../_lib/src/material-copies';
import { trackedItem } from '../../_lib/src/item-track';
import { itemMap } from '../../_lib/src/split-item';
import { arrangeRain, rainAt, rainCapacity, rainTiming, TAIL } from './layout';

const template: TemplateModule = {
  async setup(ctx) {
    const { THREE, stage, params } = ctx;
    const timing = rainTiming(stage.fps, num(params.inDuration, 0.242), num(params.hold, 6.767), num(params.outDuration, 0.392), num(params.tail, TAIL));
    const k = stage.height / 360;
    const scale = num(params.scale, 1);
    const speed = num(params.speed, 1);
    const rng = ctx.random('rain');
    const tracks = arrangeRain(num(params.density, 1), () => rng.next());
    const capacity = rainCapacity(tracks, speed);
    const handle = await ctx.resources.item(str(params.item1, '').trim() || 'minecraft:totem_of_undying');
    const thickness = num(params.thickness, 1);
    const shadow = num(params.shadow, 0.25);
    const flat = itemMap(ctx, handle);
    const map = shadow > 0 ? flat : null;
    // 只把借到的单层贴图用于柔影。组合模型仍用完整的几何投影。
    const plane = map ? new THREE.PlaneGeometry(1.36, 1.36) : null;
    const soft = map ? new THREE.ShaderMaterial({
      uniforms: { icon: { value: map }, strength: { value: shadow } },
      transparent: true, depthWrite: false,
      vertexShader: /* glsl */ `
        varying vec2 localUV;
        void main() {
          localUV = position.xy + 0.5;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D icon;
        uniform float strength;
        varying vec2 localUV;
        void main() {
          float sum = 0.0;
          for (int y = -2; y <= 2; ++y) {
            for (int x = -2; x <= 2; ++x) {
              vec2 p = localUV + vec2(float(x), float(y)) * 0.061;
              if (all(greaterThanEqual(p, vec2(0.0))) && all(lessThanEqual(p, vec2(1.0))))
                sum += texture2D(icon, p).a * float((3 - abs(x)) * (3 - abs(y)));
            }
          }
          gl_FragColor = vec4(0.0, 0.0, 0.0, strength * sum / 81.0);
        }`,
    }) : null;
    const gap = Math.min(112 * k, 8 * Math.max(stage.width, stage.height) / capacity);
    const slots = Array.from({ length: capacity }, (_, i) => {
      const z = (i - capacity) * gap;
      const mesh = flat ? handle.single() : null;
      const materials: InstanceType<typeof THREE.MeshBasicMaterial>[] = [];
      const copies = mesh ? materialCopies(THREE, mesh, material => {
        if (material instanceof THREE.MeshBasicMaterial) {
          material.transparent = true;
          materials.push(material);
        }
      }) : null;
      if (mesh) ctx.scene.add(mesh);
      const item = mesh ? null : trackedItem(ctx, handle, { spriteTilt: 0, restYaw: 0, unit: k, thickness, shadow: soft ? 0 : shadow, z });
      const shade = plane && soft ? new THREE.Mesh(plane, soft) : null;
      if (shade) {
        shade.position.z = z - gap / 2;
        ctx.scene.add(shade);
      }
      return { item, shade, mesh, materials, copies, z };
    });
    const hide = { x: 0, y: 0, scale: 0, tilt: 0, width: 1 };
    if (typeof params.sound === 'string') ctx.audio.cue(params.sound, 1 / stage.fps, { gain: num(params.volume, 0.4) });
    return {
      duration: timing.duration,
      cutTime: null,
      update(t) {
        const poses = rainAt(tracks, timing.frame(t), speed, scale);
        slots.forEach(({ item, shade, mesh, materials, z }, i) => {
          const pose = poses[i];
          if (shade) shade.visible = !!pose && pose.opacity > 0.5;
          if (mesh) mesh.visible = !!pose;
          if (!pose) {
            item?.update(hide);
            return;
          }
          const x = (pose.x / 640 - 0.5) * stage.width;
          const y = (180 - pose.y) * k;
          if (mesh) {
            mesh.position.set(x, y, z);
            mesh.scale.set(k * pose.size, k * pose.size, k * pose.size * thickness);
            for (const material of materials) material.opacity = pose.opacity;
          }
          item?.update({ x, y, scale: pose.size, tilt: 0, width: 1 });
          if (shade) {
            shade.position.set(x, y, shade.position.z);
            shade.scale.setScalar(k * pose.size);
          }
        });
      },
      dispose() {
        for (const { item, shade, mesh, copies } of slots) {
          if (mesh) ctx.scene.remove(mesh);
          copies?.dispose();
          if (shade) ctx.scene.remove(shade);
          item?.dispose();
        }
        plane?.dispose();
        soft?.dispose();
      },
    };
  },
};

export default template;
