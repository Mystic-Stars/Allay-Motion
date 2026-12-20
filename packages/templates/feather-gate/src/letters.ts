import type { FontStyle, SetupContext } from '@allay/template-sdk';
import { bool, fontOf, rgbOf } from '../../_lib/src/gui-kit';
import type { metalAt, Pose, TitleSlot } from './layout';

type Point = readonly [x: number, y: number];
type Step = Point | readonly [x1: number, y1: number, x2: number, y2: number, x: number, y: number];

// 自绘的窄体装饰大写。坐标以字身宽 40、高 94 为准，字宽和倾角在运动轨上投影。
// 两点表示直线终点，六个数字表示三次曲线的两处控制点及终点。
function path(first: Point, ...steps: Step[]): Point[] {
  const points = [first];
  for (const step of steps) {
    if (step.length === 2) {
      points.push(step);
      continue;
    }
    const [x, y] = points[points.length - 1]!;
    const [x1, y1, x2, y2, endX, endY] = step;
    const divisions = Math.max(4, Math.ceil(Math.hypot(endX - x, endY - y) / 3));
    for (let i = 1; i <= divisions; i++) {
      const t = i / divisions;
      const s = 1 - t;
      points.push([
        s ** 3 * x + 3 * s * s * t * x1 + 3 * s * t * t * x2 + t ** 3 * endX,
        s ** 3 * y + 3 * s * s * t * y1 + 3 * s * t * t * y2 + t ** 3 * endY,
      ]);
    }
  }
  return points;
}

const capitals: Record<string, Point[][]> = {
  // 月牙与起首的 C 各有自己的收笔，月牙下端是尖角，第二字有向内弯的喙形衬线。
  '☾': [path([39, 6], [35, 16, 31, 30, 34, 38], [28, 34, 26, 22, 29, 7],
    [19, 8, 11, 34, 11, 56], [11, 75, 15, 87, 22, 87], [28, 87, 31, 79, 34, 70],
    [33, 83, 31, 90, 29, 92], [13, 99, 0, 86, .5, 56], [1, 24, 14, 1, 29, 1],
    [34, 1, 37, 3, 39, 6])],
  C: [path([40, 6], [35, 18, 32, 29, 35, 38], [27, 35, 25, 17, 29, 7],
    [18, 7, 11, 36, 11, 54], [11, 75, 15, 87, 23, 87], [29, 87, 33, 80, 36, 70],
    [34, 90], [29, 93, 26, 94, 21, 94], [7, 94, 1, 79, 1, 55],
    [1, 26, 13, 0, 29, 0], [34, 0, 38, 2, 40, 6])],
  O: [
    path([26, 0], [37, 0, 40, 15, 40, 34], [40, 68, 31, 94, 15, 94],
      [4, 94, 0, 77, 0, 57], [0, 26, 10, 0, 26, 0]),
    path([26, 6], [17, 6, 11, 37, 11, 60], [11, 77, 12, 88, 16, 88],
      [26, 88, 31, 55, 31, 32], [31, 14, 30, 6, 26, 6]),
  ],
  L: [path([6.5, .6], [24.6, .6], [22, 3, 21.8, 7, 21.5, 12], [15.4, 86.8], [25, 86.8],
    [26, 73, 31, 65, 40, 62], [36, 71, 35, 84, 39.5, 93.7], [.5, 93.7],
    [3, 93, 3.6, 90, 4, 86], [10.2, 13], [10.2, 6, 8, 3, 6.5, .6])],
  E: [path([5.5, .7], [39, .7], [39.8, 24], [35, 10, 34, 7, 25, 7], [19.6, 7], [18.4, 34],
    [27, 35, 29, 33, 30.5, 29], [30.2, 46], [28, 41, 25, 40, 18.1, 40], [16, 86.4], [26.5, 86.4],
    [27.5, 71, 31, 65, 39.6, 61], [36, 70, 37, 84, 39, 93.6], [1.4, 93.6],
    [4.3, 92, 4.7, 88, 4.9, 83], [8.4, 12], [8.4, 6, 7, 3, 5.5, .7])],
  A: [
    path([19, 1], [25, 1], [36.8, 87], [37.1, 90, 38, 92, 40, 93], [26.5, 93],
      [28, 91, 28, 90, 27.7, 87], [26, 71.6], [12.7, 71.6], [10.2, 87.6],
      [10, 90, 10.3, 92, 12, 93], [0, 93], [2.2, 92, 3, 90, 3.4, 87]),
    path([20.1, 30], [14, 65], [25.2, 65]),
  ],
  R: [
    path([4, .9], [26, .9], [37, .9, 40, 8, 40, 21], [40, 34, 35, 40, 27, 43],
      [32, 54, 31, 84, 40, 93], [35, 93], [28, 86, 29, 51, 21, 42],
      [17, 42], [15, 88], [15, 91, 16, 92, 18, 93], [0, 93],
      [2, 91, 3, 89, 3, 86], [6, 10], [6, 5, 5, 3, 4, .5]),
    path([17.5, 6], [16.3, 36], [22, 36], [30, 36, 33, 30, 33, 20],
      [33, 11, 28, 6, 23, 6]),
  ],
  U: [path([0, 1], [16, 1], [13, 3, 13, 7, 13, 11], [12, 63],
    [12, 81, 14, 87, 21, 87], [28, 87, 30, 78, 30, 63], [31, 11],
    [31, 6, 30, 3, 28, 1], [40, 1], [38, 4, 37, 7, 37, 11], [36, 64],
    [36, 85, 30, 94, 19, 94], [7, 94, 2, 85, 2, 65], [3, 10], [3, 5, 2, 3, 0, 1])],
  S: [path([38, 6], [34, 13, 33, 19, 34, 27], [29, 24, 26, 15, 28, 8],
    [18, 2, 10, 10, 11, 21], [12, 40, 40, 41, 39, 67], [39, 85, 30, 94, 17, 94],
    [10, 94, 4, 91, 1, 87], [5, 65], [8, 80, 12, 88, 19, 88],
    [26, 88, 30, 81, 29, 72], [28, 54, 0, 51, 1, 25], [1, 9, 10, 0, 23, 0],
    [30, 0, 34, 2, 38, 6])],
  '2': [path([1.6, 12], [4, 5, 10, 1.3, 19, 1.3], [30, 1.3, 36.5, 8, 36.5, 22],
    [36.5, 41], [36.5, 59, 15.3, 59, 15.3, 79], [15.3, 85], [28, 85],
    [33, 85, 34, 81, 37.5, 76], [36.8, 92.6], [5.6, 92.6], [5.6, 84],
    [5.6, 55, 26.4, 55, 26.4, 42], [26.4, 23], [26.4, 9, 17, 6, 13, 11],
    [12, 16, 20, 29, 7, 36], [10.5, 27, 4, 19, 1.6, 12])],
};

