// C206 物件定位签。人物、物品、标点在独立合成内投影，换镜时标点持续转动。
import type { SetupContext, TemplateModule } from '@allay/template-sdk';
import { num, skinOf, str } from '../../_lib/src/gui-kit';
import { overlayWindows } from '../../_lib/src/timing';
import { appearAt, figureFit, poseAt, switchAt } from './layout';

const RAD = Math.PI / 180;
const EGG = 'minecraft:ender_dragon_spawn_egg';
type Three = SetupContext['THREE'];
type Group = InstanceType<Three['Group']>;

// 外套层包含透明格，以实际可见的头顶和脚底修正投影，保留用户皮肤自己的比例。
function fitPlayer(ctx: SetupContext, actor: Group, standard: boolean) {
  const { THREE } = ctx;
  const view = new THREE.Group();
  view.rotation.x = 22 * RAD;
  actor.scale.y = 0.46;
  actor.traverse((part) => {
    if (part.name === 'head') {
      part.scale.set(standard ? 1.2 : 1, 1.7, standard ? 1.2 : 1);
      if (standard) part.position.x -= 1.15;
    }
    if (part.name === 'leftLeg' || part.name === 'rightLeg') {
      part.scale.set(standard ? 1.2 : 1, .8, standard ? 1.3 : 1);
    }
    if (standard && part.name === 'body') part.scale.z = 1.38;
  });
  view.add(actor);
  view.updateMatrixWorld(true);
  const point = new THREE.Vector3();
  let left = Infinity;
  let right = -Infinity;
  let top = -Infinity;
  let bottom = Infinity;
  view.traverse((node) => {
    if (!(node instanceof THREE.Mesh)) return;
    const pos = node.geometry.getAttribute('position');
    if (!pos) return;
    for (let i = 0; i < pos.count; i++) {
      point.set(pos.getX(i), pos.getY(i), pos.getZ(i));
      node.localToWorld(point);
      left = Math.min(left, point.x);
      right = Math.max(right, point.x);
      top = Math.max(top, point.y);
      bottom = Math.min(bottom, point.y);
    }
  });
  const fit = new THREE.Group();
  if (right > left && top > bottom) {
    view.position.set(-(left + right) / 2, -(top + bottom) / 2, 0);
    const { width, height, lift } = figureFit(standard);
    fit.scale.set(width / (right - left), height / (top - bottom), width / (right - left));
    fit.position.y = lift;
  }
  fit.add(view);
  return fit;
}

