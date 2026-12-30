// 把模板的相机和场景换成光影包认识的样子。包的程序按游戏的约定写死了许多量：
// - 1 单位 = 1 格方块。引擎的方块、实体按局部 1 单位 1 格建模，再由世界矩阵放大到设计单位，这里按放大倍数除回去；
// - gbufferModelView 只有旋转，平移在 cameraPosition 里；矩阵还原出的坐标以相机为原点；
// - 深度按 near = 0.05 的透视投影分布，深度小于 0.56 的像素当作手持物。模板默认是正交相机，深度线性，
//   直接交出去会让整个画面被当成手，雾和 AO 也算错。
// 透视相机只换深度的两行，屏幕位置不变。正交相机换成一台等效的透视相机，顶点程序再按深度缩放 xy（warp）把透视抵消掉，
// 每个顶点的屏幕位置与原来相同，所以仍能和 Three 画出的覆盖率对齐。
import * as THREE from 'three';
import type { ShaderDimension, ShaderScene } from '@allay/template-sdk';
import { BIOME_CLIMATES, biomePreset } from '@allay/assets';
import type { Draw } from './scene';

/** 游戏里手持物以外的近裁面 */
const NEAR = 0.05;
/** 阴影投影的近、远平面，照 Iris 的默认值。镜头在原点，阴影视图矩阵只有旋转；有的包直接只取它的 mat3 */
export const SHADOW_PLANES = [-100.05, 156] as const;
/** 场景原点对应的海拔。包拿海平面（63）和世界底部判断水下、洞穴，不能放在 0 附近。 */
const ALTITUDE = 70;
const RAD = Math.PI / 180;

export interface PackView {
  /** 设计单位 → 格 */
  scale: number;
  /** 相机（格） */
  eye: THREE.Vector3;
  view: THREE.Matrix4;
  rotation: THREE.Matrix4;
  projection: THREE.Matrix4;
  /** 正交相机时是 1 / 焦平面距离，否则为 0 */
  warp: number;
  /** 相机局部坐标（设计单位）换成格时 z 的平移，镜头灯用 */
  shift: number;
  /** 相机到画面主体的距离（格） */
  focus: number;
  far: number;
}

const column = (e: ArrayLike<number>, at: number) => Math.hypot(e[at]!, e[at + 1]!, e[at + 2]!);

/** 一格方块在世界里有多大：有结构时照结构的格子，否则取世界物体里最大的缩放。弹出、缩小中的单个方块不改变整体尺度。 */
export function unitsPerBlock(draws: readonly Draw[]): number {
  const structures = draws.filter(({ mesh }) => mesh.geometry.hasAttribute('blockId'));
  let units = 0;
  for (const { mesh } of structures.length ? structures : draws) {
    let size = column(mesh.matrixWorld.elements, 0);
    if (mesh instanceof THREE.InstancedMesh) {
      const m = mesh.instanceMatrix.array;
      let most = 0;
      for (let i = 0; i < mesh.count; i++) most = Math.max(most, column(m, i * 16));
      size *= most;
    }
    if (mesh.geometry instanceof THREE.BoxGeometry) {
      const { width, height, depth } = mesh.geometry.parameters;
      size *= Math.max(1, Math.min(width, height, depth));
    }
    if (Number.isFinite(size)) units = Math.max(units, size);
  }
  return units || 1;
}

