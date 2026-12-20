// 只用公开的穿戴模型。投影采样只用于居中和背后的柔光，主体由 player 绘制。
import type { ArmorMaterial, SetupContext } from '@allay/template-sdk';
import { armorOf, armorTextureId, type ArmorSlot } from '../../_lib/src/controls/armor';
import { rasterFaces, texturePixels, type HaloFace, type HaloPixels } from './halo';
import { VIEW } from './layout';

export { armorBoxes, armorFaces, armorOf, armorTextureId, boxFaces } from '../../_lib/src/controls/armor';

type Object3D = InstanceType<SetupContext['THREE']['Object3D']>;
type Point = [number, number, number];
type Owned = { dispose(): void }[];

const STEEL = [77, 76, 99];
const SEAM = [48, 42, 62];
const SILVER = [143, 177, 199];
const RED = [218, 18, 65];
const CRIMSON = [151, 21, 57];
const GOLD = [255, 214, 56];

// 原版穿戴层的 UV 以 64 × 32 计。只给已有的不透明材质分区调色，
// 正面与背面分别取色，镜像肢体沿用同一个展开图。开口里的后壁保留纵深。
function dyeAt(slot: ArmorSlot, u: number, v: number) {
  if (slot === 'head') {
    const col = u % 32;
    if (v < 8) return STEEL;
    const front = col >= 8 && col < 16;
    const back = col >= 24;
    if (v >= 13) return back ? CRIMSON : (col === 9 || col === 14 ? SILVER : SEAM);
    if (v === 12) return back ? RED : STEEL;
    if (front || back) return v === 8 ? CRIMSON : RED;
    return v === 10 ? CRIMSON : STEEL;
  }
  if (slot === 'legs') {
    // 腰带和腿筒共享一层贴图。金色只在正面的护膝上，侧、背面仍为钢色。
    if (u >= 16) {
      if (v >= 29) return v === 31 ? CRIMSON : RED;
      return v === 27 ? STEEL : SEAM;
    }
    const front = u >= 4 && u < 8;
    if (v < 22) return v === 21 ? CRIMSON : RED;
    if (!front) return SEAM;
    if (v === 25 && (u === 5 || u === 6)) return GOLD;
    if (v === 26 || v === 30) return SEAM;
    return v === 28 || v === 29 ? SILVER : STEEL;
  }
  // 护肩与胸甲处在不同的面上，钢色内沿隔开两处红漆。下摆保留甲片的暗缝。
  if (u >= 40) {
    if (v < 20) return RED;
    if (u >= 44 && u < 46) return v === 22 ? SILVER : STEEL;
    if (v === 20 || v === 23) return CRIMSON;
    return v === 26 ? RED : SEAM;
  }
  if (v >= 29) return u % 3 === 0 ? CRIMSON : RED;
  if (v === 23 || v === 28) return SEAM;
  if (v === 22 || v === 25) return SILVER;
  return STEEL;
}

export function dyeArmor(px: HaloPixels, slot: ArmorSlot): HaloPixels {
  const data = px.data.slice();
  for (let y = 0; y < px.h; y++) {
    const row = px.rowZeroAtBottom ? px.h - 1 - y : y;
    const v = Math.floor((row * 32) / px.h);
    for (let x = 0; x < px.w; x++) {
      const p = (y * px.w + x) * 4;
      if (!data[p + 3]) continue;
      const tone = dyeAt(slot, Math.floor((x * 64) / px.w), v);
      const lightness = (data[p]! + 2 * data[p + 1]! + data[p + 2]!) / 4;
      const gain = Math.min(1.48, 0.33 + lightness / 105);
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
function fitModel(model: Object3D, faces: HaloFace[], px: HaloPixels, width: number, height: number, lift: number) {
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
  const dy = ((top + bottom - H) * sy) / (2 * samples) + lift;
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
  const arms = { rightArm: { z: 4 }, leftArm: { z: -4 } };
  const player = await resources.player(null, {
    hideBody: true,
    armor: { [slot]: material as ArmorMaterial },
    pose: { parts: slot === 'legs' ? legs : slot === 'chest' ? arms : {} },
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
  // 冠光高过头盔。给光留出上方空间，缩放和偏移同时应用到三维实体与光晕采样面。
  const crest = tinted && slot === 'head';
  fitModel(model, faces, px, crest ? width * 0.8 : width, crest ? height * 0.82 : height, crest ? -9 : 0);
  return { model, faces, px, tinted, slot };
}
