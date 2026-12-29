// C101 掌心拾获 allay.builtin.pocket-find（docs/templates/pocket-find.md）。
// 一座结构（默认原版的试炼密室房间，剖开看得见里面）从画面中央的一点弹出，冲过头再回到原大，停着慢慢漂一点；
// 退出先胀一下，再收成一点。镜头是固定的等轴正交视角。节奏按参考片逐帧量（见 layout.ts）。
// 没有原版素材也没有导入的结构时，改画一件物品（默认工作台），动作相同。
// 只用公开的模板接口：THREE 和所有辅助函数都从 ctx 拿，只从 template-sdk 做类型导入（04-templates.md 4.9）。
import type { SetupContext, StructureMesh, TemplateInstance, TemplateModule } from '@allay/template-sdk';
import { bool, num, str } from '../../_lib/src/gui-kit';
import { nearSides } from '../../_lib/src/structure-cutaway';
import { optionalStructure } from '../../_lib/src/optional-structure';
import { overlayWindows } from '../../_lib/src/timing';
import { CENTER_OFFSET, driftOffset, HEIGHT_RATIO, popScale, popStart } from './layout';

type Three = SetupContext['THREE'];
type Vector3 = InstanceType<Three['Vector3']>;

const template: TemplateModule = {
  async setup(ctx: SetupContext): Promise<TemplateInstance> {
    const { THREE, stage, scene, params } = ctx;
    const W = stage.width;
    const H = stage.height;
    const win = overlayWindows(stage.fps, num(params.inDuration, 0.467), num(params.hold, 2.533), num(params.outDuration, 0.35));
    const overshoot = num(params.overshoot, 0.096);
    const drift = bool(params.float, true) ? 1 : 0;
    const scaleK = num(params.scale, 1);

    // 镜头：固定的正交等轴视角。方位角从南（+z）起算、往东为正；仰角向下看
    const az = (num(params.azimuth, 225) * Math.PI) / 180;
    const el = (num(params.elevation, 30) * Math.PI) / 180;
    const dir = new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el));
    const camera = new THREE.OrthographicCamera(-W / 2, W / 2, H / 2, -H / 2, 0.1, 100000);
    camera.position.copy(dir).multiplyScalar(50000);
    camera.lookAt(0, 0, 0);
    ctx.setCamera(camera);
    // 镜头的右、上方向（和 lookAt 算出来的一致：右 = 世界上方 × 视线反方向，上 = 视线反方向 × 右）。
    // 公开类型面里没有 matrixWorld，自己按角度算
    const right = new THREE.Vector3(Math.cos(az), 0, -Math.sin(az));
    const up = dir.clone().cross(right);

    const pivot = new THREE.Group();
    scene.add(pivot);
    const inner = new THREE.Group();
    pivot.add(inner);

    // 投影后的包围盒（以 1 格为单位）：一组格点角在镜头右、上方向上的范围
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

    const structure = await optionalStructure(ctx, str(params.structure, ''), true);
    let mesh: StructureMesh | null = null;
    if (structure) {
      const size: [number, number, number] = [structure.size[0], structure.size[1], structure.size[2]];
      // 剖开（参考片的样子）：去掉最上面 cutTop 层；朝镜头的墙（厚 cutDepth 格）只留到 wallKeep 层以下，地面和墙脚还在
      const [X, Y, Z] = size;
      const top = Y - Math.max(0, Math.round(num(params.cutTop, 5)));
      const near = bool(params.cutNearWalls, true) ? nearSides(az) : { east: false, west: false, south: false, north: false };
      const d = Math.max(1, Math.round(num(params.cutDepth, 3)));
      const keep = Math.round(num(params.wallKeep, 2));
      const visible = (c: { x: number; y: number; z: number }): boolean => {
        if (c.y >= top) return false;
        if (c.y < keep) return true;
        if (near.east && c.x >= X - d) return false;
        if (near.west && c.x < d) return false;
        if (near.south && c.z >= Z - d) return false;
        if (near.north && c.z < d) return false;
        return true;
      };
      mesh = structure.mesh();
      // 剖开：藏起来的方块缩成 0；看得见的方块的八个角算进包围盒
      for (let i = 0; i < structure.blockCount; i++) {
        const c = structure.block(i);
        if (!visible(c)) {
          mesh.setBlock(i, [0, 0, 0], 0);
          continue;
        }
        for (let k = 0; k < 8; k++) addPoint(p.set(c.x + (k & 1), c.y + ((k >> 1) & 1), c.z + ((k >> 2) & 1)));
      }
      mesh.commit();
      inner.add(mesh.object);
    } else {
      // 退路：一件物品，按 1 格大小摆在原点
      const item = (await ctx.resources.item(str(params.item, 'minecraft:crafting_table'))).single();
      item.position.set(0.5, 0.5, 0.5);
      inner.add(item);
      for (let k = 0; k < 8; k++) addPoint(p.set(k & 1, (k >> 1) & 1, (k >> 2) & 1));
    }
    if (!Number.isFinite(x0)) {
      x0 = y0 = 0;
      x1 = y1 = 1;
    }

    // 大小：包围盒高 = 画高 × 0.704 × scale；宽放不下时缩小（连冲过头的部分）
    const bw = Math.max(1e-3, x1 - x0);
    const bh = Math.max(1e-3, y1 - y0);
    const peak = 1 + Math.max(0, overshoot);
    const unit = Math.min((H * HEIGHT_RATIO * scaleK) / bh, (W * 0.96) / (bw * peak), (H * 0.96) / (bh * peak));
    // 包围盒中心挪到 pivot 原点：缩放绕包围盒中心
    const cx = (x0 + x1) / 2;
    const cy = (y0 + y1) / 2;
    inner.scale.setScalar(unit);
    inner.position.copy(right).multiplyScalar(-cx * unit).add(up.clone().multiplyScalar(-cy * unit));

    // 音效：弹出的那一刻一次
    if (typeof params.sound === 'string') ctx.audio.cue(params.sound, popStart(win), { gain: num(params.volume, 0.4) });

    return {
      duration: win.duration,
      cutTime: null,
      update(t: number) {
        const k = popScale(t, win, overshoot);
        pivot.visible = k > 0;
        if (k <= 0) return;
        const d = driftOffset(t, win, drift);
        pivot.scale.setScalar(k);
        pivot.position.copy(right).multiplyScalar(CENTER_OFFSET[0] + d.x).add(up.clone().multiplyScalar(CENTER_OFFSET[1] + d.y));
      },
      dispose() {
        mesh?.dispose();
      },
    };
  },
};

export default template;
