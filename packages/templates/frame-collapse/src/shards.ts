// C147 的方形盖板碎片。十帧一段量出投影上的运动，过了抛物线顶点还会继续下落。
import type { SetupContext } from '@allay/template-sdk';
import { SHATTER_FRAME } from './layout';

// 每行依次是起点、第 90 帧中心、第 100 帧纵坐标、第 90 帧边长、灰度、离场帧、随后十帧的边长增量。
// 逐片跟踪方形外沿。焦外片放大，往后飞的小片缩小。上下裁切线和离场时间各自独立。
type Chip = readonly [number, number, number, number, number, number, number, number, number];
export const SHARDS: readonly Chip[] = [
  [273, 135, 230, 65, 85, 17, 37, 96, -7], [273, 141, 245, 68, 85, 26, 37, 94, 1],
  [291, 157, 263, 92, 119, 27, 197, 103, -7], [260, 151, 233, 82, 90, 18, 62, 102, -8],
  [304, 138, 303, 92, 114, 10, 62, 95, -4], [332, 134, 321, 86, 81, 12, 62, 99, 0],
  [331, 145, 354, 63, 50, 17, 62, 106, 6], [333, 154, 347, 82, 69, 23, 37, 103, -6],
  [333, 146, 332, 80, 75, 19, 37, 97, 2], [369, 134, 433, 94, 126, 22, 62, 99, -7],
  [370, 160, 431, 115, 114, 17, 37, 99, -1], [371, 140, 421, 137, 144, 16, 37, 99, -7],
  [353, 151, 418, 86, 63, 22, 197, 97, 4], [367, 145, 433, 99, 117, 14, 62, 99, -4],
  [277, 157, 250, 121, 164, 18, 62, 105, -8], [296, 145, 268, 115, 128, 23, 197, 104, -2],
  [282, 145, 249, 144, 161, 21, 62, 101, 0], [263, 181, 238, 167, 155, 21, 62, 111, -8],
  [276, 196, 229, 189, 252, 17, 37, 107, -7], [297, 159, 258, 163, 198, 14, 37, 102, -6],
  [272, 178, 261, 183, 225, 15, 62, 111, -7], [279, 200, 241, 195, 217, 11, 197, 104, -5],
  [285, 198, 249, 217, 278, 18, 62, 106, 4], [288, 211, 245, 231, 277, 17, 37, 104, 5],
  [266, 218, 227, 243, 304, 23, 197, 102, 14], [264, 222, 241, 254, 300, 28, 197, 97, 5],
  [304, 212, 289, 246, 277, 10, 62, 109, -4], [302, 239, 298, 271, 346, 26, 37, 98, 1],
  [302, 240, 303, 251, 308, 24, 62, 101, 2], [334, 233, 327, 266, 337, 21, 62, 97, 0],
  [334, 223, 344, 250, 296, 15, 37, 105, 2], [363, 224, 378, 275, 333, 17, 37, 96, 9],
  [356, 220, 377, 255, 300, 26, 62, 100, 9], [363, 240, 387, 261, 329, 24, 37, 101, 8],
  [362, 235, 414, 229, 290, 22, 37, 103, 2], [363, 226, 394, 262, 333, 21, 37, 101, 9],
  [369, 179, 415, 214, 256, 16, 62, 111, -7], [354, 183, 390, 166, 198, 20, 62, 107, -8],
  [367, 149, 398, 193, 246, 12, 62, 98, 2], [363, 184, 373, 183, 198, 12, 197, 104, -5],
  [358, 223, 391, 235, 296, 26, 197, 99, 12], [366, 178, 374, 218, 250, 19, 197, 95, 2],
  [299, 169, 295, 144, 167, 14, 62, 105, -6], [314, 205, 311, 169, 168, 18, 62, 99, -4],
  [311, 209, 316, 181, 200, 16, 37, 98, 3], [296, 176, 273, 209, 293, 12, 62, 97, -5],
  [296, 213, 270, 221, 315, 17, 62, 98, -7], [336, 165, 345, 188, 209, 15, 37, 97, -2],
  [333, 208, 330, 205, 236, 18, 62, 92, -3], [312, 199, 296, 232, 271, 24, 197, 95, -4],
  [347, 198, 371, 229, 284, 19, 197, 99, -4], [327, 155, 331, 146, 156, 17, 197, 103, -7],
  [313, 152, 323, 138, 159, 12, 197, 102, 4], [302, 180, 301, 160, 152, 11, 62, 100, -4],
  [302, 131, 294, 140, 166, 15, 62, 99, -2], [345, 212, 331, 107, 98, 24, 197, 109, 12],
  [311, 168, 325, 139, 154, 11, 197, 105, -5], [289, 208, 314, 169, 214, 19, 62, 108, 14],
  [334, 201, 360, 217, 280, 21, 197, 104, 6], [336, 187, 317, 140, 158, 13, 197, 116, 0],
  [371, 191, 370, 109, 48, 11, 197, 102, -5], [334, 205, 356, 230, 278, 12, 37, 103, 5],
  [380, 200, 389, 249, 303, 21, 62, 103, 13], [277, 139, 248, 85, 99, 20, 197, 108, 14],
  [370, 165, 371, 83, 72, 16, 197, 117, 0], [343, 235, 358, 241, 273, 15, 62, 110, -7],
  [352, 222, 394, 235, 324, 18, 197, 100, -1],
];

export function shardAt(chip: Chip, frame: number, cracks: boolean) {
  const [x0, y0, x1, y1, y2, size, ink, end, growth] = chip;
  const t = (frame - SHATTER_FRAME) / 10;
  const x = x0 + (x1 - x0) * t;
  const y = y0 + (y1 - y0) * t + (y2 - 2 * y1 + y0) * t * (t - 1) / 2;
  const width = size * (0.63 + 0.37 * Math.min(1, t)) + growth * Math.max(0, Math.min(1.4, t - 1));
  const gray = cracks && frame < 99 ? ink : 197;
  return { x, y, width, gray, visible: t >= 0 && frame < end };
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
    uniforms: { extent: { value: 138 * scale } },
    vertexShader: `
      attribute vec2 light;
      varying vec2 tone;
      varying vec2 local;
      varying float offsetY;
      void main() {
        tone = light;
        offsetY = position.y;
        local = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: `
      uniform float extent;
      varying vec2 tone;
      varying vec2 local;
      varying float offsetY;
      void main() {
        if (abs(offsetY) > extent) discard;
        vec2 q = abs(local);
        float d = max(q.x, q.y);
        float blur = max(0.035, tone.y);
        float body = 1.0 - smoothstep(1.0 - blur, 1.0 + blur, d);
        vec2 edge = max(q - 0.9, 0.0);
        float shadow = 0.135 * exp(-dot(edge, edge) * 5.8);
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
        const blur = Math.max(0.035, (p.width - 29) * 0.017);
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
