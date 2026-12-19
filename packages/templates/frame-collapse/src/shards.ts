// C147 的方形盖板碎片。十帧一段量出投影上的运动，过了抛物线顶点还会继续下落。
import type { SetupContext } from '@allay/template-sdk';
import { SHATTER_FRAME } from './layout';

// 每行分别为第 80 帧中心、第 90 帧中心、第 100 帧的纵坐标、第 90 帧边长、灰度、消失帧。
// 远离中心的碎片先露出。靠近镜头的几片晚一点出现并持续放大。
type Chip = readonly [number, number, number, number, number, number, number, number];
export const SHARDS: readonly Chip[] = [
  [271, 124, 233, 65, 89, 20, 37, 96], [278, 124, 247, 65, 97, 20, 37, 94],
  [280, 146, 253, 87, 119, 20, 197, 103], [267, 140, 230, 82, 103, 14, 62, 102],
  [304, 132, 293, 82, 116, 14, 62, 95], [326, 130, 315, 84, 85, 14, 62, 99],
  [331, 130, 354, 63, 51, 17, 62, 106], [340, 138, 348, 83, 68, 18, 37, 103],
  [324, 136, 328, 84, 81, 16, 37, 97], [371, 134, 434, 93, 115, 21, 62, 99],
  [370, 148, 431, 112, 116, 16, 37, 99], [366, 146, 418, 140, 155, 15, 37, 99],
  [370, 142, 419, 81, 64, 21, 197, 97], [365, 159, 434, 100, 108, 13, 62, 99],
  [287, 145, 250, 118, 180, 16, 62, 105], [294, 155, 266, 111, 141, 17, 197, 104],
  [277, 146, 242, 141, 152, 15, 62, 101], [258, 176, 229, 167, 166, 17, 62, 111],
  [280, 187, 229, 190, 253, 21, 37, 112], [280, 161, 260, 166, 198, 15, 37, 102],
  [272, 177, 264, 186, 221, 16, 62, 111], [286, 191, 244, 198, 222, 16, 197, 104],
  [275, 190, 248, 216, 274, 17, 62, 117], [275, 213, 244, 234, 282, 20, 37, 104],
  [266, 211, 225, 239, 306, 21, 197, 102], [277, 213, 237, 248, 316, 21, 197, 97],
  [291, 223, 279, 245, 281, 16, 62, 120], [300, 234, 298, 274, 330, 24, 37, 98],
  [305, 230, 302, 244, 294, 20, 62, 101], [329, 237, 330, 268, 337, 18, 62, 97],
  [330, 220, 344, 250, 295, 18, 37, 105], [362, 222, 378, 275, 328, 14, 37, 96],
  [363, 218, 382, 249, 304, 20, 62, 100], [364, 235, 394, 257, 310, 20, 37, 101],
  [370, 225, 412, 237, 300, 24, 37, 103], [368, 218, 402, 252, 317, 24, 37, 101],
  [364, 186, 412, 214, 242, 18, 62, 111], [366, 181, 394, 171, 193, 13, 62, 107],
  [367, 157, 407, 184, 229, 13, 62, 98], [349, 180, 373, 190, 191, 16, 197, 104],
  [365, 209, 390, 232, 290, 21, 197, 99], [349, 178, 379, 213, 250, 19, 197, 95],
  [306, 170, 301, 144, 180, 13, 62, 105], [320, 194, 312, 170, 173, 19, 62, 99],
  [328, 205, 320, 182, 207, 20, 37, 98], [311, 189, 278, 202, 297, 18, 62, 97],
  [312, 210, 267, 221, 300, 20, 62, 98], [337, 174, 346, 187, 211, 14, 37, 97],
  [318, 211, 331, 205, 228, 15, 62, 92], [301, 208, 294, 226, 271, 25, 197, 95],
  [349, 204, 373, 223, 286, 21, 197, 99], [311, 139, 330, 149, 166, 17, 197, 103],
  [307, 146, 316, 137, 159, 17, 197, 102], [307, 175, 291, 163, 163, 12, 62, 100],
  [296, 138, 297, 140, 169, 11, 62, 99],
  [350, 205, 333, 100, 95, 23, 197, 109], [302, 167, 335, 136, 147, 17, 197, 105],
  [300, 196, 320, 172, 209, 20, 62, 108], [347, 208, 367, 213, 280, 23, 197, 108],
  [325, 181, 307, 142, 157, 14, 197, 116], [383, 190, 372, 109, 47, 15, 197, 106],
  [347, 214, 352, 233, 291, 15, 37, 103], [363, 212, 395, 245, 306, 17, 62, 106],
  [263, 141, 248, 78, 97, 23, 197, 108], [353, 148, 368, 83, 71, 13, 197, 117],
  [340, 230, 355, 239, 270, 12, 62, 110], [367, 209, 390, 233, 329, 18, 197, 101],
];