export function packView(camera: THREE.Camera, draws: readonly Draw[]): PackView {
  const p = camera.projectionMatrix.elements;
  const e = camera.matrixWorld.elements;
  const direction = new THREE.Vector3(-e[8]!, -e[9]!, -e[10]!).normalize();
  const eye = new THREE.Vector3(e[12]!, e[13]!, e[14]!);
  // 舞台的 z = 0 平面过原点，把它当作画面主体所在的深度
  const focus = Math.abs(eye.dot(direction));
  const scale = 1 / unitsPerBlock(draws);
  eye.multiplyScalar(scale);
  const projection = new THREE.Matrix4();
  const q = projection.elements;
  let warp = 0;
  let shift = 0;
  let distance = focus * scale;
  if (p[15] === 1) {
    // 离得越远越接近正交，但阴影贴图以相机为中心，太远会糊；取画面半高的 6 倍，大约 9.5° 的半视角
    distance = THREE.MathUtils.clamp((6 * scale) / Math.abs(p[5]!), 12, 64);
    warp = 1 / distance;
    shift = focus * scale - distance;
    eye.addScaledVector(direction, shift);
    q[0] = (p[0]! / scale) * distance;
    q[5] = (p[5]! / scale) * distance;
    q[8] = -p[12]!;
    q[9] = -p[13]!;
  } else {
    q[0] = p[0]!;
    q[5] = p[5]!;
    q[8] = p[8]!;
    q[9] = p[9]!;
  }
  // 游戏的投影远面是视距的 4 倍
  const far = Math.max(256, distance * 2);
  const end = far * 4;
  q[10] = (end + NEAR) / (NEAR - end);
  q[14] = (2 * end * NEAR) / (NEAR - end);
  q[11] = -1;
  q[15] = 0;
  const world = new THREE.Matrix4().extractRotation(camera.matrixWorld);
  const rotation = world.clone().transpose();
  const view = rotation.clone().multiply(new THREE.Matrix4().makeTranslation(-eye.x, -eye.y, -eye.z));
  return { scale, eye, view, rotation, projection, warp, shift, focus: distance, far };
}

/** 画面主体在深度缓冲里的值，景深用。游戏取准星处的深度并随时间平滑，这里固定对着舞台中心。 */
function focusDepth({ projection: { elements: p }, focus }: PackView) {
  return ((-p[10]! * focus + p[14]!) / focus) * 0.5 + 0.5;
}

/** 游戏的天空角：一天里太阳并不匀速（Level.getTimeOfDay） */
function skyAngle(worldTime: number): number {
  const d = THREE.MathUtils.euclideanModulo(worldTime / 24000 - 0.25, 1);
  return (d * 2 + 0.5 - Math.cos(d * Math.PI) / 2) / 3;
}

/**
 * 太阳、月亮和阴影矩阵，公式照 Iris 的 CelestialUniforms 和 ShadowMatrices。阴影矩阵以相机为原点。
 * 不做 Iris 按 shadowIntervalSize 的对齐：那是为了减少实时移动时的闪烁，会让阴影随镜头跳动。
 */
