// C108 三件环行。每只箱子有独立的透视相机和投影，保持平移时各自的消失点。
import type { BlockHandle, Composition, SetupContext, TemplateInstance, TemplateModule } from '@allay/template-sdk';
import { bool, fontOf, num, rgbOf, str } from '../../_lib/src/gui-kit';
import { refFrameAt, timeAtRef } from '../../_lib/src/ref-track';
import { materialCopies } from '../../_lib/src/material-copies';
import { cratePose, CUES, projectedScale, SEG, VIEW, windows } from './layout';

type Object3D = InstanceType<SetupContext['THREE']['Object3D']>;
const RAD = Math.PI / 180;

// 木桶两侧的箍带在 R1 形成了两条额外黑带。侧面只取木桶中间的木纹，顶面保留盖板纹理。
function barrelFinish(ctx: SetupContext, block: BlockHandle, model: Object3D) {
  const side = block.faceTexture('west');
  const lid = block.faceTexture('up');
  return materialCopies(ctx.THREE, model, material => {
    if (!(material instanceof ctx.THREE.MeshBasicMaterial) || !material.map) return;
    const wall = material.map === side;
    if (!wall && material.map !== lid) return;
    const key = material.customProgramCacheKey();
    const before = material.onBeforeCompile.bind(material);
    material.customProgramCacheKey = () => key + (wall ? '|crate-wall' : '|crate-lid');
    material.onBeforeCompile = (shader, renderer) => {
      before(shader, renderer);
      if (wall) shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', /* glsl */ `
        diffuseColor *= texture2D(map, vec2(vMapUv.x, .32 + .36 * vMapUv.y));
      `);
      const grade = wall
        ? 'wood *= vec3(1.39, 1.36, 1.17);'
        : 'wood = (wood - vec3(.56, .415, .24)) * 1.55 + vec3(.49, .32, .14);';
      shader.fragmentShader = shader.fragmentShader.replace('#include <color_fragment>', /* glsl */ `
        #include <color_fragment>
        vec3 wood = sRGBTransferOETF(diffuseColor).rgb;
        ${grade}
        diffuseColor.rgb = sRGBTransferEOTF(vec4(clamp(wood, 0., 1.), 1.)).rgb;
      `);
    };
  });
}

// 牌板、四周木框和金属件都附着在方块的本地坐标系里。顶面、左侧和正面的明度分别计算。
function frameCrate(ctx: SetupContext, crate: Object3D, slot: number) {
  const { THREE, params } = ctx;
  const cube = new THREE.BoxGeometry(1, 1, 1);
  const normals = cube.getAttribute('normal');
  if (!normals || !('getY' in normals)) throw new Error('BoxGeometry requires readable normals');
  const colors = new Float32Array(normals.count * 3);
  for (let i = 0; i < normals.count; i++) {
    const light = normals.getY(i) > 0 ? 1 : Math.abs(normals.getX(i)) > 0 ? 0.43 : 0.3;
    colors.fill(light, 3 * i, 3 * i + 3);
  }
  cube.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  const materials = new Map<string, InstanceType<typeof THREE.MeshBasicMaterial>>();
  function part(color: string, x: number, y: number, z: number, w: number, h: number, depth: number) {
    let material = materials.get(color);
    if (!material) {
      material = new THREE.MeshBasicMaterial({ color, vertexColors: true });
      materials.set(color, material);
    }
    const mesh = new THREE.Mesh(cube, material);
    mesh.scale.set(w, h, depth);
    mesh.position.set(x, y, z);
    crate.add(mesh);
  }

  // 正面深色牌板，木钉各四颗。顶部、左侧露出木桶的木纹。
  part('#553216', 0, 0, 0.502, 0.79, 0.77, 0.012);
  for (const sign of [-1, 1]) {
    part('#a66a37', 0, sign * 0.442, 0.501, 1, 0.116, 0.008);
    part('#a66a37', sign * 0.446, 0, 0.502, 0.108, 0.78, 0.01);
    part('#995e2f', -0.502, sign * 0.441, 0, 0.012, 0.118, 1);
    part('#79431e', -0.503, 0, sign * 0.404, 0.012, 0.77, 0.042);
    part('#89522b', sign * 0.442, 0.502, 0, 0.116, 0.009, 1);
    for (const x of [-0.28, -0.093, 0.093, 0.28]) {
      part('#a26734', x, sign * 0.311, 0.509, 0.117, 0.054, 0.012);
    }
  }
  for (const z of [-0.2, 0, 0.2]) {
    part('#603718', -0.503, 0, z, 0.011, 0.773, 0.035);
    part('#593317', 0, 0.502, z, 0.772, 0.008, 0.035);
  }
  if (slot === 1) return;
  const cap = slot === 0 ? rgbOf(params.leftTrim, '#42d1b4') : rgbOf(params.rightTrim, '#ed1035');
  for (const x of [-1, 1]) {
    for (const y of [-1, 1]) {
      for (const z of [-1, 1]) {
        // 每个角的两个水平翼和垂直折边，在俯视与侧视方向都能看见厚度。
        part(cap, 0.406 * x, 0.448 * y, 0.45 * z, 0.211, 0.127, 0.128);
        part(cap, 0.45 * x, 0.447 * y, 0.406 * z, 0.126, 0.127, 0.21);
        part(cap, 0.451 * x, 0.406 * y, 0.451 * z, 0.124, 0.211, 0.124);
        if (z > 0) part('#787068', 0.438 * x, 0.442 * y, 0.515, 0.039, 0.039, 0.007);
        if (x < 0) part('#79706a', -0.515, 0.44 * y, 0.44 * z, 0.007, 0.039, 0.039);
      }
    }
  }
}

async function emblem(ctx: SetupContext, crate: Object3D, slot: number, size: number) {
  const { params } = ctx;
  const ink = rgbOf(params.ink, '#c8c1bc');
  if (slot === 1) {
    const mark = ctx.text.create({
      text: str(params.label, '?'), font: fontOf(params.font), color: ink, align: 'center', size: 4 * size,
    });
    mark.object.scale.setScalar(Math.min(0.33 / Math.max(mark.width, 1), 0.5 / Math.max(mark.height, 1)));
    mark.object.position.set(0.025, -0.022, 0.518);
    crate.add(mark.object);
    return;
  }
  const id = slot === 0 ? str(params.leftMark, 'minecraft:bow') : str(params.rightMark, 'minecraft:iron_sword');
  if (!id.trim()) return;
  // 箱面上的平面印记。使用资源模型的正面和合成调色，随牌板一同透视缩短。
  const item = (await ctx.resources.item(id)).single({ view: 'gui', glint: false });
  const side = Math.ceil(42 * size);
  const stamp = ctx.compositions.create({ width: side, height: side });
  item.scale.setScalar(side);
  stamp.scene.add(item);
  stamp.setEffects({ brightness: 0.94, contrast: -0.35, tint: 1, tintColor: Number.parseInt(ink.slice(1), 16) });
  stamp.object.scale.setScalar((slot === 0 ? 0.54 : 0.45) / side);
  stamp.object.position.set(slot === 0 ? 0.008 : -0.025, -0.028, 0.518);
  crate.add(stamp.object);
  return stamp;
}

async function buildCrate(ctx: SetupContext, id: string, slot: number, size: number) {
  const { THREE, params } = ctx;
  const side = Math.ceil(146 * size);
  const layer = ctx.compositions.create({ width: side, height: side });
  const fov = 2 * Math.atan(side / (2 * size * VIEW.edge * VIEW.distance)) / RAD;
  const camera = new THREE.PerspectiveCamera(fov, 1, 0.1, 12);
  camera.position.z = VIEW.distance;
  layer.setCamera(camera);
  const crate = new THREE.Group();
  const pitch = VIEW.pitch * num(params.flatten, 0.42) / 0.42;
  crate.rotation.set(pitch * RAD, VIEW.yaw * RAD, 0);
  const block = await ctx.resources.block(id, { shading: true, optional: true });
  let stamp: Composition | undefined;
  let wood: ReturnType<typeof barrelFinish> | undefined;
  if (block) {
    const model = block.single();
    crate.add(model);
    if (id === 'minecraft:barrel' && bool(params.details, true)) {
      wood = barrelFinish(ctx, block, model);
      frameCrate(ctx, crate, slot);
      stamp = await emblem(ctx, crate, slot, size);
    }
  } else {
    const handle = await ctx.resources.item(id);
    const item = handle.single({ view: 'model' });
    if (handle.kind === 'item') item.scale.z = num(params.thickness, 1);
    crate.add(item);
  }
  layer.scene.add(crate);
  layer.setEffects({
    blur: (wood ? 0.38 : 1.05) * size, shadow: num(params.shadow, 0.55),
    shadowX: 1.4 * size, shadowY: -1.5 * size, shadowRadius: 12 * size,
  });
  ctx.scene.add(layer.object);
  return { slot, layer, stamp, wood };
}

const template: TemplateModule = {
  async setup(ctx: SetupContext): Promise<TemplateInstance> {
    const { params, stage } = ctx;
    const win = windows(stage.fps, params);
    const radius = num(params.radius, 78);
    const scale = num(params.scale, 1);
    const unit = Math.min(stage.height / 360, stage.width / (42 + 251 * radius / 78 + 116 * scale));
    const crates: Awaited<ReturnType<typeof buildCrate>>[] = [];
    for (let slot = 0; slot < 3; slot++) {
      const id = str(params[`item${slot + 1}`], 'minecraft:barrel');
      if (id.trim()) crates.push(await buildCrate(ctx, id, slot, unit * scale));
    }
    if (typeof params.sound === 'string' && crates.length) {
      for (const frame of CUES) {
        ctx.audio.cue(params.sound, timeAtRef(frame, win, SEG), { gain: num(params.volume, 0.4) });
      }
    }
    return {
      duration: win.duration,
      cutTime: null,
      update(t) {
        const frame = refFrameAt(t, win, SEG);
        for (const { slot, layer, wood } of crates) {
          const pose = cratePose(slot, frame, radius);
          layer.object.visible = pose.scale > 0;
          if (!layer.object.visible) continue;
          const projected = projectedScale(slot, pose.scale, !!wood);
          const x = pose.x - 1.15 * projected.x * scale;
          const y = pose.y - 4.3 * projected.y * scale;
          layer.object.position.set((x - 320) * unit, (180 - y) * unit, slot);
          layer.object.scale.set(projected.x, projected.y, 1);
        }
      },
      dispose() {
        for (const { layer, stamp, wood } of crates) {
          wood?.dispose();
          layer.dispose();
          stamp?.dispose();
        }
      },
    };
  },
};
export default template;
