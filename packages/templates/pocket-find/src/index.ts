// C101 掌心拾获。剖面、楼梯和陈设都在 setup 中建好，回放只变换整间房。
import type { SetupContext, StructureInput, StructureMesh, TemplateInstance, TemplateModule } from '@allay/template-sdk';
import { bool, num, str } from '../../_lib/src/gui-kit';
import { overlayWindows } from '../../_lib/src/timing';
import { chamberGrid, CHAMBER, sectionFilter } from './chamber';
import { driftOffset, HEIGHT_RATIO, HOLD, IN, OUT, PEAK, popScale, popStart } from './layout';

// 从已渲染场景的透明度投影，随任意视角、剖切和结构变化。以设计单位量右下偏移和羽化。
// 只在轮廓外取邻域，不改变实体的直通颜色。
const SHADOW = /* glsl */ `
uniform vec2 span;
uniform float strength;
uniform float sizeFactor;
vec4 post(vec2 uv) {
  vec4 c = texture(sceneColor, uv);
  if (c.a >= 1.) return c;
  vec2 stepUV = sizeFactor / span;
  vec2 base = uv - vec2(4.5, -5.5) * stepUV;
  float a = 0.;
  for (int i = 0; i < 20; ++i) {
    float angle = float(i) * 2.399963;
    float r = 7.2 * sqrt(-2. * log((float(i) + .5) / 20.));
    vec2 p = base + r * vec2(cos(angle), sin(angle)) * stepUV;
    a += texture(sceneColor, p).a;
  }
  c.a += (1. - c.a) * strength * a * .05;
  return c;
}`;

type Three = SetupContext['THREE'];
type Vector3 = InstanceType<Three['Vector3']>;

// 只在本次新建的房间上做顶点遮蔽。平墙角点邻接四格，内墙角六格，三面相交七格。
function shadeCorners(THREE: Three, mesh: StructureMesh, grid: StructureInput) {
  const [width, height, depth] = grid.size;
  const solid = grid.palette.map(id => !/:(air|cobweb|copper_grate|trial_spawner)\b/.test(id));
  mesh.object.traverse(object => {
    if (!(object instanceof THREE.Mesh)) return;
    const pos = object.geometry.getAttribute('position');
    const color = object.geometry.getAttribute('color');
    if (!pos || !color) return;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const z = pos.getZ(i);
      if (!Number.isInteger(x) || !Number.isInteger(y) || !Number.isInteger(z)) continue;
      let count = 0;
      for (let j = 0; j < 8; j++) {
        const u = x - (j & 1);
        const v = y - ((j >> 1) & 1);
        const w = z - (j >> 2);
        if (u < 0 || u >= width || v < 0 || v >= height || w < 0 || w >= depth) continue;
        if (solid[grid.blocks[(v * depth + w) * width + u]!]) count++;
      }
      const k = 1 - 0.13 * Math.max(0, count - 4);
      color.setXYZ(i, color.getX(i) * k, color.getY(i) * k, color.getZ(i) * k);
    }
    color.needsUpdate = true;
  });
}

const template: TemplateModule = {
  async setup(ctx: SetupContext): Promise<TemplateInstance> {
    const { THREE, stage, scene, params } = ctx;
    const W = stage.width;
    const H = stage.height;
    const win = overlayWindows(stage.fps, num(params.inDuration, IN), num(params.hold, HOLD), num(params.outDuration, OUT));
    const overshoot = num(params.overshoot, PEAK);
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

    const section = {
      azimuth: az,
      cutTop: Math.round(num(params.cutTop, 5)),
      cutDepth: Math.round(num(params.cutDepth, 3)),
      cutNearWalls: bool(params.cutNearWalls, true),
      wallKeep: Math.round(num(params.wallKeep, 2)),
    };
    const id = str(params.structure, CHAMBER);
    const furnished = id === CHAMBER && bool(params.furnished, true);
    // 默认房间在生成网格之前剖开，保留梁柱和廊道。用户导入的结构沿用逐块剖切。
    const room = furnished && await ctx.resources.texture('minecraft:block/tuff_bricks', { optional: true })
      ? chamberGrid(section) : null;
    const structure = room
      ? await ctx.resources.buildStructure({ ...room.grid, size: [room.grid.size[0], room.grid.size[1], room.grid.size[2]] })
      : await ctx.resources.structure(id, { optional: true, cutaway: true });
    let mesh: StructureMesh | null = null;
    if (structure && structure.blockCount > 0) {
      const visible = sectionFilter(structure.size, section);
      mesh = structure.mesh();
      // 剖开：藏起来的方块缩成 0；看得见的方块的八个角算进包围盒
      for (let i = 0; i < structure.blockCount; i++) {
        const c = structure.block(i);
        if (!room && !visible(c.x, c.y, c.z)) {
          mesh.setBlock(i, [0, 0, 0], 0);
          continue;
        }
        for (let k = 0; k < 8; k++) addPoint(p.set(c.x + (k & 1), c.y + ((k >> 1) & 1), c.z + ((k >> 2) & 1)));
      }
      mesh.commit();
      if (room) shadeCorners(THREE, mesh, room.grid);
      inner.add(mesh.object);
      if (room?.chest) {
        const chest = await ctx.resources.entity('minecraft:chest', { optional: true, pose: { yaw: 180 } });
        if (chest) {
          chest.object.position.set(1.5, 7, 10.5);
          inner.add(chest.object);
        }
      }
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

    // 以短边为基准，竖屏、方屏在回弹峰值也留出软影边距。
    const bw = Math.max(1e-3, x1 - x0);
    const bh = Math.max(1e-3, y1 - y0);
    const peak = 1 + Math.max(0, overshoot);
    const unit = Math.min((Math.min(W, H) * HEIGHT_RATIO * scaleK) / bh, (W * 0.96) / (bw * peak), (H * 0.96) / (bh * peak));
    // 包围盒中心挪到 pivot 原点：缩放绕包围盒中心
    const cx = (x0 + x1) / 2;
    const cy = (y0 + y1) / 2;
    inner.scale.setScalar(unit);
    inner.position.copy(right).multiplyScalar(-cx * unit).add(up.clone().multiplyScalar(-cy * unit));

    const strength = num(params.shadow, 0.65);
    const sizeFactor = { value: 1 };
    const shadow = ctx.post(SHADOW, { span: { value: new THREE.Vector2(W, H) }, sizeFactor, strength: { value: strength } });
    if (typeof params.sound === 'string') {
      const gain = num(params.volume, 0.4);
      ctx.audio.cue(params.sound, popStart(win), { gain });
      ctx.audio.cue(params.sound, win.out.start + (win.duration - win.out.start) * 14 / 45, { gain });
    }

    return {
      duration: win.duration,
      cutTime: null,
      update(t: number) {
        const k = popScale(t, win, overshoot);
        pivot.visible = k > 0;
        shadow.enabled = k > 0 && strength > 0;
        if (k <= 0) return;
        sizeFactor.value = k * unit * bh / 750.4;
        const d = driftOffset(t, win, drift);
        pivot.scale.setScalar(k);
        pivot.position.copy(right).multiplyScalar(d.x).add(p.copy(up).multiplyScalar(d.y));
      },
      dispose() {
        mesh?.dispose();
      },
    };
  },
};

export default template;
