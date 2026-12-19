// D019。原创的双面石印。外轮廓、斜切边、嵌线、凹面和发光刻痕合为一个带顶点色的网格。
import type { SetupContext } from '@allay/template-sdk';
import { FIELD, type RuneFrame } from './layout';

type Point = readonly [number, number];
type Vertex = readonly [number, number, number];
type Texture = InstanceType<SetupContext['THREE']['Texture']>;
type Color = InstanceType<SetupContext['THREE']['Color']>;

const OUTLINE: readonly Point[] = [
  [-10, 116], [-86, 36], [-96, 17], [-96, -16], [-85, -34], [-9, -116],
  [9, -116], [85, -34], [96, -16], [96, 17], [86, 36], [10, 116],
];

// 镜面两侧用相同的刻痕，中心切出菱形，柄下两翼朝上张开。
const STROKES: readonly { start: Point; end: Point; width: number }[] = [
  { start: [0, 70], end: [-42, 29], width: 12 },
  { start: [-42, 29], end: [0, -12], width: 12 },
  { start: [0, -12], end: [42, 29], width: 12 },
  { start: [42, 29], end: [0, 70], width: 12 },
  { start: [0, -9], end: [0, -69], width: 13 },
  { start: [-33, -10], end: [0, -42], width: 10 },
  { start: [0, -42], end: [33, -10], width: 10 },
];

function carvedStone(ctx: SetupContext, accent: string) {
  const { THREE } = ctx;
  const points: number[] = [];
  const colors: number[] = [];
  const cyan = new THREE.Color(accent);
  const glint = cyan.clone().lerp(new THREE.Color('#FFFFFF'), 0.8);
  const shadow = new THREE.Color('#081323');
  const edge = new THREE.Color('#335072').lerp(cyan, 0.15);
  const face = new THREE.Color('#142641');
  const cut = new THREE.Color('#476883');
  const at = (p: Point, s: number, z: number): Vertex => [p[0] * s, p[1] * s, z];

  function triangle(a: Vertex, b: Vertex, c: Vertex, color: Color, tip = color) {
    points.push(...a, ...b, ...c);
    colors.push(color.r, color.g, color.b, color.r, color.g, color.b, tip.r, tip.g, tip.b);
  }

  function quad(a: Vertex, b: Vertex, c: Vertex, d: Vertex, color: Color) {
    triangle(a, b, c, color);
    triangle(a, c, d, color);
  }

  // 每条边按左上方光源烘明暗，外侧厚 18，内凹两层。正反面共用轮廓，背面反转绕序。
  for (let i = 0; i < OUTLINE.length; i++) {
    const a = OUTLINE[i]!;
    const b = OUTLINE[(i + 1) % OUTLINE.length]!;
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const sun = 0.5 - (0.8 * dx + 0.6 * dy) / (2 * Math.hypot(dx, dy));
    quad(at(a, 1, -9), at(b, 1, -9), at(b, 1, 9), at(a, 1, 9), shadow.clone().lerp(edge, 0.32 * sun));
    for (const side of [1, -1]) {
      const p = side === 1 ? a : b;
      const q = side === 1 ? b : a;
      const rim = (outer: number, z0: number, inner: number, z1: number, color: Color) => {
        quad(at(p, outer, z0 * side), at(q, outer, z0 * side), at(q, inner, z1 * side), at(p, inner, z1 * side), color);
      };
      rim(1, 9, 0.96, 14, shadow.clone().lerp(cut, sun));
      rim(0.96, 14, 0.89, 22, edge.clone().multiplyScalar(0.36 + 1.48 * sun));
      rim(0.89, 22, 0.86, 22, cyan.clone().lerp(glint, 0.72 * sun));
      rim(0.86, 22, 0.78, 18, shadow.clone().lerp(edge, 0.52 * (1 - sun)));
      triangle(at(p, 0.78, side * 18), at(q, 0.78, side * 18), [0, 0, side * 16], face.clone().multiplyScalar(0.8 + 0.4 * sun), shadow);
    }
  }

  // 发光刻痕采用两条斜面，槽边比脊线暗。端部延伸半个线宽，让折角连续。
  for (const side of [1, -1]) {
    for (const { start, end, width } of STROKES) {
      const a = side === 1 ? start : end;
      const b = side === 1 ? end : start;
      const dx = b[0] - a[0];
      const dy = b[1] - a[1];
      const half = width / (2 * Math.hypot(dx, dy));
      const dot = (p: Point, along: number, across: number, z: number): Vertex => [
        p[0] + (along * dx - across * dy) * half,
        p[1] + (along * dy + across * dx) * half,
        side * z,
      ];
      const lowA = dot(a, -0.81, -1, 18.3);
      const lowB = dot(b, 0.81, -1, 18.3);
      const highA = dot(a, -0.81, 1, 18.3);
      const highB = dot(b, 0.81, 1, 18.3);
      const midA = dot(a, -0.74, 0, 24);
      const midB = dot(b, 0.74, 0, 24);
      quad(lowA, lowB, midB, midA, side === 1 ? cyan : glint);
      quad(midA, midB, highB, highA, side === 1 ? glint : cyan);
      triangle(lowA, midA, highA, cyan);
      triangle(highB, midB, lowB, glint);
    }
    const crystal: Point[] = [[0, 48], [-14 * side, 29], [0, 10], [14 * side, 29]];
    for (let i = 0; i < crystal.length; i++) {
      triangle(at(crystal[i]!, 1, 19 * side), at(crystal[(i + 1) % 4]!, 1, 19 * side),
        [0, 29, 32 * side], i === 0 ? glint : cyan, glint);
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(points), 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(colors), 3));
  const material = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true });
  const object = new THREE.Mesh(geometry, material);
  return {
    object,
    update(frame: RuneFrame) {
      material.opacity = frame.alpha;
      material.color.setRGB(1 + frame.flash * 0.48, 1 + frame.flash * 0.48, 1 + frame.flash * 0.48);
    },
    dispose() {
      geometry.dispose();
      material.dispose();
    },
  };
}

/** 动画按单帧宽高比等比适配，用户图像仍交给精灵接口播放和回收。 */
export function iconSize(image: unknown) {
  if (image && typeof image === 'object' && 'width' in image && 'height' in image
    && typeof image.width === 'number' && typeof image.height === 'number'
    && image.width > 0 && image.height > 0 && Number.isFinite(image.width) && Number.isFinite(image.height)) {
    const scale = FIELD.icon / Math.max(image.width, image.height);
    return { width: image.width * scale, height: image.height * scale };
  }
  return { width: FIELD.icon, height: FIELD.icon };
}

export function runeIcon(ctx: SetupContext, texture: Texture | null, accent: string) {
  if (!texture) return carvedStone(ctx, accent);
  const animation = ctx.resources.animation(texture);
  const dims = iconSize(animation ? { width: animation.frameWidth, height: animation.frameHeight } : texture.image);
  const sprite = ctx.sprite.create(texture);
  sprite.setSize(dims.width, dims.height);
  return {
    object: sprite.object,
    update(frame: RuneFrame) {
      // 翻过侧面后保持图案正读，背面也显示用户选择的正面。
      sprite.object.rotation.y = Math.cos(frame.yaw) < 0 ? Math.PI : 0;
      sprite.setOpacity(frame.alpha);
    },
    dispose() {
      // 精灵和贴图由资源栈持有。
    },
  };
}
