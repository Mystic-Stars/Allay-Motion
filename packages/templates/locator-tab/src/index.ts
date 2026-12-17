// C206 物件定位签 allay.builtin.locator-tab（docs/templates/locator-tab.md）。
// 先是一个玩家（默认皮肤）的上半身从画面下边升上来；随后切成一枚刷怪蛋（默认末影龙刷怪蛋），右上三个像素“!”从躺着立起来；
// 停着时整体往左下挪一点，最后淡出。节奏按参考片逐帧量（见 layout.ts）。
// 只用公开的模板接口：THREE 和所有辅助函数都从 ctx 拿，只从 template-sdk 做类型导入（04-templates.md 4.9）。
import type { SetupContext, TemplateInstance, TemplateModule } from '@allay/template-sdk';
import { num } from '../../_lib/src/gui-kit';
import { overlayWindows } from '../../_lib/src/timing';
import { appearAt, EGG_CENTER, EGG_HEIGHT, HEAD_SIZE, MARK_REST_TILT, MARKS_OFFSET, poseAt, switchAt } from './layout';

type Three = SetupContext['THREE'];
type BasicMaterial = InstanceType<Three['MeshBasicMaterial']>;

/** 人物的朝向（度，0 朝镜头，正的往画面左边转）、往前俯一点看得见头顶（弧度） */
const BODY_YAW = 30;
const TILT_TOWARD = 0.15;
const HEAD_TOP_BIAS = 20;
/** 刷怪蛋贴图（26.1 的新画法）上下占满 16 个像素 */
const EGG_PIXELS = 16;
/** 刷怪蛋不在物品目录里，直接取贴图 */
const EGG_TEXTURE = 'minecraft:item/ender_dragon_spawn_egg';
/** “!”（参考片第 90 帧放大量，像素 / 1080）：白竖条 17 × 80，下面黑隔 14，白点 17 × 17，四周黑边 7；三个中心相距 38 */
const MARK = { barW: 17, barH: 80, gap: 14, dot: 17, edge: 7, pitch: 38 } as const;

const template: TemplateModule = {
  async setup(ctx: SetupContext): Promise<TemplateInstance> {
    const { THREE, stage, scene, params } = ctx;
    const win = overlayWindows(stage.fps, num(params.inDuration, 0.575), num(params.hold, 2.4), num(params.outDuration, 0.15));
    const k = (stage.height / 1080) * num(params.scale, 1);
    const mats: BasicMaterial[] = [];

    // 人物：默认皮肤的玩家，头的边长按参考片（一个头 8 像素 = 0.5 格）
    const figure = new THREE.Group();
    scene.add(figure);
    const player = await ctx.resources.player(null, { optional: true, pose: { bodyYaw: BODY_YAW } });
    const blockSize = (HEAD_SIZE * k) / 0.5;
    // 绕头顶往前俯：figure 的原点在头顶中心，玩家往下放 2 格（脚底在原点）
    const tilt = new THREE.Group();
    tilt.rotation.x = TILT_TOWARD;
    figure.add(tilt);
    if (player) {
      player.object.scale.setScalar(blockSize);
      player.object.position.y = -2 * blockSize;
      tilt.add(player.object);
    }

    // 刷怪蛋：贴图做的平面精灵（物品目录里没有刷怪蛋）；没有这张贴图时退回一件目录里的物品
    const egg = new THREE.Group();
    scene.add(egg);
    const tex = await ctx.resources.texture(EGG_TEXTURE, { optional: true });
    const eggPx = (EGG_HEIGHT * k) / EGG_PIXELS;
    let setEggOpacity: (a: number) => void;
    if (tex) {
      const sprite = ctx.sprite.create(tex, { pixelSize: eggPx });
      egg.add(sprite.object);
      setEggOpacity = (a) => sprite.setOpacity(a);
    } else {
      const item = (await ctx.resources.item('minecraft:ender_eye')).single();
      item.scale.setScalar(EGG_HEIGHT * k);
      egg.add(item);
      setEggOpacity = () => undefined;
    }

    // 三个“!”：白色带黑边的竖条和点，组的原点在底边中点（立起来时绕它转）
    const marks = new THREE.Group();
    egg.add(marks);
    const plane = new THREE.PlaneGeometry(1, 1);
    const white = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, depthWrite: false });
    const black = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, depthWrite: false });
    mats.push(white, black);
    const rect = (m: BasicMaterial, w: number, h: number, x: number, y: number, z: number) => {
      const r = new THREE.Mesh(plane, m);
      r.scale.set(w * k, h * k, 1);
      r.position.set(x * k, y * k, z);
      marks.add(r);
    };
    const markW = MARK.barW + 2 * MARK.edge;
    const markH = MARK.barH + MARK.gap + MARK.dot + 2 * MARK.edge;
    for (let i = 0; i < 3; i++) {
      const x = (i - 1) * MARK.pitch;
      rect(black, markW, markH, x, markH / 2, 0);
      rect(white, MARK.dot, MARK.dot, x, MARK.edge + MARK.dot / 2, 0.1);
      rect(white, MARK.barW, MARK.barH, x, markH - MARK.edge - MARK.barH / 2, 0.1);
    }
    // 立稳（MARK_REST_TILT，顺时针）时组的中心正好在 MARKS_OFFSET：原点（底边中点）退回半个组高转过去的量
    const rest = (MARK_REST_TILT * Math.PI) / 180;
    marks.position.set((MARKS_OFFSET[0] - Math.sin(rest) * (markH / 2)) * k, (MARKS_OFFSET[1] - Math.cos(rest) * (markH / 2)) * k, 1);

    if (typeof params.sound === 'string') {
      ctx.audio.cue(params.sound, appearAt(win), { gain: num(params.volume, 0.4) });
      ctx.audio.cue(params.sound, switchAt(win), { gain: num(params.volume, 0.4) });
    }

    return {
      duration: win.duration,
      cutTime: null,
      update(t: number) {
        const s = poseAt(t, win);
        figure.visible = s.phase === 'figure' && player !== null;
        egg.visible = s.phase === 'egg';
        if (s.phase === 'figure' && player) {
          // figure 的原点就是头顶中心；往前俯以后画出来的最高点比它低约 20 像素（和参考片逐帧比过），补回去
          figure.position.set(s.figureX * k, (s.headTop + HEAD_TOP_BIAS) * k, 0);
          const arms = player.idleArms(t * 20);
          player.setPose({ bodyYaw: BODY_YAW, parts: { rightArm: arms.rightArm, leftArm: arms.leftArm } });
        }
        if (s.phase === 'egg') {
          egg.position.set((EGG_CENTER[0] - 960 + s.driftX) * k, (540 - EGG_CENTER[1] + s.driftY) * k, 0);
          marks.rotation.z = (-s.markTilt * Math.PI) / 180;
          setEggOpacity(s.opacity);
          for (const m of mats) m.opacity = s.opacity;
        }
      },
      dispose() {
        plane.dispose();
        for (const m of mats) m.dispose();
      },
    };
  },
};

export default template;
