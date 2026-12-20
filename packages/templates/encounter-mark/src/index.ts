// C222 遭遇记分牌（docs/templates/encounter-mark.md）
import type { TemplateModule } from '@allay/template-sdk';
import { recipeClock } from '../../_lib/src/recipe-grid';
import { CUES, SEG, pose, PUFFS, puffAt } from './layout';
import { createGui, num, str } from '../../_lib/src/gui-kit';
// 资源包缺少通用粒子时才使用这些离散方块。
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
    icon.scale.setScalar(133);
    const textures = [];
    if (params.smoke === true) {
      for (let k = 0; k < 8; k++) {
        const tex = await ctx.resources.texture(`minecraft:particle/generic_${k}`, { optional: true });
        if (!tex) break;
        textures.push(tex);
      }
    }
    const animated = textures.length === 8;
    const clouds = animated
      ? textures.map(texture => gui.quads(PUFFS.length, texture, 310))
      : [gui.quads(PUFFS.length * BITS.length, null, 310)];
    for (const layer of clouds) {
      layer.object.renderOrder = 220;
      own.push(layer);
    }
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
        const k = p.height * 1.031 / height;
        body.visible = k > 0;
        body.scale.setScalar(k);
        const drop = Math.max(0, Math.min(1, (f - 57) / 5));
        body.position.set(-centre.x * k + p.height * .005, -centre.y * k + p.height * .007 - 4 * drop, 0);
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
        const show = params.smoke === true && p.smoke > 0;
        for (const layer of clouds) layer.object.visible = show;
        if (!show) return;
        for (let i = 0; i < PUFFS.length; i++) {
          const puff = puffAt(f, i);
          const x = puff.x - 320, y = puff.y - 180;
          if (animated) {
            for (const [frame, layer] of clouds.entries()) {
              if (!puff.visible || frame !== puff.sprite) layer.hide(i);
              else {
                layer.rect(i, x - puff.width / 2, y - puff.width / 2, puff.width, puff.width);
                layer.color(i, ink, p.smoke);
              }
            }
          } else {
            const layer = clouds[0]!;
            const cell = puff.width / 6;
            for (const [j, [u, v]] of BITS.entries()) {
              const index = i * BITS.length + j;
              if (!puff.visible || j > puff.sprite * 1.6) layer.hide(index);
              else {
                layer.rect(index, x + (u - .5) * cell, y + (v - .5) * cell, cell, cell);
                layer.color(index, ink, p.smoke);
              }
            }
          }
        }
        for (const layer of clouds) layer.commit();
      },
      dispose() {
        for (const part of own) part.dispose();
      }
    };
  }
};
export default template;
