// D018。公开实体负责箱子和开盖；另加一组随箱盖运动的金属包角。
// 没有实体时在同一副铰链上装上原创的镶板、内衬和锁扣，保留开箱动作。
import type { EntityHandle, SetupContext } from '@allay/template-sdk';
import { CHESTS, type ChestKind } from './layout';

type Piece = [x: number, y: number, z: number, w: number, h: number, d: number, color: string];

function panels(body: Piece[], lid: Piece[], kind: ChestKind) {
  const { wood, trim, core } = CHESTS[kind];
  const dark = '#281C29';
  body.push([0, 0.6, 0, 14, 1.2, 14, dark], [0, 1.4, 0, 13, 0.5, 13, '#3E2232']);
  for (const sign of [-1, 1]) {
    // 四面独立，留出真正的内腔和横板间的暗缝。
    body.push([0, 5.1, sign * 6.4, 14, 8.25, 1, dark], [sign * 6.4, 5.1, 0, 1, 8.25, 12, dark]);
    for (let row = 0; row < 3; row++) {
      const y = 2.45 + row * 2.53;
      body.push([0, y, sign * 6.51, 13.9, 2.35, 1, wood], [sign * 6.51, y, 0, 1, 2.35, 12.6, wood]);
    }
    body.push([0, 9.1, sign * 6.45, 14.1, 0.5, 1.2, trim], [sign * 6.45, 9.1, 0, 1.2, 0.5, 11.7, trim]);
  }
  lid.push([0, 1.55, 7, 14, 3.1, 14, dark], [0, 2.1, 7, 14.04, 3.2, 14.04, wood]);
  for (let i = 0; i < 5; i++) {
    lid.push([0, 3.95, 1.4 + i * 2.8, 13.65, 0.95, 2.65, wood]);
  }
  lid.push([0, 4.56, 7, 12.8, 0.47, 11, wood], [0, 0.3, 14.4, 2.2, 3.6, 1, trim]);
  lid.push([0, 0.45, 14.96, 0.65, 1.2, 0.16, dark], [0, -0.04, 7, 9, 0.16, 9, wood]);
  for (const x of [-4.2, 4.2]) lid.push([x, -0.15, 7, 0.38, 0.22, 9, core]);
}

function fittings(body: Piece[], lid: Piece[], kind: ChestKind) {
  const { trim, core, wood } = CHESTS[kind];
  const edge = kind === 'obsidian' ? '#332443' : '#55332D';
  for (const sign of [-1, 1]) {
    const x = sign * 5.36;
    body.push([x, 4.62, 0, 1.25, 9.14, 14.35, edge]);
    lid.push([x, 2.55, 7, 1.25, 5.21, 14.35, edge]);
    lid.push([x, 5.19, 7, 0.84, 0.17, 14.12, trim]);
    for (const z of [-6.4, 6.4]) {
      body.push([sign * 6.4, 1.12, z, 1.86, 2.24, 1.85, trim]);
      body.push([sign * 6.4, 8.12, z, 1.86, 1.64, 1.85, trim]);
      lid.push([sign * 6.4, 3.98, z + 7, 1.86, 2.26, 1.85, trim]);
    }
    for (const y of [2.8, 6.52]) body.push([x, y, 7.21, 0.57, 0.57, 0.21, core]);
    if (kind === 'supply') {
      // 补给箱侧边的十字搭扣和浅色束带。
      body.push([sign * 7.12, 5.1, 0, 0.35, 6.7, 6.7, wood]);
      body.push([sign * 7.35, 5.1, 0, 0.22, 1.65, 5.05, core]);
      body.push([sign * 7.36, 5.1, 0, 0.23, 5.05, 1.65, core]);
      lid.push([sign * 3, 2.5, 7, 1.35, 5.21, 14.35, trim]);
    } else if (kind === 'obsidian') {
      body.push([sign * 7.14, 4.88, 0, 0.4, 2.3, 5.3, trim]);
      body.push([sign * 7.15, 4.88, 0, 0.45, 4.3, 2.9, trim]);
      body.push([sign * 7.41, 4.88, 0, 0.18, 1.5, 1.5, core]);
      lid.push([sign * 2.8, 5.05, 7, 0.85, 0.38, 6.4, trim]);
    }
  }
}

export function makeChest(ctx: SetupContext, kind: ChestKind, entity: EntityHandle | null) {
  const { THREE } = ctx;
  const root = new THREE.Object3D();
  if (entity) root.add(entity.object);
  const body: Piece[] = [];
  const lid: Piece[] = [];
  if (!entity) panels(body, lid, kind);
  fittings(body, lid, kind);

  // 顶面、正面、侧面三档明暗。箱身和盖子各一次绘制，矩阵在 setup 固定。
  const geo = new THREE.BoxGeometry(1, 1, 1);
  const normals = geo.getAttribute('normal')!;
  const shades = new THREE.BufferAttribute(new Float32Array(normals.count * 3), 3);
  for (let i = 0; i < normals.count; i++) {
    const value = normals.getY(i) > 0 ? 1 : Math.abs(normals.getZ(i)) > 0 ? 0.75 : 0.48;
    shades.setXYZ(i, value, value, value);
  }
  geo.setAttribute('color', shades);
  const material = new THREE.MeshBasicMaterial({ vertexColors: true });
  function batch(pieces: Piece[]) {
    const mesh = new THREE.InstancedMesh(geo, material, pieces.length);
    const matrix = new THREE.Matrix4();
    pieces.forEach(([x, y, z, w, h, d, color], i) => {
      mesh.setMatrixAt(i, matrix.makeScale(w, h, d).setPosition(x, y, z));
      mesh.setColorAt(i, new THREE.Color(color));
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.scale.setScalar(1 / 16);
    return mesh;
  }
  const fixed = batch(body);
  const hinge = batch(lid);
  hinge.position.set(0, 9 / 16, -7 / 16);
  root.add(fixed, hinge);

  const liner = new THREE.PlaneGeometry(0.73, 0.73);
  const light = new THREE.MeshBasicMaterial({ color: CHESTS[kind].core, transparent: true, depthWrite: false });
  const opening = new THREE.Mesh(liner, light);
  opening.rotation.x = -Math.PI / 2;
  opening.position.y = 0.63;
  opening.renderOrder = 2;
  root.add(opening);
  return {
    root,
    open(amount: number) {
      entity?.setPose({ controls: { lid: amount } });
      // lid 控制量自带三次缓出，包角只在这里跟随一次。
      hinge.rotation.x = -Math.PI / 2 * (1 - (1 - amount) ** 3);
      light.opacity = Math.min(1, amount * 4);
    },
    dispose() {
      fixed.dispose();
      hinge.dispose();
      geo.dispose();
      material.dispose();
      liner.dispose();
      light.dispose();
    },
  };
}
