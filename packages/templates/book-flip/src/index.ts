// 024 翻页 allay.builtin.book-flip（docs/templates/book-flip.md）。
// 进入：一页（或连着几页）书纸从画面一侧绕书脊翻过来，纸边弯着落在后面，最后一页平铺盖住画面。
// 剪辑点：纸铺满画面（不透明）。退出：几页纸接着往同一个方向翻走，最上面的先走，最后一页翻开时露出画面。
// 纸用 gui/book 皮面以内的那块纸（_lib/src/item-book.ts，和 072 written-book-card 共用），按 cover 裁、不拉伸。
// 只用公开的模板接口：THREE 和所有辅助函数都从 ctx 拿，只从 template-sdk 做类型导入（04-templates.md 4.9）。
import type { SetupContext, TemplateInstance, TemplateModule } from '@allay/template-sdk';
import { sampleCues } from '../../_lib/src/cues';
import { num, rgbOf, str } from '../../_lib/src/gui-kit';
import { BOOK_PAPER, bookTexture, coverUv, PAPER_PLAIN } from '../../_lib/src/item-book';
import { eased, transitionWindows } from '../../_lib/src/timing';
import { enterAngle, exitAngle, MAX_PAGES, pageProfile, pageProgress, pageShade, pageStartFractions, SEGMENTS } from './layout';

const DIRECTIONS = ['rightToLeft', 'leftToRight', 'bottomToTop', 'topToBottom'] as const;
type Direction = (typeof DIRECTIONS)[number];

