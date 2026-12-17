// 020 剑斩 allay.builtin.sword-slash（docs/templates/sword-slash.md）。
// 进入：一把放大的剑沿斩线挥过画面，身后留下一道亮的斩痕和一串横扫粒子；两块色板从斩线两侧合上，在斩线上对齐、盖住画面。
// 剪辑点：两块板拼成一整块，中间一道斩痕。
// 退出：两块板沿斩线先错开一点（offset），再加速朝相反方向滑出画面。
// 只用公开的模板接口：THREE 和所有辅助函数都从 ctx 拿，只从 template-sdk 做类型导入（04-templates.md 4.9）。
import type { SetupContext, TemplateInstance, TemplateModule } from '@allay/template-sdk';
import { cuePosition } from '../../_lib/src/block-kit';
import { alphaOf, createGui, num, rgbOf, str, type Quads } from '../../_lib/src/gui-kit';
import { progress, transitionWindows } from '../../_lib/src/timing';
import {
  closing,
  halfDiagonal,
  passProgress,
  plateGap,
  plateLength,
  shear,
  slideTravel,
  sweepFrame,
  SWEEP_FRAMES,
  SWEEP_LIFE,
  sweepSize,
  sweepXs,
  swordRotation,
  swordSize,
  swordSwing,
  swordX,
} from './layout';

const DEG = Math.PI / 180;
/** 下面那块板压暗的系数（线性值；两块板一明一暗，错开时看得出是两块） */
const LOWER_SHADE = 0.62;
/** 横扫粒子的个数 */
const SWEEPS = 5;

