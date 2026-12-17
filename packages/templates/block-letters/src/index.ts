// 073 方块拼字 allay.builtin.block-letters（docs/templates/block-letters.md）。标题：标题文字的每个像素是一个方块，
// 方块按顺序一个个落下拼出字来，停留，退出时整块炸开散掉。用 ctx.text.rasterize 取字形的像素，一格一个方块（厚度几层）。
// 透视相机，整块字略微侧转，看得到方块的顶面和侧面。时间和每个方块的动作在 layout.ts。
import type { BlockInstances, SetupContext, TemplateInstance, TemplateModule } from '@allay/template-sdk';
import { overlayWindows, progress } from '../../_lib/src/timing';
import { fontOf, num, str } from '../../_lib/src/gui-kit';
import { arrangeCells, toArrangement } from '../../_lib/src/block-arrangement';
import { blockList, cuePosition, FACE_SHADE, orderValues, sampleCueIndices, srgbToLinear, toOrderPattern, type BlockEntry } from '../../_lib/src/block-kit';
import { blockSize, fallbackColor, fitBudget, hasWideGlyphs, thicken, MAX_KINDS, placePose, placeTimes, SCATTER_SPREAD, scatterPose, scatterVelocity, type BlockPose } from './layout';

type Three = SetupContext['THREE'];
type Matrix4 = InstanceType<Three['Matrix4']>;

const DEFAULT_BLOCKS: readonly BlockEntry[] = [
  { id: 'minecraft:stone_bricks', weight: 3 },
  { id: 'minecraft:mossy_stone_bricks', weight: 1 },
];

/** 一组同种方块：引擎的方块实例，没有原版贴图时是自己建的纯色立方体实例 */
interface Group {
  setMatrix(i: number, m: Matrix4): void;
  commit(): void;
  dispose(): void;
}

