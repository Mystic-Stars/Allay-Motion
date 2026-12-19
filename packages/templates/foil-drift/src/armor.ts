// 只用公开的穿戴模型。投影采样只用于居中和背后的柔光，主体由 player 绘制。
import type { ArmorMaterial, SetupContext } from '@allay/template-sdk';
import { armorOf, armorTextureId, type ArmorSlot } from '../../_lib/src/controls/armor';
import { rasterFaces, texturePixels, type HaloFace, type HaloPixels } from './halo';
import { VIEW } from './layout';

export { armorBoxes, armorFaces, armorOf, armorTextureId, boxFaces } from '../../_lib/src/controls/armor';

type Object3D = InstanceType<SetupContext['THREE']['Object3D']>;
type Point = [number, number, number];
type Owned = { dispose(): void }[];

const STEEL = [83, 84, 108];
const SILVER = [161, 201, 223];
const RED = [232, 22, 66];
const GOLD = [255, 228, 43];

// 对下界合金原有印迹分区染色。保留每个纹素的亮度差和原始透明度。
function dyeAt(slot: ArmorSlot, u: number, v: number) {
  if (slot === 'head') {
    const row = v % 16;
    if (row === 10) return GOLD;
    if (row <= 11) return RED;
    return row === 13 ? SILVER : STEEL;
  }
  if (slot === 'legs') {
    if (u >= 16) return v >= 29 ? RED : STEEL;
    if (v < 23) return RED;
    if (v === 25 || v === 26) return GOLD;
    return v === 29 ? SILVER : STEEL;
  }
  if (u >= 40) return v % 3 === 1 ? STEEL : RED;
  if (v >= 28) return RED;
  return v === 22 || v === 24 ? SILVER : STEEL;
}

export function dyeArmor(px: HaloPixels, slot: ArmorSlot): HaloPixels {
  const data = px.data.slice();
  for (let y = 0; y < px.h; y++) {
    const v = Math.floor(((px.h - 1 - y) * 32) / px.h);
    for (let x = 0; x < px.w; x++) {
      const p = (y * px.w + x) * 4;
      if (!data[p + 3]) continue;
      const tone = dyeAt(slot, Math.floor((x * 64) / px.w), v);
      const lightness = (data[p]! + 2 * data[p + 1]! + data[p + 2]!) / 4;
      const gain = Math.min(1.4, 0.46 + lightness / 130);
      for (let i = 0; i < 3; i++) data[p + i] = Math.min(255, Math.round(tone[i]! * gain));
    }
  }
  return { ...px, data };
}

/** 从已摆好姿势的实体读取投影。实体面按四顶点成组，双面都可能透过开口看见。 */
function projection(ctx: SetupContext, model: Object3D, px: HaloPixels): HaloFace[] {
  const faces: HaloFace[] = [];
  model.updateMatrixWorld(true);
  model.traverse((mesh) => {
    if (!(mesh instanceof ctx.THREE.Mesh)) return;
    const pos = mesh.geometry.getAttribute('position');
    const uv = mesh.geometry.getAttribute('uv');
    if (!pos || !uv) return;
    const point = (i: number): Point => {
      const p = mesh.localToWorld(new ctx.THREE.Vector3(pos.getX(i), pos.getY(i), pos.getZ(i)));
      return [p.x, p.y, p.z];
    };
    for (let i = 0; i + 3 < pos.count; i += 4) {
      faces.push({
        corners: [point(i), point(i + 1), point(i + 2), point(i + 3)],
        uv: [i, i + 1, i + 2, i + 3].map((j) => [uv.getX(j) * px.w, (1 - uv.getY(j)) * px.h]),
        normal: [0, 0, 1],
      });
    }
  });
  return faces;
}

// 用实际有墨的范围定尺寸。腰带上方和护臂末端常有几排全透明的纹素。
function fitModel(model: Object3D, faces: HaloFace[], px: HaloPixels, width: number, height: number) {
  const samples = 12;
  const { W, H, rgba } = rasterFaces(faces, 0, samples, px, 1, 1);
  let left = W;
  let top = H;
  let right = 0;
  let bottom = 0;
  for (let i = 0; i < W * H; i++) {
    if (!rgba[4 * i + 3]) continue;
    const x = i % W;
    const y = Math.floor(i / W);
    left = Math.min(left, x);
    right = Math.max(right, x + 1);
    top = Math.min(top, y);
    bottom = Math.max(bottom, y + 1);
  }
  if (right <= left || bottom <= top) return;
  const sx = (width * samples) / (right - left);
  const sy = (height * samples) / (bottom - top);
  const dx = ((W - left - right) * sx) / (2 * samples);
  const dy = ((top + bottom - H) * sy) / (2 * samples);
  model.scale.set(sx, sy, sx);
  model.position.set(dx, dy, 0);
  const transform = ([x, y, z]: readonly number[]): Point => [x! * sx + dx, y! * sy + dy, z! * sx];
  for (const face of faces) {
    const [a, b, c, d] = face.corners;
    face.corners = [transform(a), transform(b), transform(c), transform(d)];
  }
}

export async function equipment(ctx: SetupContext, id: string, width: number, height: number, own: Owned) {
  const armor = armorOf(id);
  if (!armor) return null;
  const { THREE, resources } = ctx;
  const { slot, material } = armor;
  const source = await resources.texture(armorTextureId(slot, material), { optional: true });
  const pixels = texturePixels(source);
  if (!pixels) return null;
  const legs = { rightLeg: { z: VIEW.legAngle }, leftLeg: { z: -VIEW.legAngle } };
  const player = await resources.player(null, {
    hideBody: true,
    armor: { [slot]: material as ArmorMaterial },
    pose: { parts: slot === 'legs' ? legs : {} },
  });
  const tinted = ctx.params.crimson !== false && material === 'netherite' && slot !== 'feet';
  const px = tinted ? dyeArmor(pixels, slot) : pixels;
  if (tinted) {
    const texture = new THREE.DataTexture(px.data, px.w, px.h, THREE.RGBAFormat);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.magFilter = THREE.NearestFilter;
    texture.minFilter = THREE.LinearFilter;
    texture.needsUpdate = true;
    const mat = new THREE.MeshLambertMaterial({ map: texture, side: THREE.DoubleSide, alphaTest: 0.5 });
    own.push(texture, mat);
    player.object.traverse((mesh) => {
      if (mesh instanceof THREE.Mesh) mesh.material = mat;
    });
  }

  // 先在脚底原点的模型内对准槽位，再绕装备中心俯视。外层只负责投影后的尺寸。
  const pivot = { head: -4, chest: 6, legs: 16, feet: 21 }[slot];
  player.object.scale.setScalar(16 / 0.9375);
  player.object.position.y = pivot - 1.501 * 16;
  const tilted = new THREE.Group();
  tilted.add(player.object);
  tilted.rotation.set(VIEW.pitch, slot === 'chest' ? VIEW.yaw : 0, slot === 'legs' ? 0.026 : 0);
  const model = new THREE.Group();
  model.add(tilted);
  const faces = projection(ctx, model, px);
  fitModel(model, faces, px, width, height);
  return { model, faces, px, tinted, slot };
}
