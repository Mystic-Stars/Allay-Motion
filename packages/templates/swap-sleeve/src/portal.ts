import type { SetupContext, StructureInput } from '@allay/template-sdk';

export const FRAME_ID = 'minecraft:end_portal_frame';
const RIM_HEIGHT = 13 / 16;

// 俯视时 +Z 在左下，+X 在右下。第 39 帧的三颗眼在远端两侧和左近端。
export function portalGrid(active: boolean): StructureInput {
  const palette = ['minecraft:air'];
  const blocks = new Array<number>(25).fill(0);
  function place(x: number, z: number, facing: string, eye: boolean) {
    const state = `${FRAME_ID}[eye=${active || eye},facing=${facing}]`;
    if (!palette.includes(state)) palette.push(state);
    blocks[z * 5 + x] = palette.indexOf(state);
  }
  for (let i = 1; i <= 3; i++) {
    place(i, 0, 'south', i === 1);
    place(0, i, 'east', i === 1);
    place(i, 4, 'north', i === 1);
    place(4, i, 'west', false);
  }
  return { size: [5, 1, 5], palette, blocks };
}

// 两次曝光的静态基准一致。这个偏角属于相机，与换物过程中额外的侧倾分开。
// 以单格为单位，让窄屏、自选大小和缩放动画都绕同一枢轴运动。
export const PORTAL_VIEW = { roll: 0.104, x: 0.001, y: -0.0017 };

// 框沿保留世界面明暗。左右侧壁分别校正偏绿和偏蓝的环境反光，不改贴图。
export function rimLight(shade: number) {
  if (shade > 0.9) return [0.978, 1, 1.035] as const;
  return shade > 0.45 ? [0.99, 1.034, 1.045] as const : [1, 1.035, 1.092] as const;
}

// 门内的独立星幕，平面在门沿下 1/16 格。两层散点和暗青云雾只作用于门洞。
const STARS = {
  fine: 104,
  coarse: 46,
  tint: '#9BB5C5',
  sky: '#040C13',
};
const FIELD = /* glsl */ `
varying vec2 vUv;
uniform vec3 sky, tint;
uniform float fine, coarse;
float hash(vec2 p) {
  vec3 v = fract(p.xyx * vec3(.1031, .1030, .0973));
  v += dot(v, v.yzx + 33.33);
  return fract((v.x + v.y) * v.z);
}
float dust(vec2 p) {
  vec2 q = fract(p) - .5;
  return pow(hash(floor(p)), 36.) * exp(-14. * dot(q,q));
}
void main() {
  vec2 p = vUv - .5;
  vec2 q = vec2(p.x - p.y, (p.x + p.y) * .5);
  float mist = .5 + .25 * sin(59. * q.x + 36. * q.y) + .25 * sin(85. * q.y);
  float stars = .21 * dust(q * fine) + .18 * dust(q * coarse + .2);
  vec3 color = sky * (.64 + .72 * mist) + tint * stars * (.45 + mist);
  gl_FragColor = vec4(color, 1.);
  #include <colorspace_fragment>
}`;

export async function makePortal(ctx: SetupContext, active: boolean) {
  const { THREE } = ctx;
  const structure = await ctx.resources.buildStructure(portalGrid(active), { shading: true });
  const frame = structure.mesh();
  const root = new THREE.Group();
  frame.object.position.set(-2.5, -RIM_HEIGHT / 2, -2.5);
  root.add(frame.object);
  root.rotation.set(Math.PI / 6, -Math.PI / 4, -PORTAL_VIEW.roll * Math.PI / 180, 'ZXY');
  root.position.set(PORTAL_VIEW.x, PORTAL_VIEW.y, 0);
  frame.object.traverse((node) => {
    if (!(node instanceof THREE.Mesh)) return;
    const colors = node.geometry.getAttribute('color');
    if (!colors) return;
    for (let i = 0; i < colors.count; i++) {
      const [red, green, blue] = rimLight(colors.getY(i));
      colors.setXYZ(i, colors.getX(i) * red, colors.getY(i) * green, colors.getZ(i) * blue);
    }
    colors.needsUpdate = true;
  });
  const owned: { dispose(): void }[] = [];
  if (active) {
    const material = new THREE.ShaderMaterial({
      uniforms: {
        sky: { value: new THREE.Color(STARS.sky) },
        tint: { value: new THREE.Color(STARS.tint) },
        fine: { value: STARS.fine },
        coarse: { value: STARS.coarse },
      },
      vertexShader: `varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
        }`,
      fragmentShader: FIELD,
    });
    const sky = new THREE.Mesh(new THREE.PlaneGeometry(3, 3), material);
    owned.push(sky.geometry, material);
    sky.rotation.x = -Math.PI / 2;
    sky.position.y = 12 / 16 - RIM_HEIGHT / 2;
    root.add(sky);
  }
  return {
    root,
    dispose() {
      for (const resource of owned) resource.dispose();
      frame.dispose();
    },
  };
}