const template: TemplateModule = {
  async setup(ctx: SetupContext): Promise<TemplateInstance> {
    const { THREE, stage, scene, params } = ctx;
    const W = stage.width;
    const H = stage.height;
    const short = Math.min(W, H);
    const win = transitionWindows(stage.fps, num(params.inDuration, 0.6), num(params.hold, 0.2), num(params.outDuration, 0.5));
    const ease = ctx.ease.from(params.easing ?? 'cubicOut');
    const D = halfDiagonal(W, H);
    const margin = 0.02 * short;
    const S = swordSize(W, H);
    const geometries: InstanceType<typeof THREE.BufferGeometry>[] = [];
    const materials: InstanceType<typeof THREE.Material>[] = [];
    const quadsList: Quads[] = [];

    // 斩线坐标系：x 沿斩线，整组按 angle 转
    const frame = new THREE.Object3D();
    frame.rotation.z = num(params.angle, 335) * DEG;
    scene.add(frame);

    // ---------- 两块色板 ----------
    const fillColor = rgbOf(params.fillColor, '#1B1B22');
    const blockHandle = params.fillMode === 'block' ? await ctx.resources.block(str(params.fillBlock, 'minecraft:obsidian'), { optional: true }) : null;
    const blockTex = blockHandle ? blockHandle.faceTexture('north') : null;
    const blockAnim = blockTex ? ctx.resources.animation(blockTex) : null;
    const L = plateLength(D, margin);
    const P = D + margin;
    const tile = short / 8;
    const cols = Math.ceil(L / tile) + 1;
    const rows = Math.ceil(P / tile);
    interface Plate {
      obj: InstanceType<typeof THREE.Object3D>;
      tiles: Quads | null;
    }
    const plates: Plate[] = [];
    for (const side of [1, -1]) {
      const obj = new THREE.Object3D();
      frame.add(obj);
      // 不透明的底：纯色填充就是它；方块平铺时垫在格子下面（玻璃这类半透明的方块透出来的是它，剪辑点照样不透明）。
      // 往斩线另一侧多出半个单位，两块板合上时中间没有缝
      const geometry = new THREE.PlaneGeometry(L, P + 1);
      const color = new THREE.Color(fillColor);
      if (side < 0) color.multiplyScalar(LOWER_SHADE);
      const material = new THREE.MeshBasicMaterial({ color });
      geometries.push(geometry);
      materials.push(material);
      const mesh = new THREE.Mesh(geometry, material);
      mesh.position.y = side * (P / 2 - 0.5);
      obj.add(mesh);
      let tiles: Quads | null = null;
      if (blockTex) {
        // 方块平铺：从斩线起往外一行一行铺，两块板的格子在斩线上对齐（合上时像一整面墙）
        const gui = createGui(ctx, 1);
        obj.add(gui.root);
        tiles = gui.quads(cols * rows, blockTex);
        quadsList.push(tiles);
        const tint = side > 0 ? '#FFFFFF' : '#C8C8C8';
        for (let r = 0; r < rows; r++) {
          for (let c = 0; c < cols; c++) {
            const i = r * cols + c;
            const x0 = -(cols * tile) / 2 + c * tile;
            // 界面坐标 y 向下：上面一块的第 r 行在 y ∈ [r·tile, (r+1)·tile]
            const yTop = side > 0 ? (r + 1) * tile : -r * tile;
            tiles.rect(i, x0, -yTop, tile, tile);
            tiles.uv(i, 0, 0, 1, 1);
            tiles.color(i, tint);
          }
        }
        tiles.commit();
        gui.root.position.z = 0.5;
      }
      obj.renderOrder = 0;
      plates.push({ obj, tiles });
    }

    // ---------- 斩痕：上下两半各一条，进入时跟着剑长出来，退出时跟着各自的板滑走 ----------
    const edgeHex = rgbOf(params.edgeColor, '#FFFFFF');
    const edgeAlpha = alphaOf(params.edgeColor);
    const e = 0.009 * short;
    const streaks: InstanceType<typeof THREE.Mesh>[] = [];
    if (edgeAlpha > 0) {
      const material = new THREE.MeshBasicMaterial({ color: new THREE.Color(edgeHex), transparent: edgeAlpha < 1, opacity: edgeAlpha, depthWrite: false });
      materials.push(material);
      for (const side of [1, -1]) {
        // 宽 1 的条，左端在原点：update 里按长度缩放
        const geometry = new THREE.PlaneGeometry(1, e / 2);
        geometry.translate(0.5, (side * e) / 4, 0);
        geometries.push(geometry);
        const mesh = new THREE.Mesh(geometry, material);
        mesh.renderOrder = 1;
        mesh.position.z = 1;
        frame.add(mesh);
        streaks.push(mesh);
      }
    }

    // ---------- 横扫粒子：sweep_0–7 各一批矩形（一次绘制），按年龄只显示当前那一帧 ----------
    const sweepTex = await Promise.all(Array.from({ length: SWEEP_FRAMES }, (_, i) => ctx.resources.texture(`minecraft:particle/sweep_${i}`, { optional: true })));
    const haveSweep = sweepTex.every((x) => x !== null);
    const rng = ctx.random('sweep');
    const sw = sweepSize(W, H);
    const xs = sweepXs(SWEEPS, D);
    const sweeps = xs.map((x) => {
      const birth = win.in.start + passProgress(x, D, S) * (win.in.end - win.in.start);
      // 不拖过结尾：最晚在 duration − 2·pad 之前消失
      const life = Math.max(1e-3, Math.min(SWEEP_LIFE, win.duration - 2 / stage.fps - birth));
      // 游戏里横扫粒子是随机的灰（0.4–1.0，凭记忆）
      const g = 0.4 + 0.6 * rng.next();
      return { x, y: (rng.next() - 0.5) * 0.12 * short, birth, life, g, size: sw * (0.85 + 0.3 * rng.next()) };
    });
    const sweepBatches: Quads[] = [];
    if (haveSweep) {
      const gui = createGui(ctx, 1);
      frame.add(gui.root);
      gui.root.position.z = 2;
      for (let f = 0; f < SWEEP_FRAMES; f++) {
        const q = gui.quads(SWEEPS, sweepTex[f]!, 0);
        q.object.renderOrder = 2;
        sweeps.forEach((s, i) => {
          const c = Math.round(255 * Math.pow(s.g, 1 / 2.2)).toString(16).padStart(2, '0');
          q.color(i, `#${c}${c}${c}`);
          q.uv(i, 0, 0, 1, 1);
          q.hide(i);
        });
        q.commit();
        sweepBatches.push(q);
        quadsList.push(q);
      }
    }

    // ---------- 剑：可选物品句柄；没有素材时是一根浅灰的条 ----------
    const sword = new THREE.Object3D();
    sword.renderOrder = 3;
    sword.position.z = 3;
    frame.add(sword);
    const handle = await ctx.resources.item(str(params.item, 'minecraft:diamond_sword'), { optional: true });
    if (handle) {
      const obj = handle.single();
      obj.scale.setScalar(S);
      sword.add(obj);
    } else {
      // 原版剑的贴图剑身朝右上 45°：条沿 y 画，再转 −45°，和贴图的朝向一致
      const geometry = new THREE.PlaneGeometry(0.07 * S, 0.95 * S);
      const material = new THREE.MeshBasicMaterial({ color: new THREE.Color('#C8CCD4') });
      geometries.push(geometry);
      materials.push(material);
      const bar = new THREE.Mesh(geometry, material);
      bar.rotation.z = -45 * DEG;
      sword.add(bar);
    }
    sword.visible = false;

    // ---------- 音效：剑挥过画面中心时 ----------
    const sound = typeof params.sweepSound === 'string' ? params.sweepSound : null;
    const passCenter = win.in.start + passProgress(0, D, S) * (win.in.end - win.in.start);
    ctx.audio.cue(sound, passCenter, { gain: num(params.volume, 0.8), position: cuePosition(0, 0, W) });

    const offset = num(params.offset, 0.08) * short;
    // 方块平铺比板长多出一两块，按实际的半长算
    const travel = slideTravel(blockTex ? Math.max(L / 2, (cols * tile) / 2) : L / 2, D, margin);

    return {
      duration: win.duration,
      cutTime: win.cutTime,
      update(t: number) {
        const p = progress(t, win.in);
        const q = progress(t, win.out);
        const c = closing(p, ease);
        const gap = plateGap(c, D, margin);
        const s = shear(q, offset, travel);
        // 两块板：上面一块 +y、+x，下面一块 −y、−x
        plates[0]!.obj.position.set(s, gap, 0);
        plates[1]!.obj.position.set(-s, -gap, 0);
        if (blockAnim) {
          const fr = blockAnim.frameAt(t);
          const [u, vb] = blockAnim.offset(fr.index);
          const [ru, rv] = blockAnim.repeat;
          for (const pl of plates) {
            if (!pl.tiles) continue;
            for (let i = 0; i < cols * rows; i++) pl.tiles.uv(i, u, 1 - (vb + rv), u + ru, 1 - vb);
          }
        }

        // 剑和斩痕
        const sx = swordX(p, D, S);
        sword.visible = sx !== null;
        if (sx !== null) {
          sword.position.x = sx;
          sword.rotation.z = swordRotation(90 + swordSwing(p)) * DEG;
        }
        // 斩痕从左边画外长到剑的位置；剑挥过之后整条
        const tip = p >= 1 || (sx === null && p > 0) ? D + margin : sx === null ? -(D + margin) : sx;
        const len = Math.max(0, tip + D + margin);
        streaks.forEach((m, i) => {
          m.visible = len > 1e-3;
          m.scale.x = Math.max(1e-3, len);
          m.position.x = -(D + margin) + (i === 0 ? s : -s);
        });

        // 横扫粒子
        if (haveSweep) {
          for (let f = 0; f < SWEEP_FRAMES; f++) {
            const batch = sweepBatches[f]!;
            sweeps.forEach((sp, i) => {
              const frameNo = sweepFrame(t - sp.birth, sp.life);
              if (frameNo === f) batch.rect(i, sp.x - sp.size / 2, -(sp.y + sp.size / 2), sp.size, sp.size);
              else batch.hide(i);
            });
            batch.commit();
          }
        }
      },
      dispose() {
        for (const g of geometries) g.dispose();
        for (const m of materials) m.dispose();
        for (const q of quadsList) q.dispose();
      },
    };
  },
};

export default template;
