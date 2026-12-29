// 结构登场 allay.builtin.structure-reveal（docs/structures.md 13.2 S4、13.7）：一座结构（原版结构或导入的 .litematic、.schem、.nbt）
// 弹出来或一块块搭起来，镜头绕着转，默认剖开（去顶、去掉朝镜头的墙）看得见里面，最后缩回去。
// 只用公开的模板接口；所有动画是 t 的闭式函数（硬性规则 2）。
import type { ParamValue, SetupContext, StructureMesh, TemplateInstance, TemplateModule } from '@allay/template-sdk';
import { sampleCues } from '../../_lib/src/cues';
import { optionalStructure } from '../../_lib/src/optional-structure';
import { bool, num, str } from '../../_lib/src/gui-kit';
import { overlayWindows, progress } from '../../_lib/src/timing';
import { cameraPathAt, type PathPoint } from '../../_lib/src/camera-path';
import { HUT_COLORS, hutLayout } from './fallback';
import { blockEntrance, buildDuration, buildGroups, buildRanks, cameraAzimuth, cameraPose, cutawayVisible, fitDistance, FLY_FOV, type BuildOrder, type CameraMove, type Cell, type CutawayOptions } from './reveal';

type Three = SetupContext['THREE'];
type Object3D = InstanceType<Three['Object3D']>;
type Matrix4 = InstanceType<Three['Matrix4']>;

const FOV = 30;
/** 搭建时单个方块的动画占进入阶段的比例 */
const SPAN = 0.22;
/** 掉落式搭建的起始高度（格） */
const DROP = 4;
/** 面明暗（没有素材时的纯色方块用；和引擎的方块面明暗同一组系数） */
const SHADE = { up: 1, down: 0.5, ns: 0.8, ew: 0.6 };

/** 一组可以逐个摆放的方块：结构网格或退路的实例化方块 */
interface Sink {
  cells: Cell[];
  object: Object3D;
  set(i: number, dy: number, scale: number): void;
  commit(): void;
}

const order = (v: ParamValue | undefined): BuildOrder => {
  const s = str(v, 'layers');
  return s === 'distance' || s === 'order' || s === 'random' || s === 'build' ? s : 'layers';
};