export function shardAt(chip: Chip, frame: number, cracks: boolean) {
  const [x0, y0, x1, y1, y2, size, ink, end] = chip;
  const t = (frame - SHATTER_FRAME) / 10;
  const x = x0 + (x1 - x0) * t;
  const y = y0 + (y1 - y0) * t + (y2 - 2 * y1 + y0) * t * (t - 1) / 2;
  const width = size * Math.min(1.8, 0.47 + 0.53 * t);
  const gray = cracks && frame < 99 ? ink : 197;
  return { x, y, width, gray, visible: t >= 0 && frame < end && y < 323 && y > 39 };
}

// 一次提交所有面向镜头的方片。边缘有短距离虚焦，外侧再加一圈柔和投影。
export function makeShards(ctx: SetupContext, scale: number, cracks: boolean) {
  const { THREE } = ctx;
  const geometry = new THREE.BufferGeometry();
  const position = new THREE.BufferAttribute(new Float32Array(SHARDS.length * 12), 3);
  const light = new THREE.BufferAttribute(new Float32Array(SHARDS.length * 8), 2);
  const uv = new THREE.BufferAttribute(new Float32Array(SHARDS.length * 8), 2);
  const indices: number[] = [];
  const corners = [[-1, 1], [1, 1], [1, -1], [-1, -1]] as const;
  for (let i = 0; i < SHARDS.length; i++) {
    const j = 4 * i;
    for (const [c, [x, y]] of corners.entries()) uv.setXY(j + c, x * 1.8, y * 1.8);
    indices.push(j, j + 2, j + 1, j, j + 3, j + 2);
  }
  geometry.setAttribute('position', position);
  geometry.setAttribute('light', light);
  geometry.setAttribute('uv', uv);
  geometry.setIndex(indices);
  const material = new THREE.ShaderMaterial({
    transparent: true, depthTest: false, depthWrite: false,
    vertexShader: `
      attribute vec2 light;
      varying vec2 tone;
      varying vec2 local;
      void main() {
        tone = light;
        local = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: `
      varying vec2 tone;
      varying vec2 local;
      void main() {
        vec2 q = abs(local);
        float d = max(q.x, q.y);
        float blur = max(0.035, tone.y);
        float body = 1.0 - smoothstep(1.0 - blur, 1.0 + blur, d);
        vec2 edge = max(q - 0.9, 0.0);
        float shadow = 0.27 * exp(-dot(edge, edge) * 5.8);
        float a = body + (1.0 - body) * shadow;
        gl_FragColor = vec4(vec3(tone.x * body / max(0.001, a)), a);
      }`,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.renderOrder = 10;
  mesh.frustumCulled = false;
  ctx.scene.add(mesh);
  return {
    update(frame: number) {
      mesh.visible = frame >= SHATTER_FRAME && frame < 120;
      if (!mesh.visible) return;
      let drawn = 0;
      for (const chip of SHARDS) {
        const p = shardAt(chip, frame, cracks);
        if (!p.visible) continue;
        const value = ((p.gray / 255 + 0.055) / 1.055) ** 2.4;
        const blur = Math.max(0.045, (p.width - 24) * 0.017);
        for (const [c, [x, y]] of corners.entries()) {
          const j = drawn * 4 + c;
          position.setXYZ(j, (p.x - 320 + 0.9 * x * p.width) * scale, (180 - p.y + 0.9 * y * p.width) * scale, 4);
          light.setXY(j, value, blur);
        }
        drawn++;
      }
      position.needsUpdate = light.needsUpdate = true;
      geometry.setDrawRange(0, drawn * 6);
    },
    dispose() {
      geometry.dispose();
      material.dispose();
    },
  };
}
