import type { SetupContext, StructureInput, StructureMesh } from '@allay/template-sdk';

type Gain = readonly [number, number, number];

// 只作用在本次搭建的房间。原版贴图和引擎已有的面明暗保留，系数乘在线性顶点色上。
// 楼板背面和下层廊道偏暗，铜灯亮面与上层开敞处不吃这层遮蔽。
export function chamberLight(grid: StructureInput) {
  const [width, height, depth] = grid.size;
  const flags = grid.palette.map(id => ({
    solid: !/:(air|cobweb|copper_grate|trial_spawner)\b/.test(id),
    lamp: id.includes('copper_bulb'),
    green: id.includes('oxidized'),
    copper: /:(copper_block|cut_copper_slab)\b/.test(id),
    grille: id.includes('copper_grate'),
    platform: id.includes('tuff_brick_slab') || id.includes('polished_tuff'),
    web: id.includes('cobweb'),
    cage: id.includes('trial_spawner'),
  }));
  const cell = (x: number, y: number, z: number) =>
    x < 0 || x >= width || y < 0 || y >= height || z < 0 || z >= depth
      ? flags[0]! : flags[grid.blocks[(y * depth + z) * width + x]!]!;
  // 顶点旁四根立柱各查一次上方楼板。先存垂直方向上的最高遮挡，避免逐面向上遍历。
  const ceilings = new Int16Array(width * depth).fill(-1);
  for (let z = 0; z < depth; z++) {
    for (let x = 0; x < width; x++) {
      for (let y = height - 1; y >= 0; y--) {
        if (!cell(x, y, z).solid) continue;
        ceilings[z * width + x] = y;
        break;
      }
    }
  }

  return (cx: number, cy: number, cz: number, x: number, y: number, z: number): Gain => {
    const m = cell(cx, cy, cz);
    if (m.lamp) return [1.07, 1.03, 1.04];
    if (m.cage) return [0.72, 0.57, 0.53];
    if (m.web) return [0.59, 0.59, 0.57];

    let neighbors = 0;
    let cover = 0;
    for (let i = 0; i < 4; i++) {
      const u = Math.round(x) - (i & 1);
      const w = Math.round(z) - (i >> 1);
      const v = Math.round(y);
      if (cell(u, v, w).solid) neighbors++;
      if (cell(u, v - 1, w).solid) neighbors++;
      if (u >= 0 && u < width && w >= 0 && w < depth && ceilings[w * width + u]! >= v + 2 && !cell(u, v + 1, w).solid) cover++;
    }
    // 平墙角点邻四格，凹角六至七格。低处只有相邻的楼板能挡住顶光。
    const corner = 1 - 0.16 * Math.max(0, neighbors - 4);
    const exposure = corner * (cy < 6 ? 1 - 0.09 * cover : 1);
    let gain: Gain;
    if (m.green) {
      gain = cy === 1 ? [1.04, 0.85, 0.74] : [1.09, 0.95, 0.83];
    } else if (m.copper) {
      gain = [0.87, 0.78, 0.97];
    } else if (m.grille) {
      gain = [0.78, 0.8, 0.72];
    } else if (m.platform && cy >= 8 || cy === 0) {
      gain = [0.82, 0.8, 0.78];
    } else {
      gain = [0.98, 0.93, 0.9];
    }
    return [gain[0] * exposure, gain[1] * exposure, gain[2] * exposure];
  };
}

// 从面的中心沿法线退回所属格。用放置网格找材质，合并图集和资源包替换都不依赖纹理名。
export function shadeCorners(THREE: SetupContext['THREE'], mesh: StructureMesh, grid: StructureInput) {
  const light = chamberLight(grid);
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  const center = new THREE.Vector3();
  mesh.object.traverse(object => {
    if (!(object instanceof THREE.Mesh)) return;
    const pos = object.geometry.getAttribute('position');
    const color = object.geometry.getAttribute('color');
    if (!pos || !color || pos.count !== color.count || pos.count % 4 !== 0) return;
    for (let base = 0; base < pos.count; base += 4) {
      a.set(pos.getX(base), pos.getY(base), pos.getZ(base));
      b.set(pos.getX(base + 1), pos.getY(base + 1), pos.getZ(base + 1));
      c.set(pos.getX(base + 2), pos.getY(base + 2), pos.getZ(base + 2));
      center.copy(a).add(c).multiplyScalar(0.5);
      const normal = b.sub(a).cross(c.sub(a)).normalize();
      center.add(normal.multiplyScalar(-0.001));
      const cx = Math.floor(center.x);
      const cy = Math.floor(center.y);
      const cz = Math.floor(center.z);
      for (let i = base; i < base + 4; i++) {
        const [r, g, blue] = light(cx, cy, cz, pos.getX(i), pos.getY(i), pos.getZ(i));
        color.setXYZ(i, color.getX(i) * r, color.getY(i) * g, color.getZ(i) * blue);
      }
    }
    color.needsUpdate = true;
  });
}