export function plainFont(font: FontStyle, italic = false) {
  return font.family === 'minecraft:default' && !font.bold && !!font.italic === italic
    && !font.underline && !font.strikethrough && !font.shadow && !font.outline;
}

// 每个字用同一套顶点格式。正面按轮廓各顶点的高度切条，奇偶填充能保留字腔。
// 正面、铜侧墙、迎光棱各有独立法向亮度。侧墙仅沿边界生成。
function metalGeometry(ctx: SetupContext, slots: TitleSlot[]) {
  const { THREE, params } = ctx;
  const font = fontOf(params.headlineFont);
  const serif = bool(params.engraved, true) && plainFont(font)
    && slots.every(slot => Object.hasOwn(capitals, slot.glyph));
  const vertices: number[] = [];
  const paint: number[] = [];
  const indices: number[] = [];

  for (const [index, slot] of slots.entries()) {
    function quad(a: Point, b: Point, c: Point, d: Point, kind: number, light: number) {
      const first = vertices.length / 3;
      const z = kind === 2 ? .024 : kind === 3 ? .012 : 0;
      for (const [j, p] of [a, b, c, d].entries()) {
        vertices.push(p[0] / 20 - 1, p[1] / 47 - 1, kind === 1 && j >= 2 ? -1 : z);
        paint.push(index, kind, light, j < 2 ? 0 : 1);
      }
      indices.push(first, first + 1, first + 2, first, first + 2, first + 3);
    }
    function wall(a: Point, b: Point) {
      const dx = b[0] - a[0];
      const dy = b[1] - a[1];
      const length = Math.hypot(dx, dy);
      if (length < 0.0001) return;
      const nx = dy / length;
      const ny = -dx / length;
      quad(a, b, b, a, 1, 0.6 + nx * 0.3 - ny * 0.36);
      // 窄描边压在斜面之上。以边的朝向决定金属倒角受光，曲线处逐段过渡。
      if (serif) {
        const inset = Math.min(1.85, 1.2 + .35 * length);
        quad(a, b, [b[0] - nx * inset, b[1] - ny * inset],
          [a[0] - nx * inset, a[1] - ny * inset], 3, -.72 * nx - .61 * ny);
      }
      const rimX = nx * .19;
      const rimY = ny * .17;
      quad([a[0] - rimX, a[1] - rimY], [b[0] - rimX, b[1] - rimY],
        [b[0] + rimX, b[1] + rimY], [a[0] + rimX, a[1] + rimY], 2, 0.52 - 0.38 * nx - 0.22 * ny);
    }
    if (serif) {
      const edges: { a: Point; b: Point }[] = [];
      for (const contour of capitals[slot.glyph]!) {
        contour.forEach((a, i) => {
          const b = contour[(i + 1) % contour.length]!;
          wall(a, b);
          if (a[1] !== b[1]) edges.push(a[1] < b[1] ? { a, b } : { a: b, b: a });
        });
      }
      const levels = [...new Set(edges.flatMap(edge => [edge.a[1], edge.b[1]]))].sort((a, b) => a - b);
      for (let i = 1; i < levels.length; i++) {
        const top = levels[i - 1]!;
        const bottom = levels[i]!;
        const cuts = edges.filter(({ a, b }) => a[1] <= top && b[1] >= bottom).map(({ a, b }) => {
          const slope = (b[0] - a[0]) / (b[1] - a[1]);
          return { upper: a[0] + slope * (top - a[1]), lower: a[0] + slope * (bottom - a[1]) };
        }).sort((a, b) => (a.upper + a.lower) - (b.upper + b.lower));
        for (let j = 1; j < cuts.length; j += 2) {
          const left = cuts[j - 1]!;
          const right = cuts[j]!;
          quad([left.upper, top], [left.lower, bottom], [right.lower, bottom], [right.upper, top], 0, 1);
        }
      }
      continue;
    }

    // 用户字形走公开光栅接口，只挤出有墨的行段和外露的边。空墨迹保留排版占位。
    const bitmap = ctx.text.rasterize({ text: slot.glyph, font, size: 2, cells: 2 });
    let left = bitmap.width, top = bitmap.height, right = -1, bottom = -1;
    function ink(x: number, y: number) {
      return x >= 0 && x < bitmap.width && y >= 0 && y < bitmap.height && bitmap.data[y * bitmap.width + x] === 1;
    }
    for (let y = 0; y < bitmap.height; y++) {
      for (let x = 0; x < bitmap.width; x++) {
        if (!ink(x, y)) continue;
        left = Math.min(left, x);
        right = Math.max(right, x);
        top = Math.min(top, y);
        bottom = Math.max(bottom, y);
      }
    }
    if (right < left || bottom < top) continue;
    const dx = 40 / (right - left + 1);
    const dy = 94 / (bottom - top + 1);
    for (let y = top; y <= bottom; y++) {
      const y0 = (y - top) * dy;
      const y1 = y0 + dy;
      let start = 0;
      for (let x = left; x <= right; x++) {
        if (!ink(x, y)) continue;
        const x0 = (x - left) * dx;
        const x1 = x0 + dx;
        if (!ink(x - 1, y)) {
          start = x0;
          wall([x0, y1], [x0, y0]);
        }
        if (!ink(x, y - 1)) wall([x0, y0], [x1, y0]);
        if (!ink(x, y + 1)) wall([x1, y1], [x0, y1]);
        if (!ink(x + 1, y)) {
          wall([x1, y0], [x1, y1]);
          quad([start, y0], [start, y1], [x1, y1], [x1, y0], 0, 1);
        }
      }
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(vertices), 3));
  geometry.setAttribute('paint', new THREE.BufferAttribute(new Float32Array(paint), 4));
  geometry.setIndex(indices);
  return geometry;
}

