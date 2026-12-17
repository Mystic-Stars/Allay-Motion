// 083 片头标志 allay.builtin.intro-logo（docs/templates/intro-logo.md）。标题类：一面铺满画面的方块墙冒出来，
// 从中间按圆、方或标志的外接框一圈圈挖开（每块先出破坏裂纹再碎掉），露出后面的频道标志、频道名和一行标语；
// 停留后方块从外圈往里填回去，最后整面墙往下掉、消失。形状、版式和分段时间在 layout.ts。
import type { SetupContext, SpriteObject, TemplateInstance, TemplateModule } from '@allay/template-sdk';
import { overlayWindows, progress } from '../../_lib/src/timing';
import { createGui, fontOf, num, rgbOf, str, type Quads } from '../../_lib/src/gui-kit';
import { blockList, cuePosition, groupByKind, sampleCueIndices, wallGrid } from '../../_lib/src/block-kit';
import { arrangeCells } from '../../_lib/src/block-arrangement';
import { blockKinds, popIn } from '../../_lib/src/channel-blocks';
import { loadImage } from '../../_lib/src/channel-image';
import {
  breakAt,
  breakState,
  contentLayout,
  CRACK_STAGES,
  cubicOut,
  holeDepth,
  IN,
  OUT,
  MAX_KINDS,
  refillAt,
  refillIn,
  revealOrder,
  sub,
  toRevealShape,
  vanish,
  wallIn,
} from './layout';

const DEFAULT_BLOCKS = [
  { id: 'minecraft:stone_bricks', weight: 3 },
  { id: 'minecraft:mossy_stone_bricks', weight: 1 },
  { id: 'minecraft:cracked_stone_bricks', weight: 1 },
];

