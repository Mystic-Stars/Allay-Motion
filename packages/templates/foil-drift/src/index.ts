// C103 纸片浮光。模型和光晕共用一组变换，地影只跟随缩放和高度。
import type { SetupContext, TemplateInstance, TemplateModule } from '@allay/template-sdk';
import { num, str } from '../../_lib/src/gui-kit';
import { refFrameAt, timeAtRef } from '../../_lib/src/ref-track';
import { itemMap } from '../../_lib/src/split-item';
import { overlayWindows } from '../../_lib/src/timing';
import { equipment } from './armor';
import { blurGrid, flareTexture, haloTexture, rasterFaces, texturePixels, type HaloFace } from './halo';
import { HALO, ITEMS, SEG, VIEW, itemPose } from './layout';

type Object3D = InstanceType<SetupContext['THREE']['Object3D']>;
type Material = InstanceType<SetupContext['THREE']['MeshBasicMaterial']>;

interface Entry {
  index: number;
  group: Object3D;
  shadow: Object3D;
  shadowMat: Material;
  flare: Material | null;
}

// 普通物品仍用引擎的立体模型。单层图标的正面只用来估算背光的颜色。
async function ordinaryItem(ctx: SetupContext, id: string) {
  const handle = await ctx.resources.item(id);
  const model = handle.single({ view: 'model' });
  const size = 116;
  model.scale.setScalar(size);
  model.rotation.set(VIEW.pitch, 0, 0);
  const px = texturePixels(itemMap(ctx, handle));
  const faces: HaloFace[] = [];
  if (px) {
    const w = size / 2;
    const h = w * Math.cos(VIEW.pitch);
    faces.push({
      corners: [[-w, h, 0], [w, h, 0], [w, -h, 0], [-w, -h, 0]],
      uv: [[0, 0], [px.w, 0], [px.w, px.h], [0, px.h]],
      normal: [0, 0, 1],
    });
  }
  return { model, faces, px, slot: '', tinted: false };
}

function shadowTexture(ctx: SetupContext) {
  const { THREE } = ctx;
  const size = 96;
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const radius = Math.hypot(x + 0.5 - size / 2, y + 0.5 - size / 2) / (size / 2);
      const edge = Math.max(0, (radius - 0.65) / 0.35);
      data[(y * size + x) * 4 + 3] = Math.round(255 * Math.exp(-5 * edge * edge));
    }
  }
  const texture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

const template: TemplateModule = {
  async setup(ctx: SetupContext): Promise<TemplateInstance> {
    const { THREE, scene, stage, params } = ctx;
    const win = overlayWindows(stage.fps, num(params.inDuration, 39 / 60), num(params.hold, 126 / 60), num(params.outDuration, 23 / 60));
    // 峰值时保留两侧背光和地影的空间，避免放大后裁掉外侧护肩。
    const requested = Math.min(stage.width / 640, stage.height / 360) * num(params.scale, 1);
    const k = Math.min(requested, stage.width / 548, stage.height / 268);
    const highlights = num(params.highlights, 1);
    const quad = new THREE.PlaneGeometry(1, 1);
    const shadowMap = shadowTexture(ctx);
    const own: { dispose(): void }[] = [quad, shadowMap];
    const entries: Entry[] = [];

    const lamp = new THREE.PointLight(0xffffff, 2.15, 0, 0);
    lamp.position.set(-95 * k, 170 * k, 335 * k);
    scene.add(lamp, new THREE.AmbientLight(0xfffaff, 1.63));

    for (const [index, it] of ITEMS.entries()) {
      const id = str(params[`item${index + 1}`], it.id).trim();
      if (!id) continue;
      const piece = (await equipment(ctx, id, it.width, it.height, own)) ?? (await ordinaryItem(ctx, id));
      const group = new THREE.Group();
      group.add(piece.model);

      const shadowMat = new THREE.MeshBasicMaterial({ map: shadowMap, transparent: true, depthWrite: false });
      own.push(shadowMat);
      const shadow = new THREE.Mesh(quad, shadowMat);
      shadow.position.set((it.x - 320) * k, (180 - it.shadowY) * k, -145 * k);
      shadow.renderOrder = -2;
      scene.add(shadow, group);

      let flare: Material | null = null;
      if (params.glow !== false && piece.px) {
        const grid = rasterFaces(piece.faces, 0, 3, piece.px, HALO.cell, HALO.margin);
        const gain = !piece.tinted ? HALO.gain : piece.slot === 'head' ? 1.02 : piece.slot === 'legs' ? 1.94 : 1.64;
        const map = haloTexture(ctx, blurGrid(grid, HALO.sigma / HALO.cell), gain);
        const mat = new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false });
        const halo = new THREE.Mesh(quad, mat);
        halo.scale.set(grid.W * grid.cell / 3, grid.H * grid.cell / 3, 1);
        halo.position.z = -118;
        halo.renderOrder = -1;
        group.add(halo);
        own.push(map, mat);
        if (piece.tinted && highlights > 0) {
          const lights = flareTexture(ctx, piece.slot);
          flare = new THREE.MeshBasicMaterial({ map: lights, transparent: true, depthWrite: false });
          const glow = new THREE.Mesh(quad, flare);
          glow.scale.set(216, 216, 1);
          glow.position.z = 118;
          glow.renderOrder = 2;
          group.add(glow);
          own.push(lights, flare);
        }
      }
      entries.push({ index, group, shadow, shadowMat, flare });
      if (typeof params.sound === 'string') {
        ctx.audio.cue(params.sound, timeAtRef(1 + it.delay, win, SEG), { gain: num(params.volume, 0.4) });
      }
    }

    return {
      duration: win.duration,
      cutTime: null,
      update(t) {
        // 第 1 帧已可见。第 0 帧最大快门的最后一个子帧仍在半帧以内。
        const on = t > win.in.start / 2 && t < win.out.end;
        const frame = refFrameAt(t, win, SEG);
        for (const entry of entries) {
          const { group, index, shadow, shadowMat, flare } = entry;
          const pose = itemPose(index, frame);
          group.visible = shadow.visible = on && pose.scale > 0;
          if (!group.visible) continue;
          group.position.set((ITEMS[index]!.x - 320) * k, (180 - pose.y) * k, 0);
          group.scale.setScalar(pose.scale * k);
          shadow.scale.set(pose.shadowWidth * 1.15 * k, 23 * pose.scale * k, 1);
          shadowMat.opacity = pose.opacity;
          if (flare) flare.opacity = highlights;
        }
      },
      dispose() {
        for (const resource of own) resource.dispose();
      },
    };
  },
};

export default template;
