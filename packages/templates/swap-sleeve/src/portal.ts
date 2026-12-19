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

// 门内的独立星幕，平面在门沿下 1/16 格。两层散点和暗青云雾只作用于门洞。
const STARS = {
  fine: 178,
  coarse: 78,
  tint: '#618B9C',
  sky: '#040D13',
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
  return pow(hash(floor(p)), 22.) * exp(-12. * dot(q,q));
}
void main() {
  vec2 p = vUv - .5;
  vec2 q = vec2(p.x - p.y, (p.x + p.y) * .5);
  float mist = .5 + .25 * sin(59. * q.x + 36. * q.y) + .25 * sin(85. * q.y);
  float stars = .31 * dust(q * fine) + .25 * dust(q * coarse + .2);
  vec3 color = sky * (.79 + .38 * mist) + tint * stars * (.6 + mist);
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
  root.rotation.set(Math.PI / 6, -Math.PI / 4, 0);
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
    sky.rotation.x = -Math.PI / 2;
    sky.position.y = 12 / 16 - RIM_HEIGHT / 2;
    root.add(sky);
  }
  return { root, dispose: () => frame.dispose() };
}