const template: TemplateModule = {
  async setup(ctx: SetupContext): Promise<TemplateInstance> {
    const { THREE, stage, params } = ctx;
    const win = overlayWindows(stage.fps, num(params.inDuration, 1.6), num(params.hold, 2), num(params.outDuration, 1.2));
    const camera = ctx.createStageCamera({ fov: 30 });
    ctx.setCamera(camera);

    // 字形的像素：中日韩字按半个字体像素一格（Unifont 的点阵），其余一个字体像素一格
    const text = str(params.text, '').replace(/\s+$/, '');
    const font = fontOf(params.font);
    const wide = hasWideGlyphs(text);
    const ink = text.trim() === '' ? { width: 0, height: 0, data: new Uint8Array(0) } : ctx.text.rasterize({ text, size: 1, align: 'left', font, cells: wide ? 2 : 1 });
    // 半像素一格时笔画只有一格宽，加粗成两格
    const raw = wide && ink.width > 0 ? thicken(ink) : ink;
    const fitted = fitBudget(raw, Math.round(num(params.depth, 2)));
    const grid = fitted.grid;
    const depth = fitted.depth;
    if (fitted.pooled > 1) ctx.warn(`block-letters: text too long, merged ${fitted.pooled} × ${fitted.pooled} pixels per block`);
    const W = grid.width;
    const H = grid.height;
    const s = blockSize(stage, W, H, Math.min(1, Math.max(0.2, num(params.fill, 0.8))));

    // 方块：最多 MAX_KINDS 种（一种一次绘制）
    const all = blockList(params.blocks, DEFAULT_BLOCKS);
    const ids = [...new Set(all.map((e) => e.id))].slice(0, MAX_KINDS);
    const entries = all.filter((e) => ids.includes(e.id));
    const arranged = arrangeCells(toArrangement(params.arrangement), entries, Math.max(1, W), Math.max(1, H), ctx.random('blocks'));

    // 有墨的格子：中心坐标（设计单位，整块字的中心在原点）、用哪种方块、在那一组里的序号
    const cx: number[] = [];
    const cy: number[] = [];
    const kindOf: number[] = [];
    for (let r = 0; r < H; r++)
      for (let c = 0; c < W; c++) {
        if (!grid.data[r * W + c]) continue;
        cx.push((c + 0.5 - W / 2) * s);
        cy.push((H / 2 - r - 0.5) * s);
        kindOf.push(ids.indexOf(entries[arranged[r * W + c] ?? 0]?.id ?? ids[0]!));
      }
    const n = cx.length;
    const kindCount = ids.map(() => 0);
    const slot = kindOf.map((k) => {
      const i = kindCount[k]!;
      kindCount[k] = i + 1;
      return i;
    });

    // 整块字：前脸在 z = 0，往后 depth 层；略微侧转、俯视一点，看得到顶面和侧面
    const root = new THREE.Group();
    root.position.set(0, 0, (-depth * s) / 2);
    const yaw = (num(params.yaw, -14) * Math.PI) / 180;
    root.rotation.set(0.14, yaw, 0);
    ctx.scene.add(root);

    const groups: (Group | null)[] = [];
    const ownGeometry = new THREE.BoxGeometry(1, 1, 1);
    {
      // 纯色立方体的面明暗（顺序 +x、−x、+y、−y、+z、−z，同 BoxGeometry），烘进顶点色
      const shades = [FACE_SHADE.east, FACE_SHADE.west, FACE_SHADE.up, FACE_SHADE.down, FACE_SHADE.south, FACE_SHADE.north];
      const col = new Float32Array(24 * 3);
      shades.forEach((v, f) => {
        const l = srgbToLinear(v);
        for (let k = 0; k < 4; k++) col.set([l, l, l], (f * 4 + k) * 3);
      });
      ownGeometry.setAttribute('color', new THREE.BufferAttribute(col, 3));
    }
    for (let k = 0; k < ids.length; k++) {
      const count = kindCount[k]! * depth;
      if (count === 0) {
        groups.push(null);
        continue;
      }
      const handle = await ctx.resources.block(ids[k]!, { shading: true, optional: true });
      if (handle) {
        const inst: BlockInstances = handle.instanced(count);
        root.add(inst.object);
        groups.push({ setMatrix: (i, m) => inst.setMatrix(i, m), commit: () => inst.commit(), dispose: () => undefined });
      } else {
        // 没有这个方块的贴图：纯色立方体（ID 里带染料名的用染料色）
        const material = new THREE.MeshBasicMaterial({ vertexColors: true });
        const mesh = new THREE.InstancedMesh(ownGeometry, material, count);
        mesh.frustumCulled = false;
        const color = new THREE.Color(fallbackColor(ids[k]!));
        for (let i = 0; i < count; i++) mesh.setColorAt(i, color);
        root.add(mesh);
        groups.push({
          setMatrix: (i, m) => mesh.setMatrixAt(i, m),
          commit: () => {
            mesh.instanceMatrix.needsUpdate = true;
          },
          dispose: () => material.dispose(),
        });
      }
    }

    // 顺序：落位的先后（buildOrder），退出时各晚一点、往外炸开
    const rng = ctx.random('motion');
    const u = orderValues(toOrderPattern(params.buildOrder, 'leftToRight'), cx, cy, W * s, H * s, () => rng.next(), (x, y) => ctx.noise2D(x, y, 'order'));
    const place = placeTimes(u, win.in.start, win.in.end);
    const spinIn = Array.from({ length: n }, () => rng.range(-1.6, 1.6));
    const vel = Array.from({ length: n }, (_, i) => scatterVelocity(cx[i]! / s, cy[i]! / s, rng.next(), rng.next(), rng.next()));
    const spinOut = Array.from({ length: n }, () => rng.range(-1, 1));
    const outSpan = win.out.end - win.out.start;
    const outStart = Array.from({ length: n }, () => win.out.start + rng.next() * SCATTER_SPREAD * outSpan);

    if (typeof params.placeSound === 'string' && n > 0) {
      const times = Array.from(place.starts, (st) => st + place.length);
      const gain = num(params.volume, 0.6);
      for (const i of sampleCueIndices(times)) ctx.audio.cue(params.placeSound, times[i]!, { gain, position: cuePosition(cx[i]!, cy[i]!, stage.width) });
    }

    const m = new THREE.Matrix4();
    const pos = new THREE.Vector3();
    const quat = new THREE.Quaternion();
    const euler = new THREE.Euler();
    const scl = new THREE.Vector3();

    return {
      duration: win.duration,
      cutTime: null,
      update(t: number) {
        for (let i = 0; i < n; i++) {
          const g = groups[kindOf[i]!];
          if (!g) continue;
          const q = progress(t, { start: outStart[i]!, end: win.out.end });
          const v = vel[i]!;
          const pose: BlockPose = q > 0 ? scatterPose(q, v[0], v[1], v[2], spinOut[i]!) : placePose(progress(t, { start: place.starts[i]!, end: place.starts[i]! + place.length }), spinIn[i]!);
          euler.set(pose.rx, pose.ry, pose.rz);
          quat.setFromEuler(euler);
          scl.set(s * pose.scale, s * pose.scale, s * pose.scale);
          for (let k = 0; k < depth; k++) {
            // 前脸在 z = 0：第 k 层的中心在 −(k + 0.5) 格，root 已经往后挪了半个厚度
            pos.set(cx[i]! + pose.dx * s, cy[i]! + pose.dy * s, ((depth / 2 - k - 0.5) + pose.dz) * s);
            m.compose(pos, quat, scl);
            g.setMatrix(slot[i]! * depth + k, m);
          }
        }
        for (const g of groups) g?.commit();
      },
      dispose() {
        for (const g of groups) g?.dispose();
        ownGeometry.dispose();
      },
    };
  },
};

export default template;
