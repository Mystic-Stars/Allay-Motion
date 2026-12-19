import type { SetupContext } from '@allay/template-sdk';
import { rgbOf, str } from '../../_lib/src/gui-kit';
import { cameraAt, LENS, roomGrid } from './room';

// 第 99 帧的吊灯和晶簇是两处局部光源。近黑的炉口与木板都要保留暗部层次。
// 只处理已经画完的场景颜色，灯光随相机等比推近，圆窗外的透明像素保持原值。
const GRADE = /* glsl */ `
uniform vec3 wash;
uniform vec2 span;
uniform float lens;
uniform bool photo;
float pool(vec2 p, vec2 center, vec2 radius) {
  vec2 d = (p - center) / radius;
  return exp(-dot(d,d));
}
vec4 post(vec2 uv) {
  vec4 scene = texture(sceneColor, uv);
  if (scene.a <= 0.0) return scene;
  vec3 base = scene.rgb / scene.a;
  if (photo) return vec4(mix(base, wash, .22) * scene.a, scene.a);
  vec2 p = (uv - .5) * span / lens + vec2(320., 180.);
  float light = dot(base, vec3(.2126, .7152, .0722));
  float lamp = pool(p, vec2(409.,159.), vec2(14.,16.));
  float crystals = pool(p, vec2(380.,177.), vec2(32.,65.));
  float counter = pool(p, vec2(270.,259.), vec2(190.,45.));
  float recess = pool(p, vec2(219.,165.), vec2(81.,86.));
  float wall = pool(p, vec2(396.,200.), vec2(163.,140.));
  // 左侧立柱背光，拱顶与右窗台受吊灯照亮；柜台下的箱盖反射晶簇的冷光。
  float column = pool(p, vec2(102., 113.), vec2(62., 112.));
  float lintel = pool(p, vec2(226., 111.), vec2(79., 48.));
  float cabinet = pool(p, vec2(490., 203.), vec2(76., 66.));
  float chest = pool(p, vec2(306., 358.), vec2(86., 30.));
  float falloff = .72 + .58 * wall + .22 * counter - .43 * column + .64 * lintel + .41 * cabinet;
  float lum = pow(max(light, 0.), .87) * falloff + .039 * recess;
  vec3 tint = mix(wash, vec3(.64,.23,.63), .12);
  vec3 c = lum * tint + .054 * base;
  float timber = smoothstep(.014, .085, base.r - base.b);
  c *= mix(vec3(1.), vec3(1.04, .90, .76), timber);
  c += lamp * (.14 + 1.70 * light) * (tint + vec3(.24, .15, .08));
  c += crystals * (.126 + 2.44 * light) * (tint + vec3(.10,.076,.22));
  c += chest * (.069 + .48 * light) * vec3(.73,.32,.71);
  c += .19 * light * light * vec3(.92,.74,1.);
  return vec4(clamp(c, 0., 1.) * scene.a, scene.a);
}`;

export async function workshop(ctx: SetupContext) {
  const { params, stage, THREE, scene } = ctx;
  const grid = roomGrid(str(params.crystal, 'minecraft:amethyst_block'), str(params.wood, 'minecraft:spruce_planks'), str(params.stone, 'minecraft:stone'));
  const { width, height, depth, palette, blocks, blockEntities } = grid;
  const handle = await ctx.resources.buildStructure({ size: [width, height, depth], palette, blocks, blockEntities });
  const room = handle.mesh();
  room.object.position.set(grid.x, grid.y, grid.z);
  const camera = new THREE.PerspectiveCamera(cameraAt(99, stage.aspect).fov, stage.aspect, .05, 80);
  const { x, y, z, yaw, pitch } = LENS;
  camera.position.set(x, y, z);
  camera.lookAt(x + Math.sin(yaw), y + Math.tan(pitch), z - Math.cos(yaw));
  ctx.setCamera(camera);

  // 远处暗底封住宽画幅边角。近处用户场景图也接受圆窗深度测试。
  const name = str(params.image, '').trim();
  const image = name ? await ctx.resources.texture(name, { optional: true }) : null;
  const geometry = new THREE.PlaneGeometry(1, 1);
  const backgroundMaterial = new THREE.MeshBasicMaterial({ color: '#201529' });
  const imageMaterial = new THREE.MeshBasicMaterial({ map: image, transparent: true, depthWrite: false });
  const lens = { value: 1 };
  const heightInFrame = Math.min(360, 640 / stage.aspect);
  const grade = ctx.post(GRADE, {
    lens,
    wash: { value: new THREE.Color(rgbOf(params.tint, '#C67DE2')) },
    span: { value: new THREE.Vector2(heightInFrame * stage.aspect, -heightInFrame) },
    photo: { value: !!image },
  });
  const back = new THREE.Mesh(geometry, backgroundMaterial);
  const photo = new THREE.Mesh(geometry, imageMaterial);
  photo.renderOrder = 100;
  photo.visible = !!image;
  back.position.z = -50;
  photo.position.z = -.2;
  camera.add(back, photo);
  scene.add(camera, room.object);
  return {
    update(visible: boolean, f: number) {
      room.object.visible = camera.visible = visible;
      const view = cameraAt(f, stage.aspect);
      grade.enabled = visible;
      lens.value = view.zoom;
      camera.fov = view.fov;
      camera.updateProjectionMatrix();
      const span = 2.01 * Math.tan(camera.fov * Math.PI / 360);
      for (const layer of [back, photo]) {
        const h = -layer.position.z * span;
        layer.scale.set(h * stage.aspect, h, 1);
      }
    },
    dispose() {
      scene.remove(camera, room.object);
      room.dispose();
      geometry.dispose();
      backgroundMaterial.dispose();
      imageMaterial.dispose();
    },
  };
}
