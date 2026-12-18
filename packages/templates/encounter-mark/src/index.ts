// C222 遭遇记分牌（docs/templates/encounter-mark.md）
import type { TemplateModule } from '@allay/template-sdk';
import { recipeClock } from '../../_lib/src/recipe-grid';
import { CUES, SEG, pose } from './layout';
import { createGui, num, str } from '../../_lib/src/gui-kit';
// 烟团中心、格距、每帧横移和上浮、寿命（帧）。
const PUFFS = [
  [318, 197, 5, .32, 1.2, 26], [288, 159, 5, -.73, 1.25, 19], [339, 224, 4, .46, 1.7, 21],
  [303, 182, 3, .71, 1.4, 23], [270, 124, 3, -.84, 1.8, 19], [318, 207, 6, -.46, 1.8, 28],
  [340, 125, 10, .2, 1.1, 44], [320, 139, 7, -.4, 1.9, 41], [281, 116, 4, -.65, 2.1, 36], [254, 148, 5, .35, 1.5, 31], [302, 251, 11, -.64, 1.1, 31], [327, 218, 5, .16, 1.7, 43], [375, 218, 3, .22, 1.2, 22], [305, 171, 4, -.9, 2.2, 42], [334, 235, 4, .8, 1.3, 36], [324, 211, 3, -.18, 1.2, 44], [295, 173, 3, .54, 1.4, 27], [326, 120, 6, .53, 2.7, 37]] as const;
const BITS = [[0, 0], [-1, 0], [0, -1], [1, 0], [0, 1], [1, -1], [-1, 1], [-2, 1], [1, 2], [2, -2], [-2, -1], [2, 0]] as const;
const template: TemplateModule = {
  async setup(ctx) {
    const {
      stage,
      params,
      THREE
    } = ctx;
    const clock = recipeClock(ctx, SEG);
    CUES.forEach((at, i) => clock.cue(at, i === 0 ? 'sound' : `sound${i + 1}`));
    const fit = Math.min(stage.width / 640, stage.height / 360) * num(params.scale, 1);
    const gui = createGui(ctx, 1);
    const own: {
      dispose(): void;
    }[] = [];
    gui.root.scale.setScalar(fit);
    const mob = await ctx.resources.entity(str(params.mob, ''), {
      optional: true
    });
    const body = new THREE.Group();
    const avatar = mob?.object ?? ctx.text.create({
      text: '?',
      size: .12,
      align: 'center'
    }).object;
    mob?.setPose({
      yaw: 44
    });
    body.rotation.x = .52;
    body.add(avatar);
    // 在接入有画幅缩放的父节点前，先把模型像素换成格。
    body.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(body);
    const centre = box.getCenter(new THREE.Vector3());
    const height = Math.max(.01, box.getSize(new THREE.Vector3()).y);
    gui.root.add(body);
    const handle = await ctx.resources.item(str(params.item, ''), {
      optional: true
    });
    const icon = handle?.single({
      view: 'model',
      glint: params.glint === true
    }) ?? ctx.text.create({
      text: '*',
      size: .08,
      align: 'center'
    }).object;
    gui.put(icon, 0, 0, 205);
    icon.scale.setScalar(142);
    const clouds = gui.quads(PUFFS.length * BITS.length, null, 310);
    clouds.object.renderOrder = 220;
    own.push(clouds);
    const ink = str(params.cloud, '#E3DFE2');
    return {
      duration: clock.duration,
      cutTime: null,
      update(t) {
        const {
          f,
          visible
        } = clock.sample(t);
        const p = pose(f);
        gui.root.visible = visible;
        const k = p.height * 1.048 / height;
        body.visible = k > 0;
        body.scale.setScalar(k);
        body.position.set(-centre.x * k, -centre.y * k, 0);
        mob?.setPose({
          yaw: 44,
          hurt: p.hurt,
          controls: {
            age: 0
          }
        });
        icon.visible = f >= 46 && f < 93;
        icon.position.set(p.x - 320, 180 - p.y, 205);
        icon.rotation.z = p.spin * Math.PI / 180;
        clouds.object.visible = params.smoke === true && p.smoke > 0;
        const age = Math.max(0, f - 58);
        for (const [i, [x, y, size, dx, dy, life]] of PUFFS.entries()) {
          for (const [j, [u, v]] of BITS.entries()) {
            const idx = i * BITS.length + j;
            if (age > life || j > life - age + 1) {
              clouds.hide(idx);
              continue;
            }
            const cell = size * (1 - .24 * age / life);
            const radius = cell * (1.15 + age * .017);
            clouds.rect(idx, x - 320 + dx * age + u * radius, y - 180 - dy * age + v * radius, cell, cell);
            clouds.color(idx, ink, p.smoke);
          }
        }
        clouds.commit();
      },
      dispose() {
        for (const part of own) part.dispose();
      }
    };
  }
};
export default template;