const template: TemplateModule = {
  async setup(ctx: SetupContext): Promise<TemplateInstance> {
    const { THREE, stage, params } = ctx;
    const W = stage.width;
    const H = stage.height;
    const short = Math.min(W, H);
    const win = overlayWindows(stage.fps, num(params.inDuration, 1.8), num(params.hold, 2.5), num(params.outDuration, 1.4));

    // 方块列表：最多用前 8 种
    const all = blockList(params.blocks, DEFAULT_BLOCKS);
    const keep: string[] = [];
    for (const e of all) if (!keep.includes(e.id) && keep.length < MAX_KINDS) keep.push(e.id);
    const entries = all.filter((e) => keep.includes(e.id));
    const grid = wallGrid(W, H, Math.round(num(params.columns, 16)));
    const s = grid.size;
    const arranged = arrangeCells('random', entries, grid.cols, grid.rows, ctx.random('blocks'));
    const groups = groupByKind(entries, arranged);
    const wallRoot = new THREE.Group();
    ctx.scene.add(wallRoot);
    const kinds = await blockKinds(ctx, groups.kinds, groups.kindCount, wallRoot);

    // 内容：标志图片（没有时名字放大代替）、频道名、标语
    const logo = await loadImage(ctx, params.logo);
    const nameText = str(params.name, '');
    const tagText = str(params.tagline, '');
    const nameSize = short * (logo ? 0.0085 : 0.016);
    const mk = (text: string, size: number, color: string, font: ReturnType<typeof fontOf>) =>
      text.trim() === '' ? null : ctx.text.create({ text, size, color, align: 'center', font: { ...font, shadow: font.shadow ?? true } });
    const name = mk(nameText, nameSize, rgbOf(params.nameColor, '#FFFFFF'), fontOf(params.nameFont));
    const tagline = mk(tagText, short * 0.0045, rgbOf(params.taglineColor, '#AAAAAA'), fontOf(params.taglineFont));
    // 太宽的字整体缩小到画面宽度的 85%
    const fit = (t: typeof name) => (t ? Math.min(1, (W * 0.85) / Math.max(1, t.width)) : 1);
    const nameK = fit(name);
    const tagK = fit(tagline);
    name?.object.scale.setScalar(nameK);
    tagline?.object.scale.setScalar(tagK);
    const C = contentLayout(
      short,
      logo ? logo.aspect : null,
      Math.min(0.8, Math.max(0.1, num(params.logoSize, 0.36))),
      name ? name.width * nameK : 0,
      name ? name.height * nameK : 0,
      tagline ? tagline.width * tagK : 0,
      tagline ? tagline.height * tagK : 0,
    );
    const contentZ = -s;
    let logoSprite: SpriteObject | null = null;
    if (logo) {
      logoSprite = ctx.sprite.create(logo.texture);
      logoSprite.setSize(C.logo.w, C.logo.h);
      logoSprite.object.position.set(0, C.logo.y, contentZ);
      ctx.scene.add(logoSprite.object);
    }
    if (name) {
      name.object.position.set(0, C.nameY, contentZ);
      ctx.scene.add(name.object);
    }
    if (tagline) {
      tagline.object.position.set(0, C.taglineY, contentZ);
      ctx.scene.add(tagline.object);
    }

    // 洞后面的底
    const holeGeo = new THREE.PlaneGeometry(W, H);
    const holeAlpha = Math.min(1, Math.max(0, num(params.holeOpacity, 1)));
    const holeMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(rgbOf(params.holeColor, '#14141C')), transparent: true, depthWrite: false, opacity: 0 });
    const hole = new THREE.Mesh(holeGeo, holeMat);
    hole.position.z = -2 * s;
    ctx.scene.add(hole);

    // 哪些格子在洞里、先后
    const shape = toRevealShape(params.revealShape);
    const r = (Math.min(0.95, Math.max(0.1, num(params.holeSize, 0.75))) * short) / 2;
    const rng = ctx.random('order');
    const n = grid.count;
    const appear = Array.from({ length: n }, () => rng.next());
    const fall = Array.from({ length: n }, () => rng.next());
    const spin = Array.from({ length: n }, () => rng.range(-1, 1));
    const inHole: number[] = [];
    const depth: number[] = [];
    for (let i = 0; i < n; i++) {
      const d = holeDepth(shape, grid.px[i]!, grid.py[i]!, r, C.hx, C.hy, s);
      if (d <= 1) {
        inHole.push(i);
        depth.push(d);
      }
    }
    const order = revealOrder(
      depth,
      depth.map(() => rng.next()),
    );
    const holeU = new Float64Array(n).fill(-1);
    inHole.forEach((cell, k) => (holeU[cell] = order[k]!));

    // 破坏裂纹：每一阶段一批四边形（可选贴图，缺了就不画裂纹）
    const gui = createGui(ctx, 1);
    gui.root.position.set(-W / 2, H / 2, 0);
    const cracks: (Quads | null)[] = [];
    if (params.cracks !== false && inHole.length > 0) {
      for (let k = 0; k < CRACK_STAGES; k++) {
        const tex = await ctx.resources.texture(`minecraft:block/destroy_stage_${k}`, { optional: true });
        cracks.push(tex ? gui.quads(inHole.length, tex, s / 2 + 1) : null);
      }
    }

    // 音效：挖掉、填回各最多 12 个，带位置
    const inSpan = win.in.end - win.in.start;
    const outSpan = win.out.end - win.out.start;
    const gain = num(params.volume, 0.5);
    const cue = (sound: unknown, times: number[]) => {
      if (typeof sound !== 'string' || times.length === 0) return;
      for (const k of sampleCueIndices(times)) {
        const cell = inHole[k]!;
        ctx.audio.cue(sound, times[k]!, { gain, position: cuePosition(grid.px[cell]!, grid.py[cell]!, W) });
      }
    };
    cue(
      params.breakSound,
      order.map((u) => win.in.start + inSpan * breakAt(u)),
    );
    cue(
      params.placeSound,
      order.map((u) => win.out.start + outSpan * refillAt(u)),
    );

    const crackUsed = new Array<number>(CRACK_STAGES).fill(0);
    const m = new THREE.Matrix4();
    const pos = new THREE.Vector3();
    const quat = new THREE.Quaternion();
    const scl = new THREE.Vector3();
    const euler = new THREE.Euler();

    return {
      duration: win.duration,
      cutTime: null,
      update(t: number) {
        const pin = progress(t, win.in);
        const pout = progress(t, win.out);
        crackUsed.fill(0);
        for (let i = 0; i < n; i++) {
          let size = popIn(wallIn(pin, appear[i]!));
          const u = holeU[i]!;
          if (u >= 0) {
            if (pout > 0) {
              // 填回去之前是空的
              size = popIn(refillIn(pout, u));
            } else {
              const b = breakState(pin, u);
              size *= b.scale;
              const q = b.crack >= 0 ? cracks[b.crack] : null;
              if (q) {
                const slot = crackUsed[b.crack]!;
                q.rect(slot, grid.px[i]! + W / 2 - s / 2, H / 2 - grid.py[i]! - s / 2, s, s);
                crackUsed[b.crack] = slot + 1;
              }
            }
          }
          const v = vanish(pout, fall[i]!);
          size *= v.scale;
          euler.set(0, 0, spin[i]! * v.drop * 0.25);
          quat.setFromEuler(euler);
          pos.set(grid.px[i]!, grid.py[i]! - v.drop * s, 0);
          const k = s * size;
          scl.set(k, k, k);
          m.compose(pos, quat, scl);
          kinds.setMatrix(groups.cellKind[i]!, groups.cellIndex[i]!, m);
        }
        kinds.commit();
        cracks.forEach((q, k) => {
          if (!q) return;
          for (let j = crackUsed[k]!; j < inHole.length; j++) q.hide(j);
          q.commit();
        });

        // 内容在挖开以后出现，填满时藏掉
        const shown = pin >= IN.reveal[0] && pout < OUT.refill[1] ? 1 : 0;
        holeMat.opacity = holeAlpha * shown;
        hole.visible = shown > 0;
        const lp = sub(pin, IN.logo) * shown;
        const grow = 0.9 + 0.1 * cubicOut(sub(pin, IN.logo));
        if (logoSprite) {
          logoSprite.setOpacity(lp);
          logoSprite.object.scale.setScalar(grow);
          logoSprite.object.visible = lp > 0;
        }
        if (name) {
          name.setOpacity(lp);
          name.object.scale.setScalar(nameK * grow);
          name.object.visible = lp > 0;
        }
        if (tagline) {
          const tp = sub(pin, IN.tagline) * shown;
          tagline.setOpacity(tp);
          tagline.object.visible = tp > 0;
        }
      },
      dispose() {
        kinds.dispose();
        for (const q of cracks) q?.dispose();
        holeGeo.dispose();
        holeMat.dispose();
      },
    };
  },
};

export default template;
