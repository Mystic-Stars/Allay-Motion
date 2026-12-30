// 固定的正交等轴镜头看一座结构（ccleaf-234 的卡，docs/ccleaf-234-plan.md；C101 的做法抽出来给后来的卡用）：
// 方位角、俯视角定镜头；结构按看得见的方块算投影后的包围盒，缩放、位置都以包围盒中心为准。没有结构时退回画一件物品。
// 只用公开类型面里的接口（复制出去的模板按 jsconfig 做 checkJs）。在 setup 里建，update 里只改 pivot 的缩放、位置。
import type { SetupContext, StructureMesh } from '@allay/template-sdk';
import { optionalStructure } from './optional-structure';

type Three = SetupContext['THREE'];
type Object3D = InstanceType<Three['Object3D']>;
type Vector3 = InstanceType<Three['Vector3']>;

export interface IsoStructureOptions {
  /** 结构 ID（structure 参数的值） */
  structure: string;
  /** 没有结构时画的物品 */
  fallbackItem: string;
  /** 方位角（度，从南 +z 起往东为正）、俯视角（度） */
  azimuth: number;
  elevation: number;
  /** 哪些方块要画（剖开）；不给时全画 */
  visible?: (c: { x: number; y: number; z: number }) => boolean;
}

export interface IsoStructure {
  /** 加进 scene 的根：缩放、位置改它（位置用 place 换算） */
  pivot: Object3D;
  /** 投影后的包围盒宽、高（以格为单位） */
  width: number;
  height: number;
  /** 一格多少设计单位（包围盒中心挪到 pivot 原点） */
  setUnit(unit: number): void;
  /** 把屏幕上的偏移（设计单位，+y 向上）换成 pivot 的位置 */
  place(x: number, y: number): void;
  /** 屏幕上的偏移（设计单位，+y 向上）对应的世界坐标（沿镜头的右、上方向） */
  toWorld(x: number, y: number): Vector3;
  /** 让一个对象正对镜头（名牌这类平面的东西） */
  faceCamera(obj: Object3D): void;
  dispose(): void;
}

export async function isoStructure(ctx: SetupContext, opts: IsoStructureOptions): Promise<IsoStructure> {
  const { THREE, stage, scene } = ctx;
  const W = stage.width;
  const H = stage.height;
  const az = (opts.azimuth * Math.PI) / 180;
  const el = (opts.elevation * Math.PI) / 180;
  const dir = new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el));
  const camera = new THREE.OrthographicCamera(-W / 2, W / 2, H / 2, -H / 2, 0.1, 100000);
  camera.position.copy(dir).multiplyScalar(50000);
  camera.lookAt(0, 0, 0);
  ctx.setCamera(camera);
  // 镜头的右、上方向（和 lookAt 一致）：公开类型面里没有 matrixWorld，按角度算
  const right = new THREE.Vector3(Math.cos(az), 0, -Math.sin(az));
  const up = dir.clone().cross(right);

  const pivot = new THREE.Group();
  scene.add(pivot);
  const inner = new THREE.Group();
  pivot.add(inner);

  let x0 = Infinity;
  let x1 = -Infinity;
  let y0 = Infinity;
  let y1 = -Infinity;
  const p = new THREE.Vector3();
  const addPoint = (v: Vector3) => {
    const a = v.dot(right);
    const b = v.dot(up);
    if (a < x0) x0 = a;
    if (a > x1) x1 = a;
    if (b < y0) y0 = b;
    if (b > y1) y1 = b;
  };

  const structure = opts.structure ? await optionalStructure(ctx, opts.structure, opts.visible !== undefined) : null;
  let mesh: StructureMesh | null = null;
  if (structure) {
    mesh = structure.mesh();
    for (let i = 0; i < structure.blockCount; i++) {
      const c = structure.block(i);
      if (opts.visible && !opts.visible(c)) {
        mesh.setBlock(i, [0, 0, 0], 0);
        continue;
      }
      for (let k = 0; k < 8; k++) addPoint(p.set(c.x + (k & 1), c.y + ((k >> 1) & 1), c.z + ((k >> 2) & 1)));
    }
    mesh.commit();
    inner.add(mesh.object);
  } else {
    const item = (await ctx.resources.item(opts.fallbackItem)).single();
    item.position.set(0.5, 0.5, 0.5);
    inner.add(item);
    for (let k = 0; k < 8; k++) addPoint(p.set(k & 1, (k >> 1) & 1, (k >> 2) & 1));
  }
  if (!Number.isFinite(x0)) {
    x0 = y0 = 0;
    x1 = y1 = 1;
  }
  const cx = (x0 + x1) / 2;
  const cy = (y0 + y1) / 2;
  const target = new THREE.Vector3();
  return {
    pivot,
    width: Math.max(1e-3, x1 - x0),
    height: Math.max(1e-3, y1 - y0),
    setUnit(unit) {
      inner.scale.setScalar(unit);
      inner.position.copy(right).multiplyScalar(-cx * unit).add(up.clone().multiplyScalar(-cy * unit));
    },
    place(x, y) {
      pivot.position.copy(right).multiplyScalar(x).add(up.clone().multiplyScalar(y));
    },
    toWorld(x, y) {
      return right.clone().multiplyScalar(x).add(up.clone().multiplyScalar(y));
    },
    faceCamera(obj) {
      // 对象的 +z 朝向镜头、上方向是世界上方（和镜头的上方向在同一个竖直面里）
      target.copy(dir).multiplyScalar(50000);
      obj.lookAt(target.x, target.y, target.z);
    },
    dispose() {
      mesh?.dispose();
    },
  };
}