export function skyAt(t: number, view: PackView, settings: ShaderScene, sunPath: number, distance: number, planes: readonly [number, number] = SHADOW_PLANES, dimension: ShaderDimension = 'overworld') {
  const { start, speed } = settings.worldTime ?? { start: 6000, speed: 0 };
  const ticks = Math.floor(start + t * speed);
  const worldTime = THREE.MathUtils.euclideanModulo(ticks, 24000);
  const angle = skyAngle(worldTime);
  const sunAngle = angle < 0.75 ? angle + 0.25 : angle - 0.75;
  const day = sunAngle <= 0.5;
  const shadowAngle = day ? sunAngle : sunAngle - 0.5;
  const rotate = (x: number, y: number, z: number) => new THREE.Matrix4().makeRotationX(x * RAD)
    .premultiply(new THREE.Matrix4().makeRotationZ(z * RAD)).premultiply(new THREE.Matrix4().makeRotationY(y * RAD));
  const celestial = rotate(angle * 360, -90, sunPath);
  const sun = new THREE.Vector3(0, 100, 0).applyMatrix4(celestial);
  const sunPosition = sun.clone().applyMatrix4(view.rotation);
  const moonPosition = sunPosition.clone().negate();
  const turn = shadowAngle < 0.25 ? shadowAngle + 0.75 : shadowAngle - 0.25;
  const shadowView = new THREE.Matrix4().makeRotationX(90 * RAD)
    .multiply(new THREE.Matrix4().makeRotationZ(-turn * 360 * RAD))
    .multiply(new THREE.Matrix4().makeRotationX(sunPath * RAD));
  const shadowProjection = new THREE.Matrix4().makeOrthographic(-distance, distance, distance, -distance, planes[0], planes[1]);
  const overworld = dimension === 'overworld', nether = dimension === 'the_nether';
  const climate = settings.climate;
  const biome = BIOME_CLIMATES[biomePreset(climate?.biome ?? '') ?? (overworld ? 'plains' : nether ? 'nether_wastes' : 'the_end')];
  const weather = climate?.weather;
  const rainStrength = overworld && weather && weather !== 'clear' && weather !== 'animation' ? climate.strength : 0;
  const thunderStrength = weather === 'thunder' ? rainStrength : 0;
  const snow = weather === 'snow' && rainStrength > 0;
  const daylight = overworld ? THREE.MathUtils.clamp((sun.y / 100) * 4 + 0.4, 0.06, 1) : 0;
  const skyLight = overworld ? 240 : 0;
  const skyColor = overworld ? [0.47 * daylight, 0.655 * daylight, daylight] : nether ? [0.2, 0.035, 0.02] : [0.055, 0.03, 0.09];
  const fogColor = overworld ? [0.753 * daylight, 0.847 * daylight, daylight] : nether ? [0.32, 0.075, 0.035] : [0.08, 0.05, 0.12];
  const light = settings.light?.position ?? [0, 0, 0];
  const color = new THREE.Color(settings.light?.color ?? '#ffffff');
  const block = (settings.light?.level ?? 0) * 16;
  const position = new THREE.Vector3(view.eye.x, view.eye.y + ALTITUDE, view.eye.z);
  return {
    shadowView, shadowProjection, daylight, angle, celestial, values: {
      worldTime, worldDay: Math.floor(ticks / 24000), moonPhase: THREE.MathUtils.euclideanModulo(Math.floor(ticks / 24000), 8), sunAngle, shadowAngle,
      sunPosition, moonPosition, shadowLightPosition: day ? sunPosition : moonPosition,
      upPosition: new THREE.Vector3(0, 100, 0).applyMatrix4(view.rotation),
      skyColor, fogColor, rainStrength, thunderStrength, wetness: snow ? 0 : rainStrength,
      eyeBrightness: [block, skyLight], eyeBrightnessSmooth: [block, skyLight],
      amLightPosition: [light[0] * view.scale, light[1] * view.scale, light[2] * view.scale + view.shift],
      amLightLevel: settings.light?.level ?? 0, amLightColor: color.toArray(),
      shadowModelView: shadowView, shadowModelViewInverse: shadowView.clone().invert(),
      shadowProjection, shadowProjectionInverse: shadowProjection.clone().invert(),
      eyeAltitude: position.y, isEyeInWater: 0, hasSkylight: overworld, hasCeiling: nether, ambientLight: nether ? 0.1 : 0,
      bedrockLevel: overworld ? -64 : 0, heightLimit: overworld ? 384 : 256, logicalHeightLimit: overworld ? 384 : nether ? 128 : 256, cloudHeight: 192.33, seaLevel: nether ? 32 : 63,
      biome: biome.id, biome_category: biome.category,
      biome_precipitation: !overworld ? 0 : snow ? 2 : rainStrength ? 1 : !biome.rainfall ? 0 : biome.temperature < 0.15 ? 2 : 1,
      temperature: snow ? Math.min(0.1, biome.temperature) : biome.temperature, rainfall: biome.rainfall,
      currentPlayerHealth: 1, maxPlayerHealth: 20, currentPlayerHunger: 1, maxPlayerHunger: 20, currentPlayerArmor: 0, maxPlayerArmor: 50,
      currentPlayerAir: 1, maxPlayerAir: 300, is_on_ground: true, firstPersonCamera: false, eyePosition: position,
      isRightHanded: true, ambientOcclusionLevel: 1, centerDepthSmooth: focusDepth(view),
      relativeEyePosition: [0, 0, 0], playerLookVector: new THREE.Vector3(0, 0, -1).applyMatrix4(view.rotation.clone().transpose()),
      playerBodyVector: new THREE.Vector3(0, 0, -1).applyMatrix4(view.rotation.clone().transpose()), upVec: [0, 1, 0],
      cameraPosition: position,
    },
  };
}