const vertexShader = `
  attribute vec4 paint;
  uniform vec3 centers[COUNT];
  uniform vec3 across[COUNT];
  uniform vec3 down[COUNT];
  varying vec3 local;
  varying vec3 surface;
  varying vec3 projected;
  void main() {
    int index = int(paint.x);
    vec3 center = centers[index];
    vec2 xy = center.xy + position.x * across[index].xy + position.y * down[index].xy;
    // 斜投影：字越高，能看到的下侧越深。背面的横向消失点靠向画幅中央。
    vec2 depth = vec2((320. - xy.x) * .031, 8.85 + (170. - xy.y) * .026);
    xy -= depth * position.z * down[index].z;
    projected = vec3(xy, center.z);
    surface = paint.yzw;
    local = position;
    gl_Position = projectionMatrix * modelViewMatrix *
      vec4(xy.x - 320., 180. - xy.y, across[index].z + 9. * position.z, 1.);
  }`;

const fragmentShader = `
  uniform vec3 faceColor, sideColor, exposure;
  uniform float frame;
  varying vec3 local, projected;
  varying vec3 surface;
  void main() {
    float reveal = smoothstep(-2., 33., projected.y);
    float floorY = 336. + 50. * smoothstep(275., 280., frame);
    float alpha = projected.z * reveal * (1. - smoothstep(floorY - 44., floorY, projected.y));
    if (alpha < .001) discard;
    float t = .5 + .5 * local.y;
    float highlight = exp(-70. * pow(abs(t - .21 + .07 * local.x), 2.));
    float sheen = sin(6. * local.x + 2.4 * t + .018 * projected.x);
    float bevel = sin(11. * local.x - 1.9 * t + .035 * projected.x);
    float center = 1. - smoothstep(38.,100.,abs(projected.x - 305.));
    float warmEdge = smoothstep(.36,1.,t);
    vec3 warm = mix(vec3(.963,1.012,1.33),vec3(.916,.70,.46),warmEdge);
    warm.g += center * (.055 + .09 * smoothstep(.35,.85,t));
    warm.b -= .16 * smoothstep(.14,.48,t) * (1. - smoothstep(.6,.91,t));
    vec3 metal = faceColor * warm * (.961 + .057 * sheen + .035 * bevel + .04 * highlight);
    metal *= .69 + .31 * smoothstep(0., .14, t);
    metal += vec3(.048,.028,.006) * highlight;
    if (surface.x > 2.5) {
      float shine = (1. - smoothstep(0.,1.,surface.z)) * surface.y;
      metal += vec3(.34,.27,.13) * shine;
    } else if (surface.x > 1.5) {
      metal = mix(metal, vec3(1., .91, .60), clamp(surface.y, 0., 1.) * .70);
    } else if (surface.x > .5) {
      float bounce = .48 + .57 * (1. - t) + .14 * cos(5. * local.x);
      metal = sideColor * (.44 + .78 * surface.y) * bounce * (1. + .36 * local.z);
      metal += vec3(.21,.115,.021) * smoothstep(.90,1.,-local.z) * max(0.,surface.y);
      metal += vec3(.078,.03,.003) * smoothstep(-.21,0.,local.z);
    }
    // 飞近时字面先见铜色反光，进入焦平面后转黄。落到下沿时先褪冷光。
    float cold = smoothstep(.5,4.6,frame);
    metal *= mix(vec3(.30,.11,.05),vec3(1.),cold);
    metal.gb *= mix(vec2(.63,.46),vec2(1.),smoothstep(2.,22.,frame));
    metal.rg *= exposure.xy;
    metal.gb *= 1. - .42 * exposure.z * smoothstep(282.,335.,projected.y);
    gl_FragColor = vec4(clamp(metal, 0., 1.), alpha);
  }`;

