import type { SetupContext } from '@allay/template-sdk';
import { rgbOf } from '../../_lib/src/gui-kit';
import type { Pose } from './layout';

type Curve = readonly [number, number, number, number, number, number, number, number];
type Plume = readonly [upper: Curve, lower: Curve];

// 左翼读帧的设计空间。每条羽片从羽尖到翼根有两条曲边，羽轴在中间留出渐细的暗缝。
const crest: Plume = [
  [54, 126, 48, 152, 92, 151, 137, 148.5],
  [54, 126, 42.6, 148.7, 56.6, 165.1, 137, 152.2],
];
const leaves: Plume[] = [
  [[54, 151.5, 63, 160.5, 87, 160.1, 132.5, 154.3], [54, 151.5, 62, 173, 94, 165.9, 132.5, 156.5]],
  [[78, 167.5, 95, 171, 113, 164, 136, 157.5], [78, 167.5, 94, 179, 119, 168.5, 136, 159]],
  [[98.5, 175, 111, 177, 127, 167, 139.5, 160], [98.5, 175, 117, 184, 128, 172, 139.5, 162]],
  [[119, 180.5, 126, 180, 134, 170, 141.5, 162.5], [119, 180.5, 128, 184, 139, 171, 141.5, 165]],
  [[131, 182.5, 137, 179, 142, 169, 143.5, 165], [131, 182.5, 142, 181, 146, 172, 143.5, 167]],
  [[142, 178.5, 146, 175, 146, 168, 145, 165.5], [142, 178.5, 148, 175, 148, 169, 145, 165.5]],
];
const shoulder: Plume = [
  [126, 149, 153, 146, 141, 149, 151, 166],
  [126, 149, 137, 153, 141, 150, 151, 166],
];

function cubic(points: Curve, axis: 0 | 1, t: number) {
  const s = 1 - t;
  return s ** 3 * points[axis] + 3 * s * s * t * points[axis + 2]!
    + 3 * s * t * t * points[axis + 4]! + t ** 3 * points[axis + 6]!;
}

function wingGeometry(ctx: SetupContext, count: number) {
  const { THREE } = ctx;
  const positions: number[] = [];
  const details: number[] = [];
  const indices: number[] = [];
  // 在相邻的两根羽片间按展角插值，改羽数时保留整组的上下边界。
  function plume(a: Plume, b: Plume, weight: number, rank: number, split: boolean) {
    const intervals = 40;
    const edge = (i: 0 | 1, axis: 0 | 1, t: number) =>
      cubic(a[i], axis, t) * (1 - weight) + cubic(b[i], axis, t) * weight;
    const start = positions.length / 3;
    for (let i = 0; i <= intervals; i++) {
      const t = i / intervals;
      const x = edge(0, 0, t), y = edge(0, 1, t);
      const dx = edge(1, 0, t) - x, dy = edge(1, 1, t) - y;
      // 主羽保留两条亮脊，次羽从翼尖到翼根逐渐收窄，避免柔光填平暗缝。
      const taper = rank > 0 ? .9 - .085 * t : .97;
      const thickness = split ? taper * Math.min(1.15, 6 / count) : 1;
      for (const across of [0, 1]) {
        const v = 0.5 + (across - 0.5) * thickness;
        positions.push((x + dx * v - 100) / 51.5, (y + dy * v - 155) / 29, rank);
        details.push(t, across, split ? 1 : 0);
      }
      if (i === 0) continue;
      const offset = start + i * 2;
      indices.push(offset - 2, offset - 1, offset, offset, offset - 1, offset + 1);
    }
  }
  for (let i = 0; i < count; i++) {
    const position = i / (count - 1) * (leaves.length - 1);
    const lower = Math.floor(position);
    const upper = Math.ceil(position);
    plume(leaves[lower]!, leaves[upper]!, position - lower, (i + 1) / count, true);
  }
  plume(crest, crest, 0, 0, true);
  plume(shoulder, shoulder, 0, -1, false);
  // 翼根的小覆羽逐片转向，最内侧一片收到铜褐色的暗部。
  for (let i = 0; i < 7; i++) {
    const angle = 0.36 + i * 0.205;
    const x = 129.6 + Math.sin(angle) * 16;
    const y = 167.6 - Math.cos(angle) * 14;
    const dx = Math.cos(angle) * 3.6;
    const dy = -Math.sin(angle) * 3.2;
    const offsetX = Math.sin(angle) * 2.3, offsetY = Math.cos(angle) * 2.3;
    const quill: Plume = [
      [x - dx, y - dy, x - offsetX, y - offsetY, x + dx - offsetX, y + dy - offsetY, x + dx, y + dy],
      [x - dx, y - dy, x + offsetX, y + offsetY, x + dx + offsetX, y + dy + offsetY, x + dx, y + dy],
    ];
    plume(quill, quill, 0, -2 - i / 10, false);
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(positions), 3));
  geometry.setAttribute('detail', new THREE.BufferAttribute(new Float32Array(details), 3));
  geometry.setIndex(indices);
  return geometry;
}

