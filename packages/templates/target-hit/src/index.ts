// 032 正中靶心 allay.builtin.target-hit（docs/templates/target-hit.md）。叠加层，没有剪辑点。
// 角落里一个标靶方块，箭从 from 那一边飞来扎在靶上（几环由 ring 定），插上后照游戏的 shakeTime 抖几下，标靶闪一下、往后一顿。
// 箭是游戏箭的模型：两片交叉的箭身加箭尾一片十字，贴图取 entity/projectiles/arrow。默认正交相机。
// 只用公开的模板接口；命中位置、轨迹、颤动、时刻在 layout.ts。
import type { SetupContext, TemplateInstance, TemplateModule } from '@allay/template-sdk';
import { anchorTopLeft, type Anchor } from '../../_lib/src/gui';
import { num } from '../../_lib/src/gui-kit';
import { sampleCues } from '../../_lib/src/cues';
import { overlayWindows, progress } from '../../_lib/src/timing';
import {
  ARROW_TAIL,
  ARROW_TIP,
  ARROW_UNIT,
  ARROW_WIDTH,
  BLOCK_SHARE,
  faceFrame,
  FIN_X,
  flightHeading,
  flightPos,
  flightTime,
  fromOf,
  headingAngles,
  hitOffset,
  hitPulse,
  hitTimes,
  incoming,
  shakeAngle,
  signalRate,
  signalStrength,
} from './layout';

const ANCHORS: readonly Anchor[] = ['topLeft', 'top', 'topRight', 'left', 'center', 'right', 'bottomLeft', 'bottom', 'bottomRight'];
/** 没有素材时：标靶的纯色（侧面偏白、顶面草黄，按方块的面明暗）和箭的纯色 */
const FALLBACK_SIDE = '#E2D6C4';
const FALLBACK_TOP = '#C9B98A';
const FALLBACK_ARROW = '#6B4F32';
/** 标靶微微低头，看得见顶面 */
const PITCH = 0.32;