export function buildTitle(ctx: SetupContext, slots: TitleSlot[]) {
  const { THREE, params } = ctx;
  const count = Math.max(1, slots.length);
  const centers = Array.from({ length: count }, () => new THREE.Vector3());
  const across = Array.from({ length: count }, () => new THREE.Vector3());
  const down = Array.from({ length: count }, () => new THREE.Vector3());
  const frame = { value: 0 };
  const geometry = metalGeometry(ctx, slots);
  const exposure = new THREE.Vector3(1, 1, 1);
  const material = new THREE.ShaderMaterial({
    defines: { COUNT: count }, vertexShader, fragmentShader,
    side: THREE.DoubleSide, transparent: true, depthWrite: true,
    uniforms: {
      centers: { value: centers }, across: { value: across }, down: { value: down }, frame, exposure: { value: exposure },
      faceColor: { value: new THREE.Color(rgbOf(params.faceColor, '#E4CF68')) },
      sideColor: { value: new THREE.Color(rgbOf(params.sideColor, '#A75205')) },
    },
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 30;
  return {
    mesh,
    update(f: number, poses: Pose[], metal: ReturnType<typeof metalAt>) {
      exposure.set(metal.red, metal.green, metal.warmth);
      frame.value = f;
      mesh.visible = poses.some(p => p.opacity > 0);
      poses.forEach((pose, i) => {
        centers[i]!.set(pose.x, pose.y, pose.opacity);
        // 第三字越过第二字的下端。固定层序也适用于相邻字位共用轨迹的长标题。
        across[i]!.set(pose.ax, pose.ay, 15 + i * 0.15 + (slots[i]!.track === 2 ? 11 : 0));
        down[i]!.set(pose.bx, pose.by, slots[i]!.height);
      });
    },
    dispose() {
      geometry.dispose();
      material.dispose();
    },
  };
}