const vertexShader = `
  attribute vec3 detail;
  uniform vec3 center, axesX, axesY;
  uniform float frame;
  varying vec3 feather;
  varying vec3 local;
  varying float screenY;
  void main() {
    float rank = max(0.,position.z);
    float open = smoothstep(18.+2.*rank,25.+3.*rank,frame);
    float fold = smoothstep(267.-rank,281.,frame);
    float angle = (.12*(1.-open) + .075*fold) * (1.-.73*rank);
    vec2 root = vec2(.84,.12);
    mat2 turn = mat2(cos(angle),sin(angle),-sin(angle),cos(angle));
    vec2 q = root + turn * (position.xy - root);
    vec2 p = center.xy + q.x * axesX.xy + q.y * axesY.xy;
    screenY = p.y;
    local = position;
    feather = detail;
    gl_Position = projectionMatrix * modelViewMatrix *
      vec4(p.x-320.,180.-p.y,-8.-position.z,1.);
  }`;

const fragmentShader = `
  uniform vec3 wingColor, center;
  varying vec3 feather, local;
  varying float screenY;
  void main() {
    float t = feather.x;
    float v = feather.y;
    float spine = local.z == 0. ? .37 : .46 + .05 * sin(3.14159*t);
    float line = (1.-smoothstep(.08,.185,abs(v-spine))) *
                 smoothstep(.10,.24,t) * (1.-smoothstep(.86,1.,t)) * feather.z;
    float edges = smoothstep(0.,.16,min(v,1.-v));
    float ridge = .94 + .13 * cos(11.*v-.9) - .11 * v;
    float shade = mix(1.,.055,smoothstep(.58,.94,local.x));
    float flash = .67 + .47 * sin(3.14*t);
    vec3 color = wingColor * vec3(1.03,1.,.91) * ridge * flash * shade * (.75 + .28*edges);
    color += vec3(.12,.10,.055) * (1.-edges) * shade;
    color *= 1.-.98*line;
    if (local.z < -1.5) color *= .30 + 1.27 * edges;
    if (local.z == -1.) color *= .72;
    float alpha = center.z * smoothstep(-2.,35.,screenY) * (1.-smoothstep(290.,345.,screenY));
    if (alpha < .001) discard;
    gl_FragColor = vec4(color,alpha);
  }`;

export function buildWings(ctx: SetupContext, count: number) {
  const { THREE, params } = ctx;
  const geometry = wingGeometry(ctx, count);
  const wingColor = new THREE.Color(rgbOf(params.wingColor, '#CCBF82'));
  const frame = { value: 0 };
  function wing() {
    const center = new THREE.Vector3();
    const axesX = new THREE.Vector3();
    const axesY = new THREE.Vector3();
    const material = new THREE.ShaderMaterial({
      vertexShader, fragmentShader, side: THREE.DoubleSide, transparent: true, depthWrite: true,
      uniforms: {
        center: { value: center }, axesX: { value: axesX }, axesY: { value: axesY },
        wingColor: { value: wingColor }, frame,
      },
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.frustumCulled = false;
    mesh.renderOrder = 10;
    return {
      mesh, material,
      set(pose: Pose) {
        center.set(pose.x, pose.y, pose.opacity);
        axesX.set(pose.ax, pose.ay, 0);
        axesY.set(pose.bx, pose.by, 0);
        mesh.visible = pose.opacity > 0;
      },
    };
  }
  const left = wing();
  const right = wing();
  return {
    left: left.mesh, right: right.mesh,
    update(f: number, a: Pose, b: Pose) {
      frame.value = f;
      left.set(a);
      right.set(b);
    },
    dispose() {
      geometry.dispose();
      left.material.dispose();
      right.material.dispose();
    },
  };
}