const template: TemplateModule = {
  async setup(ctx) {
    const { THREE, params, scene, stage } = ctx;
    const win = overlayWindows(stage.fps, num(params.inDuration, 40 / 60), num(params.hold, 2.4), num(params.outDuration, 29 / 60));
    const k = num(params.scale, 1);
    const shadow = num(params.shadow, 0.42);
    const figure = ctx.compositions.create({ width: 720, height: 760 });
    const skin = skinOf(params.skin);
    // skinOf 用 null 表示由引擎选择的默认宽臂皮肤。
    const standard = skin === null;
    const player = await ctx.resources.player(skin, {
      optional: true,
      pose: {
        bodyYaw: 44, headPitch: -5,
        parts: { head: { z: 6 }, rightArm: { z: 23, x: -9 }, leftArm: { z: -23, x: 9 } },
      },
    });
    // 冷色受光只作用在默认玩家，灯芯在外层合成，避免与皮肤一起被压暗。
    const body = player && standard && params.lights !== false
      ? ctx.compositions.create({ width: 600, height: 640 }) : null;
    if (player) (body ?? figure).scene.add(fitPlayer(ctx, player.object, standard));
    if (body) {
      body.setEffects({ contrast: -.13, brightness: -.035, saturation: -.69, tint: .73, tintColor: 0x69647c });
      figure.scene.add(body.object);
    }
    figure.setEffects({ shadow, shadowX: 0, shadowY: -1, shadowRadius: 46 });
    figure.object.scale.setScalar(k);
    scene.add(figure.object);

    // 投影上的暖白面灯、侧灯与双色胸灯，共用一个小范围的泛光合成。
    const rect = (parent: InstanceType<Three['Object3D']>, color: number, w: number, h: number, x: number, y: number, z: number) => {
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color }));
      mesh.position.set(x, y, z);
      parent.add(mesh);
      return mesh;
    };
    const lights = player && params.lights !== false ? ctx.compositions.create({ width: 360, height: 500 }) : null;
    if (lights) {
      const panel = new THREE.Group();
      lights.scene.add(panel);
      rect(panel, 0xfff7cb, 50, 30, 16, 118, 0).rotation.z = -22 * RAD;
      rect(panel, 0xffefcc, 21, 31, -59, 92, 0).rotation.z = -17 * RAD;
      rect(panel, 0xffefcc, 21, 31, 80, 22, 0).rotation.z = -17 * RAD;
      // f40 四个胸灯的亮芯宽约 8 px，去掉与头灯共用的橙色外晕。
      rect(figure.scene, 0xe500cf, 24, 36, -168, -94.5, 661);
      rect(figure.scene, 0xe500cf, 24, 63, -120, -102, 661);
      rect(figure.scene, 0x21ffff, 24, 36, -72, -139.5, 661);
      rect(figure.scene, 0x21ffff, 24, 63, -25.5, -147, 661);
      lights.object.position.set(-94, 0, 660);
      lights.setEffects({ glow: 1.25, glowRadius: 26, shadow: 0.93, shadowColor: 0xff360b, shadowRadius: 53, shadowX: 0, shadowY: 0 });
      figure.scene.add(lights.object);
    }

    const id = str(params.item, EGG);
    const selected = await ctx.resources.item(id, { optional: true });
    const handle = selected ?? await ctx.resources.item('minecraft:ender_eye');
    const item = handle.single({ view: 'gui' });
    // 新版蛋前视轮廓占格宽 14/16，高 16/16。保留用户物件本身的长宽比。
    item.scale.set(selected && id === EGG ? 324 * 16 / 14 : 351, 351, 351);
    const egg = ctx.compositions.create({ width: 580, height: 580 });
    egg.scene.add(item);
    const purple = selected && id === EGG ? { tint: .52, tintColor: 0xff12ff, contrast: .035 } : {};
    egg.setEffects({ ...purple, shadow, shadowX: 0, shadowY: 0, shadowRadius: 45 });
    egg.object.scale.setScalar(k);
    scene.add(egg.object);

    // 感叹号的白芯为 16×81，点为 16×16，二者之间留一格黑隔。
    const marks = ctx.compositions.create({ width: 256, height: 256 });
    const cluster = new THREE.Group();
    marks.scene.add(cluster);
    for (let i = -1; i <= 1; i++) {
      const x = 41.5 * i;
      rect(cluster, 0x000000, 32, 130, x, 0, 0);
      rect(cluster, 0xffffff, 16, 81, x, 16.5, 1);
      rect(cluster, 0xffffff, 16, 16, x, -49, 1);
    }
    marks.object.scale.setScalar(k);
    scene.add(marks.object);
    if (typeof params.sound === 'string') {
      const gain = num(params.volume, 0.4);
      ctx.audio.cue(params.sound, appearAt(win), { gain });
      ctx.audio.cue(params.sound, switchAt(win), { gain });
    }

    return {
      duration: win.duration,
      cutTime: null,
      update(t: number) {
        const p = poseAt(t, win);
        figure.object.visible = p.phase === 'figure' && !!player;
        egg.object.visible = p.phase === 'egg';
        marks.object.visible = p.markOpacity > 0;
        // 按画幅底边起步，到达头顶停点时同一组坐标适用于横竖方屏。
        const entry = Math.max(0, (p.headTop - 87) / (345 - 87));
        const correction = (stage.height / 2 - 540 * k) * entry;
        figure.object.position.set((p.figureX - 320) * 3 * k, ((180 - p.headTop) * 3 - 277.5) * k - correction, 0);
        egg.object.position.set((p.eggX - 320) * 3 * k, (180 - p.eggY) * 3 * k, 0);
        item.rotation.z = -p.eggTilt * RAD;
        egg.setOpacity(p.opacity);
        marks.object.position.set((p.markX - 960) * k, (540 - p.markY) * k, 1);
        cluster.rotation.z = -p.markTilt * RAD;
        marks.setOpacity(p.markOpacity);
        marks.setEffects({ blur: p.markBlur, shadow, shadowX: 0, shadowY: 0, shadowRadius: 21 });
      },
      dispose() {
        body?.dispose();
        lights?.dispose();
        figure.dispose();
        egg.dispose();
        marks.dispose();
      },
    };
  },
};

export default template;