const template: TemplateModule = {
  async setup(ctx: SetupContext): Promise<TemplateInstance> {
    const { THREE, stage, params } = ctx;
    const W = stage.width;
    const H = stage.height;
    const short = Math.min(W, H);
    const inDuration = num(params.inDuration, 0.35);
    const shots = num(params.shots, 0.9);
    const hold = num(params.hold, 1.5);
    const outDuration = num(params.outDuration, 0.35);
    // 时间线四段：进入、射击、停留、退出；_lib 的时间窗只认三段，射击和停留合成“停留”
    const win = overlayWindows(stage.fps, inDuration, shots + hold, outDuration);
    const from = fromOf(params.from);
    const n = Math.max(1, Math.min(5, Math.round(num(params.arrows, 1))));
    const ring = Math.max(1, Math.min(5, Math.round(num(params.ring, 1))));

    // 版式：转过的方块外接框约 1.45 个边长
    const B = BLOCK_SHARE * short * Math.max(0.2, num(params.scale, 1));
    const anchor = ANCHORS.find((a) => a === params.anchor) ?? 'bottomLeft';
    const margin = anchor === 'center' ? 0 : Math.max(0, num(params.margin, 60));
    const extent = Math.min(1.45 * B, W - 2 * margin, H - 2 * margin);
    const k = extent / (1.45 * B);
    const S = B * k;
    const tl = anchorTopLeft({ width: W, height: H }, anchor, extent, extent, margin);
    const cx = -W / 2 + tl.x + extent / 2;
    const cy = H / 2 - tl.y - extent / 2;

    const { dir, yaw } = incoming(from);
    const face = faceFrame(yaw, PITCH);

    // 整组：标靶在原点，单位是“格”（缩放 S）；进入、退出时缩放整组
    const group = new THREE.Object3D();
    group.position.set(cx, cy, 0);
    ctx.scene.add(group);
    const body = new THREE.Object3D();
    group.add(body);
    const cube = new THREE.Object3D();
    cube.rotation.set(PITCH, yaw, 0, 'YXZ');
    body.add(cube);
    const own: { dispose(): void }[] = [];
    const block = await ctx.resources.block('minecraft:target', { optional: true });
    if (block) {
      cube.add(block.single());
    } else {
      // 没有素材：纯色立方体，面明暗照方块（顶 1、南北 0.8、东西 0.6）
      const geo = new THREE.BoxGeometry(1, 1, 1);
      const side = (shade: number) => new THREE.MeshBasicMaterial({ color: new THREE.Color(FALLBACK_SIDE).multiplyScalar(shade) });
      const mats = [side(0.6), side(0.6), new THREE.MeshBasicMaterial({ color: FALLBACK_TOP }), new THREE.MeshBasicMaterial({ color: new THREE.Color(FALLBACK_TOP).multiplyScalar(0.5) }), side(0.8), side(0.8)];
      own.push(geo, ...mats);
      cube.add(new THREE.Mesh(geo, mats));
    }
    // 命中时闪一下：套一个大 2% 的白色立方体壳
    const flashGeo = new THREE.BoxGeometry(1.02, 1.02, 1.02);
    const flashMat = new THREE.MeshBasicMaterial({ color: '#FFFFFF', transparent: true, opacity: 0, depthWrite: false });
    own.push(flashGeo, flashMat);
    const flash = new THREE.Mesh(flashGeo, flashMat);
    flash.renderOrder = 3;
    cube.add(flash);

    // 箭的几何体（模型单位）：两片交叉 45° 的箭身（贴图 0–32 × 0–5 像素），箭尾一片十字（0–5 × 5–10）
    const tex = await ctx.resources.texture('minecraft:entity/projectiles/arrow', { optional: true });
    const arrowGeo = new THREE.BufferGeometry();
    {
      const pos: number[] = [];
      const uv: number[] = [];
      const idx: number[] = [];
      const quad = (corners: readonly number[], uvs: readonly number[]) => {
        const b = pos.length / 3;
        pos.push(...corners);
        uv.push(...uvs);
        idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
      };
      const w = ARROW_WIDTH / 2;
      const c45 = Math.SQRT1_2;
      // 贴图坐标：v = 1 是顶部；箭身在第 0–5 行，箭尾十字在第 5–10 行、第 0–5 列
      const shaftUv = [0, 1 - 5 / 32, 1, 1 - 5 / 32, 1, 1, 0, 1];
      for (const sgn of [1, -1]) {
        // 一片箭身：沿 x，宽的方向是 (0, c45, sgn·c45)
        const dy = w * c45;
        const dz = w * c45 * sgn;
        quad([ARROW_TAIL, -dy, -dz, ARROW_TIP, -dy, -dz, ARROW_TIP, dy, dz, ARROW_TAIL, dy, dz], shaftUv);
      }
      const finUv = [0, 1 - 10 / 32, 5 / 32, 1 - 10 / 32, 5 / 32, 1 - 5 / 32, 0, 1 - 5 / 32];
      quad([FIN_X, -w, -w, FIN_X, -w, w, FIN_X, w, w, FIN_X, w, -w], finUv);
      arrowGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
      arrowGeo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(uv), 2));
      arrowGeo.setIndex(idx);
    }
    const arrowMat = tex
      ? new THREE.MeshBasicMaterial({ map: tex, alphaTest: 0.5, side: THREE.DoubleSide })
      : new THREE.MeshBasicMaterial({ color: FALLBACK_ARROW, side: THREE.DoubleSide });
    own.push(arrowGeo, arrowMat);

    // 每支箭：命中点、命中时刻
    const rng = ctx.random('arrows');
    const base = rng.next() * Math.PI * 2;
    const start = win.in.end;
    const times = hitTimes(start, shots, n);
    const fly = flightTime(shots);
    // 起点离命中点多远：沿 −dir 走出画面（按舞台对角线，换成格）
    const planar = Math.max(0.25, Math.hypot(dir[0], dir[1]));
    const dist = (Math.hypot(W, H) / S) / planar;
    const arc = 0.08 * dist;
    const arrows = times.map((at, i) => {
      const angle = base + (i * Math.PI * 2) / n + rng.range(-0.4, 0.4);
      const [ox, oy] = hitOffset(ring, angle, rng.next());
      // 命中点（格，标靶中心为原点）：正面中心 + 面上的偏移
      const hit = [0, 1, 2].map((a) => (face.n[a] ?? 0) * 0.5 + (face.u[a] ?? 0) * ox + (face.v[a] ?? 0) * oy);
      // 射到的方向略有散布
      const d = [dir[0] + rng.range(-0.05, 0.05), dir[1] + rng.range(-0.05, 0.05), dir[2]];
      const dn = Math.hypot(d[0]!, d[1]!, d[2]!);
      const dd = d.map((x) => x / dn);
      const mesh = new THREE.Mesh(arrowGeo, arrowMat);
      mesh.scale.setScalar(ARROW_UNIT);
      mesh.visible = false;
      body.add(mesh);
      return { at, hit, dir: dd, mesh, strength: signalStrength(ox, oy) };
    });

    // 音效：命中时箭扎进去的声音（带位置）和红石信号的提示音（按信号强度定音高）
    const gain = num(params.volume, 0.8);
    const toBlocks = 8 / (W / 2);
    const position = { x: cx * toBlocks, y: cy * toBlocks, z: -6 };
    const cueTimes = sampleCues(times.filter((x) => x < win.duration));
    if (typeof params.hitSound === 'string') for (const at of cueTimes) ctx.audio.cue(params.hitSound, at, { gain, position });
    if (typeof params.signalSound === 'string') {
      for (const at of cueTimes) {
        const a = arrows.find((x) => x.at === at);
        ctx.audio.cue(params.signalSound, at, { gain: gain * 0.7, rate: signalRate(a?.strength ?? 15), position });
      }
    }

    return {
      duration: win.duration,
      cutTime: null,
      update(t: number) {
        const pIn = progress(t, win.in);
        const pOut = progress(t, win.out);
        const shown = t > win.in.start && t < win.out.end;
        group.visible = shown;
        if (!shown) return;
        // 进入：回弹着长出来；退出：缩没
        const sIn = pIn >= 1 ? 1 : ctx.ease.backOut(pIn);
        const sOut = pOut <= 0 ? 1 : 1 - ctx.ease.cubicIn(pOut);
        group.scale.setScalar(Math.max(1e-4, S * sIn * sOut));

        const pulse = hitPulse(t, times);
        flashMat.opacity = pulse.flash;
        flash.visible = pulse.flash > 0.001;
        // 往后一顿：沿箭来的方向的反方向
        body.position.set(-dir[0] * pulse.knock, -dir[1] * pulse.knock, -dir[2] * pulse.knock);

        for (const a of arrows) {
          const since = t - a.at;
          if (since < -fly) {
            a.mesh.visible = false;
            continue;
          }
          a.mesh.visible = true;
          if (since < 0) {
            const s = 1 + since / fly;
            const p = flightPos(s, a.hit, a.dir, dist, arc);
            const [ry, rz] = headingAngles(flightHeading(s, a.dir, dist, arc));
            a.mesh.position.set(p[0], p[1], p[2]);
            a.mesh.rotation.set(0, ry, rz, 'YZX');
          } else {
            const [ry, rz] = headingAngles([-a.dir[0]!, -a.dir[1]!, -a.dir[2]!]);
            a.mesh.position.set(a.hit[0]!, a.hit[1]!, a.hit[2]!);
            a.mesh.rotation.set(0, ry, rz + (shakeAngle(since) * Math.PI) / 180, 'YZX');
          }
        }
      },
      dispose() {
        for (const o of own) o.dispose();
      },
    };
  },
};

export default template;
