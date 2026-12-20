import { str } from '../../_lib/src/gui-kit';
import type { Drawing, Node } from './drawing';
import { phase } from './motion';

interface Cell {
  x: number;
  y: number;
  z: number;
  size: number;
  color: string;
  yaw: number;
  tilt: number;
}

// 同种方块共用实例批次。颜色只调暗模型受光面，不替换资源栈里的纹理。
function landscape(d: Drawing, parent: Node) {
  const { THREE, params, resources } = d.ctx;
  const batches = new Map<string, Cell[]>();
  function place(key: string, x: number, y: number, z: number, size: number, color = '#ffffff', yaw = 0, tilt = 0) {
    const id = str(params[key], '');
    if (!id) return;
    const batch = batches.get(id) ?? [];
    batch.push({ x, y, z, size, color, yaw, tilt });
    batches.set(id, batch);
  }
  async function build() {
    await Promise.all([...batches].map(async ([id, cells]) => {
      const handle = await resources.block(id, { optional: true, shading: true });
      if (!handle) return;
      const instances = handle.instanced(cells.length);
      const transform = new THREE.Object3D();
      cells.forEach((cell, i) => {
        transform.position.set(cell.x, -cell.y, cell.z);
        transform.rotation.set(cell.tilt, cell.yaw, 0);
        transform.scale.setScalar(cell.size);
        transform.updateMatrix();
        instances.setMatrix(i, transform.matrix);
        instances.setTint(i, cell.color);
      });
      instances.commit();
      parent.add(instances.object);
    }));
  }
  return { place, build };
}

type Place = ReturnType<typeof landscape>['place'];

// 近景树按四个枝端搭建。中间两条深色斜枝从根部阶梯上升，花冠分背光、正面和亮顶三层。
function cherryTree(d: Drawing, place: Place, x: number, y: number, z: number, size: number, id: number) {
  const rng = d.ctx.random(`tree-${id}`);
  const branches = [
    [[0, 0], [0, 1], [0, 2], [0, 3], [-1, 3], [-2, 4], [-3, 4], [-4, 4], [-4, 5], [-4, 6]],
    [[0, 4], [1, 5], [2, 6], [3, 7], [4, 8], [5, 9], [5, 10]],
    [[1, 2], [2, 2], [3, 2], [4, 3], [5, 3], [6, 4], [7, 5], [8, 6]],
    [[1, 1], [2, 1], [2, 2], [2, 3]],
  ] as const;
  branches.forEach((branch, i) => {
    const depth = z + (i === 3 ? 2 : i === 2 ? -1 : 0) * size;
    for (const [u, v] of branch) {
      place('trunk', x + u * size, y - v * size, depth, 1.08 * size, '#f4dbc7', -0.14, -0.12);
    }
    const [a, b] = branch[branch.length - 1]!;
    const span = [3, 3, 2, 2][i]!;
    for (let u = -span; u <= span; u++) {
      const h = Math.round(2.9 - 1.9 * Math.abs(u / span) + rng.range(-0.6, 0.7));
      for (let v = 0; v <= h; v++) {
        if (v === 0 && rng.next() < 0.36) continue;
        const shade = v === h ? '#fff6fb' : u < 0 ? '#ff94d3' : '#bdacff';
        place(v === 0 ? 'petalShadow' : 'petal', x + (a + u) * size, y - (b + v) * size,
          depth + rng.int(-1, 1) * size, size * 1.11, shade, -0.16, -0.14);
      }
    }
  });
}

export async function terrain(d: Drawing, parent: Node) {
  const arena = d.group(parent);
  const island = landscape(d, arena);
  const rng = d.ctx.random('rim');
  for (let i = 0; i < 190; i++) {
    const angle = i * Math.PI * 2 / 190;
    const u = Math.cos(angle), v = Math.sin(angle);
    const edge = 324 + rng.range(-3, 3);
    const tiles = 2 + Math.round(3 * (0.5 + 0.5 * v) * rng.next());
    for (let j = 0; j < tiles; j++) {
      island.place(j === 0 ? 'grass' : 'cliff', 337 + u * edge, 209 + 79 * v + j * 9, 93 * v - 43,
        10.9, j === 0 ? '#f5fadd' : rng.pick(['#a47747', '#b1a74d', '#635443', '#efe157']), angle, 0.25);
    }
    if (i % 2 === 0) island.place('path', 337 + u * 283, 206 + 68 * v, 81 * v - 42, 11, '#e5d8c7', angle, 0.3);
  }
  for (let i = 0; i < 420; i++) {
    const angle = rng.range(0, Math.PI * 2);
    const radius = Math.sqrt(rng.next()) * 0.81;
    const x = 337 + 324 * radius * Math.cos(angle);
    const y = 207 + 79 * radius * Math.sin(angle);
    const path = Math.abs(x - 337) < 35 || Math.abs(y - 207) < 11 || Math.abs(radius - 0.48) < 0.085;
    island.place(path ? 'path' : 'grass', x, y - rng.range(0, 7), y - 242, rng.range(7, 13),
      path ? '#eeecff' : rng.pick(['#84d265', '#aec767', '#dff490']), -0.32, 0.26);
  }
  cherryTree(d, island.place, 213, 215, -18, 6.65, 0);
  cherryTree(d, island.place, 409, 218, -8, 8.5, 1);
  cherryTree(d, island.place, 309, 188, -47, 5.6, 2);
  for (const x of [295, 331, 367]) {
    for (let i = 0; i < 6; i++) island.place('path', x, 211 - i * 6, 1, 6.3, '#af9d81');
  }
  for (let i = 0; i < 17; i++) island.place('trunk', 283 + 6 * i, 176, 1, 6.3);

  const garden = d.group(parent);
  const podium = landscape(d, garden);
  cherryTree(d, podium.place, 167, 352, -56, 13.8, 3);
  for (let i = 0; i < 151; i++) {
    const x = i * 4.32;
    podium.place('grass', x, 353 + rng.range(-3, 4), -87, 7.3, '#b8ed69', 0.12, 0.08);
    if (rng.next() > .4) podium.place('grass', x, 360 + rng.range(-2, 3), -41, 8.1,
      rng.pick(['#88995d', '#afdf52', '#edfd75']), 0.17, 0.11);
  }
  // 主台顶部约在 (365,327)，左方与右方各露出一座低台。
  for (const [x, y, size] of [[17, 366, 108], [373, 375, 98], [585, 371, 84]] as const) {
    podium.place('podium', x, y, 19, size, '#b3e5ff', -0.23, 0.07);
    podium.place('cap', x - size * .56, y - 1.6, 12, size * 0.97, '#fff6c6', -0.19, 0.07);
  }
  await Promise.all([island.build(), podium.build()]);
  return (f: number) => {
    arena.visible = f >= 142 && f < 235;
    garden.visible = f >= 235;
    const distance = phase(f, 143, 235);
    const scale = 1 - .143 * distance;
    arena.scale.setScalar(scale);
    arena.position.set(320 * (1 - scale) - 13 * distance, -202 * (1 - scale) + distance * 10, 0);
    garden.position.set(-9 * phase(f, 302, 346), 12 * phase(f, 235, 306) - 12 - 28 * phase(f, 308, 346), 0);
  };
}