const template: TemplateModule = {
  async setup(ctx: SetupContext): Promise<TemplateInstance> {
    const { THREE, stage, scene, params } = ctx;
    const hold = num(params.hold, 1.5);
    const outDuration = num(params.outDuration, 0.6);
    const entrance = str(params.entrance, 'pop') === 'build' ? 'build' : 'pop';
    const buildOrder = order(params.buildOrder);
    const exit = str(params.exit, 'shrink') === 'unbuild' ? 'unbuild' : 'shrink';
    const style = str(params.buildStyle, 'drop') === 'grow' ? 'grow' : 'drop';
    const ease = ctx.ease.from(params.easing);
    const cut: CutawayOptions = {
      roof: bool(params.cutRoof, true),
      height: num(params.cutHeight, 1),
      nearWalls: bool(params.cutNearWalls, true),
      depth: Math.round(num(params.cutDepth, 2)),
    };
    const cutting = cut.roof || cut.nearWalls || cut.height < 1;

    // ---- 方块：结构，或者退路的小屋 ----
    let sink: Sink;
    let size: [number, number, number];
    const structure = await optionalStructure(ctx, str(params.structure, ''), cutting);
    if (structure) {
      size = [structure.size[0], structure.size[1], structure.size[2]];
      const mesh: StructureMesh = structure.mesh();
      const cells: Cell[] = Array.from({ length: structure.blockCount }, (_, i) => structure.block(i));
      sink = {
        cells,
        object: mesh.object,
        set: (i, dy, scale) => mesh.setBlock(i, [0, dy, 0], scale),
        commit: () => mesh.commit(),
      };
    } else {
      const hut = hutLayout();
      size = hut.size;
      const group = new THREE.Group();
      const kinds = [...new Set(hut.blocks.map((b) => b.id))];
      const m = new THREE.Matrix4();
      const setters = new Map<string, { inst: { setMatrix(i: number, m: Matrix4): void; commit(): void }; index: Map<number, number> }>();
      for (const id of kinds) {
        // 这种方块在小屋里的下标（不用 [方块, 下标] 元组：打包成 JS 后 as const 没了，复制出去的模板做 checkJs 时会推成联合类型）
        const members = hut.blocks.flatMap((b, i) => (b.id === id ? [i] : []));
        const handle = await ctx.resources.block(id, { optional: true });
        let inst: { object: Object3D; setMatrix(i: number, m: Matrix4): void; commit(): void };
        if (handle) inst = handle.instanced(members.length);
        else {
          // 完全没有素材：纯色方块，面明暗烘进顶点色（BoxGeometry 每个面有自己的 4 个顶点和法线，带索引也能按面上色）
          const geom = new THREE.BoxGeometry(1, 1, 1);
          const base = new THREE.Color(HUT_COLORS[id] ?? '#888888');
          const normals = geom.getAttribute('normal');
          // BoxGeometry 一定有法线；类型上可能为空，收窄一下
          if (!normals) throw new Error('BoxGeometry without normals');
          const colors = new Float32Array(normals.count * 3);
          for (let v = 0; v < normals.count; v++) {
            const ny = normals.getY(v);
            const nx = normals.getX(v);
            const k = ny > 0.5 ? SHADE.up : ny < -0.5 ? SHADE.down : Math.abs(nx) > 0.5 ? SHADE.ew : SHADE.ns;
            colors.set([base.r * k, base.g * k, base.b * k], v * 3);
          }
          geom.setAttribute('color', new THREE.BufferAttribute(colors, 3));
          const mesh = new THREE.InstancedMesh(geom, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: id === 'minecraft:glass', opacity: id === 'minecraft:glass' ? 0.5 : 1 }), members.length);
          mesh.frustumCulled = false;
          inst = { object: mesh, setMatrix: (i, mm) => mesh.setMatrixAt(i, mm), commit: () => (mesh.instanceMatrix.needsUpdate = true) };
        }
        group.add(inst.object);
        setters.set(id, { inst, index: new Map(members.map((gi, li) => [gi, li])) });
      }
      sink = {
        cells: hut.blocks,
        object: group,
        set(i, dy, scale) {
          const b = hut.blocks[i]!;
          const s = setters.get(b.id)!;
          // 缩放后平移：模板的类型面里 Matrix4 没有 setPosition，直接写平移那一列
          m.makeScale(scale, scale, scale);
          m.elements[12] = b.x + 0.5;
          m.elements[13] = b.y + 0.5 + dy;
          m.elements[14] = b.z + 0.5;
          s.inst.setMatrix(s.index.get(i)!, m);
        },
        commit() {
          for (const s of setters.values()) s.inst.commit();
        },
      };
    }

    // ---- 时间：按搭建顺序回放时，进入阶段的时长按步数和每步的时间算（docs/structures.md 13.4） ----
    const replay = entrance === 'build' && buildOrder === 'build';
    const inDuration = replay ? buildDuration(buildGroups(sink.cells).count, num(params.stepTime, 0.12), SPAN) : num(params.inDuration, 1.2);
    const win = overlayWindows(stage.fps, inDuration, hold, outDuration);

    // ---- 摆放：结构中心在原点 ----
    const pivot = new THREE.Group();
    sink.object.position.set(-size[0] / 2, -size[1] / 2, -size[2] / 2);
    pivot.add(sink.object);
    scene.add(pivot);
    const radius = 0.5 * Math.hypot(size[0], size[1], size[2]);
    const camera = new THREE.PerspectiveCamera(FOV, stage.aspect, 0.05, radius * 40);
    ctx.setCamera(camera);
    const distance = fitDistance(radius, FOV, stage.aspect, num(params.zoom, 1));
    const orbit = { start: num(params.angle, 35), sweep: num(params.spin, 60), elevation: num(params.elevation, 30) };
    // 镜头：路径点（有的话）优先，否则用镜头预设（docs/structures.md 13.4）
    const moveRaw = str(params.cameraMove, 'orbit');
    const move: CameraMove = moveRaw === 'pushIn' || moveRaw === 'dive' || moveRaw === 'flyThrough' ? moveRaw : 'orbit';
    const path = Array.isArray(params.cameraPath) ? (params.cameraPath as unknown as PathPoint[]) : [];
    const camEase = ctx.ease.from(params.cameraEasing ?? 'cubicInOut');

    // ---- 搭建顺序 ----
    const ranks = buildRanks(sink.cells, size, buildOrder, (() => {
      const rng = ctx.random('build');
      return () => rng.next();
    })());
    const inLen = win.in.end - win.in.start;
    const outLen = win.out.end - win.out.start;

    // ---- 音效 ----
    const popSound = params.popSound === null ? null : str(params.popSound, 'allay:whoosh');
    const buildSound = params.buildSound === null ? null : str(params.buildSound, 'minecraft:block.stone.place');
    const volume = num(params.volume, 0.6);
    if (entrance === 'pop') ctx.audio.cue(popSound, win.in.start, { gain: volume });
    else {
      const starts = [...ranks].map((r) => win.in.start + r * inLen * (1 - SPAN)).sort((a, b) => a - b);
      for (const at of sampleCues(starts)) ctx.audio.cue(buildSound, at, { gain: volume * 0.7 });
    }
    ctx.audio.cue(popSound, win.out.start, { gain: volume * 0.6, rate: 0.8 });

    const outEase = ctx.ease.backIn;
    return {
      duration: win.duration,
      cutTime: null,
      update(t) {
        const cam = (path.length > 0 ? cameraPathAt(path, win.duration > 0 ? t / win.duration : 0, camEase) : null) ?? cameraPose(move, t, win.duration, { size, distance, orbit }, camEase);
        // 穿行按第一人称的视角（路径点时按长焦）
        const fov = path.length === 0 && move === 'flyThrough' ? FLY_FOV : FOV;
        if (camera.fov !== fov) {
          camera.fov = fov;
          camera.updateProjectionMatrix();
        }
        camera.position.set(cam.pos[0], cam.pos[1], cam.pos[2]);
        camera.lookAt(cam.look[0], cam.look[1], cam.look[2]);
        const pose = { azimuth: cameraAzimuth(cam.pos, cam.look) };
        const pin = progress(t, win.in);
        const pout = progress(t, win.out);
        // 整体：弹出（进入）、缩回（退出）
        let whole = 1;
        if (entrance === 'pop') whole *= pin <= 0 ? 0 : pin >= 1 ? 1 : Math.max(0, ease(pin));
        if (exit === 'shrink') whole *= pout <= 0 ? 1 : pout >= 1 ? 0 : 1 - outEase(pout);
        pivot.scale.setScalar(whole);
        pivot.visible = whole > 0;
        for (let i = 0; i < sink.cells.length; i++) {
          const c = sink.cells[i]!;
          if (cutting && !cutawayVisible(c, size, cut, pose.azimuth)) {
            sink.set(i, 0, 0);
            continue;
          }
          let dy = 0;
          let scale = 1;
          if (entrance === 'build') {
            const start = win.in.start + ranks[i]! * inLen * (1 - SPAN);
            const p = pin >= 1 ? 1 : Math.min(1, Math.max(0, (t - start) / (inLen * SPAN)));
            const e = blockEntrance(style, p, ease, DROP);
            dy = e.dy;
            scale = e.scale;
          }
          if (exit === 'unbuild' && pout > 0) {
            // 反着拆：后搭的先走
            const start = win.out.start + (1 - ranks[i]!) * outLen * (1 - SPAN);
            const p = pout >= 1 ? 1 : Math.min(1, Math.max(0, (t - start) / (outLen * SPAN)));
            scale *= 1 - Math.min(1, Math.max(0, outEase(p)));
          }
          sink.set(i, dy, scale);
        }
        sink.commit();
      },
    };
  },
};

export default template;