const template: TemplateModule = {
  async setup(ctx: SetupContext): Promise<TemplateInstance> {
    const { THREE, stage, scene, params } = ctx;
    const W = stage.width;
    const H = stage.height;
    const win = transitionWindows(stage.fps, num(params.inDuration, 0.7), num(params.hold, 0.2), num(params.outDuration, 0.7));
    const ease = ctx.ease.from(params.easing ?? 'cubicInOut');
    const direction: Direction = (DIRECTIONS as readonly string[]).includes(str(params.direction, '')) ? (str(params.direction, '') as Direction) : 'rightToLeft';
    const n = Math.min(MAX_PAGES, Math.max(1, Math.round(num(params.pages, 1))));
    const curl = num(params.curl, 0.5);
    ctx.setCamera(ctx.createStageCamera({ fov: 20 }));

    // 翻页的坐标系：x 沿翻页方向（纸从 +x 一侧翻向 −x 一侧），竖着翻时整组转 90°，纸长 L、宽 B
    const vertical = direction === 'bottomToTop' || direction === 'topToBottom';
    const frame = new THREE.Object3D();
    if (vertical) frame.rotation.z = Math.PI / 2;
    // 不镜像时纸从 +x 一侧翻向 −x 一侧：横着是从右往左，竖着（转了 90°，+x 是画面上方）是从上往下
    if (direction === 'leftToRight' || direction === 'bottomToTop') frame.scale.x = -1;
    scene.add(frame);
    const L = vertical ? H : W;
    const B = vertical ? W : H;

    const texture = await bookTexture(ctx);
    // 竖着翻时纸也跟着转了 90°，贴图要按转回来之后的宽高比裁
    const [u0, v0, u1, v1] = coverUv(BOOK_PAPER, W / H);
    // 翻页坐标系镜像了（从左往右、从上往下翻）时贴图坐标也镜像回来，纸在画面上总是正的。
    // 横着翻：ua 是书脊那一侧（f = 0）的 u；竖着翻：va 是书脊那一侧的 v
    const mirrored = frame.scale.x < 0;
    const ua = vertical ? u0 : mirrored ? u0 : u1;
    const ub = vertical ? u1 : mirrored ? u1 : u0;
    const va = vertical ? (mirrored ? v1 : v0) : v0;
    const vb = vertical ? (mirrored ? v0 : v1) : v1;
    const tint = new THREE.Color(rgbOf(params.pageTint, '#FFFFFF'));
    const base = texture ? new THREE.Color('#FFFFFF') : new THREE.Color(PAPER_PLAIN);
    const geometries: InstanceType<typeof THREE.BufferGeometry>[] = [];
    const materials: InstanceType<typeof THREE.Material>[] = [];

    interface Page {
      mesh: InstanceType<typeof THREE.Mesh>;
      pos: Float32Array;
      col: Float32Array;
      posAttr: InstanceType<typeof THREE.BufferAttribute>;
      colAttr: InstanceType<typeof THREE.BufferAttribute>;
    }
    const pages: Page[] = [];
    const verts = (SEGMENTS + 1) * 2;
    for (let i = 0; i < n; i++) {
      const pos = new Float32Array(verts * 3);
      const col = new Float32Array(verts * 3);
      const uv = new Float32Array(verts * 2);
      const index: number[] = [];
      for (let j = 0; j <= SEGMENTS; j++) {
        // 沿纸的第 j 个截面：两个顶点（纸的两条长边）。纸平铺时 x 从书脊（+L/2）走到 −L/2
        const f = j / SEGMENTS;
        // 舞台坐标里的 uv（平铺时）：横着翻时 f 沿 −x，u 从右往左；竖着翻时纸的 x 是舞台的 +y，f 沿 −y，v 从上往下。
        // 第一个顶点在纸的 +B/2 一侧：横着是上边，竖着是左边
        if (!vertical) {
          const u = ua + (ub - ua) * f;
          uv.set([u, 1 - va, u, 1 - vb], j * 4);
        } else {
          const v = 1 - (va + (vb - va) * f);
          uv.set([ua, v, ub, v], j * 4);
        }
        if (j < SEGMENTS) {
          const a = j * 2;
          index.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
        }
      }
      const geometry = new THREE.BufferGeometry();
      const posAttr = new THREE.BufferAttribute(pos, 3);
      const colAttr = new THREE.BufferAttribute(col, 3);
      geometry.setAttribute('position', posAttr);
      geometry.setAttribute('color', colAttr);
      geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      geometry.setIndex(index);
      const material = new THREE.MeshBasicMaterial({ ...(texture ? { map: texture } : {}), vertexColors: true, side: THREE.DoubleSide });
      material.color.setRGB(base.r * tint.r, base.g * tint.g, base.b * tint.b);
      geometries.push(geometry);
      materials.push(material);
      const mesh = new THREE.Mesh(geometry, material);
      mesh.frustumCulled = false;
      mesh.renderOrder = i;
      frame.add(mesh);
      pages.push({ mesh, pos, col, posAttr, colAttr });
    }

    /** 把第 i 页摆成角度 angle：书脊在 x = hinge，纸从书脊朝 dir 方向伸出（平铺时） */
    const place = (page: Page, i: number, angle: number, hinge: number, dir: 1 | -1, lag: 1 | -1) => {
      const prof = pageProfile(angle, curl, L, lag);
      // 叠着的几页往镜头错开一点，不打架；上面的页（序号大）在前。都离开 z = 0 一点：透视下略大于画面，边上不露缝
      const lift = (i + 1) * 0.6;
      // 顶点的 uv 是按“书脊在 +L/2”排的；书脊在 −L/2（退出）时倒着填，平铺时纸面和进入时一模一样
      const reverse = dir > 0;
      for (let jj = 0; jj <= SEGMENTS; jj++) {
        const j = reverse ? SEGMENTS - jj : jj;
        const x = hinge + dir * prof.x[j]!;
        const z = prof.z[j]! + lift;
        page.pos.set([x, B / 2, z, x, -B / 2, z], jj * 6);
        const k = pageShade(prof.shade[j]!);
        page.col.set([k, k, k, k, k, k], jj * 6);
      }
      page.posAttr.needsUpdate = true;
      page.colAttr.needsUpdate = true;
    };

    // 退出只反转页序，起翻时刻按各自留过帧余量的时间窗换算。
    if (typeof params.sound === 'string') {
      const starts = pageStartFractions(n, ease);
      const times = [win.in, win.out].flatMap(({ start, end }) => starts.map((t) => start + t * (end - start)));
      for (const at of sampleCues(times)) ctx.audio.cue(params.sound, at, { gain: num(params.volume, 0.8) });
    }

    return {
      duration: win.duration,
      cutTime: win.cutTime,
      update(t: number) {
        if (t <= win.cutTime) {
          // 进入：书脊在 +L/2（翻过来的那一侧的画面边上），纸从画外（角度 π/2）翻进来
          const p = eased(t, win.in, ease);
          pages.forEach((pg, i) => place(pg, i, enterAngle(pageProgress(p, i, n)), L / 2, -1, 1));
        } else {
          // 退出：书脊换到 −L/2，最上面的页先走，接着往同一个方向翻到画外
          const p = eased(t, win.out, ease);
          pages.forEach((pg, i) => place(pg, i, exitAngle(pageProgress(p, n - 1 - i, n)), -L / 2, 1, -1));
        }
      },
      dispose() {
        for (const g of geometries) g.dispose();
        for (const m of materials) m.dispose();
      },
    };
  },
};

export default template;
