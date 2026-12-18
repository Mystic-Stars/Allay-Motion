// C197 物品背光片 allay.builtin.halo-backplate（docs/templates/halo-backplate.md）。
// 一块洋红色的圆片（上亮下暗的渐变、亮色的边）从一点长出来、冲过头再回到原大，物品（默认原版弩）跟着出现在圆片上；
// 停着给观众看；最后一起收成一点。节奏按参考片逐帧量（见 layout.ts）。
// 只用公开的模板接口：THREE 和所有辅助函数都从 ctx 拿，只从 template-sdk 做类型导入（04-templates.md 4.9）。
import type { SetupContext, TemplateInstance, TemplateModule } from '@allay/template-sdk';
import { num, rgbOf, str } from '../../_lib/src/gui-kit';
import { trackedItem } from '../../_lib/src/item-track';
import { overlayWindows } from '../../_lib/src/timing';
import { appearAt, DISC_DIAMETER, poseAt } from './layout';

/** 原版弩的贴图里长轴从左上斜到右下；参考片里弩头朝左、几乎横着（长轴偏离竖直 82°），所以左右翻过来，翻过来后长轴顺时针偏离竖直 45° */
const SPRITE_TILT = 45;
/** 长轴偏离竖直 82°、弩头朝左：翻过来以后再转半圈 */
const ITEM_TILT = -98;
/** 弩图标的主轴长约是边长的 1.3 倍；参考片里物品长约是圆片直径的 0.85 */
const SPRITE_LENGTH = 1.3;
const ITEM_TO_DISC = 0.85;
/** 边的粗细占直径的比例（参考片约 8 / 568） */
const RIM = 8 / 568;

const template: TemplateModule = {
  async setup(ctx: SetupContext): Promise<TemplateInstance> {
    const { THREE, stage, scene, params } = ctx;
    const win = overlayWindows(stage.fps, num(params.inDuration, 0.667), num(params.hold, 3.333), num(params.outDuration, 0.633));
    const overshoot = num(params.overshoot, 0.141);
    const k = (stage.height / 1080) * num(params.scale, 1);
    const radius = (DISC_DIAMETER / 2) * k;

    // 圆片：先画边（大一点的圆），再画上亮下暗的渐变（顶点颜色）
    const disc = new THREE.Group();
    scene.add(disc);
    const rimGeo = new THREE.CircleGeometry(1, 96);
    const rimMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(rgbOf(params.rimColor, '#E322E5')), transparent: true, depthWrite: false });
    const rim = new THREE.Mesh(rimGeo, rimMat);
    rim.position.z = -2;
    disc.add(rim);
    const fillGeo = new THREE.CircleGeometry(1 - RIM, 96);
    const top = new THREE.Color(rgbOf(params.topColor, '#87007F'));
    const bottom = new THREE.Color(rgbOf(params.bottomColor, '#3C0B3C'));
    const pos = fillGeo.getAttribute('position');
    const n = pos ? pos.count : 0;
    const colors = new Float32Array(n * 3);
    for (let i = 0; pos && i < n; i++) {
      const a = (pos.getY(i) / (1 - RIM) + 1) / 2;
      colors[i * 3] = bottom.r + (top.r - bottom.r) * a;
      colors[i * 3 + 1] = bottom.g + (top.g - bottom.g) * a;
      colors[i * 3 + 2] = bottom.b + (top.b - bottom.b) * a;
    }
    fillGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    const fillMat = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false });
    const fill = new THREE.Mesh(fillGeo, fillMat);
    fill.position.z = -1;
    disc.add(fill);

    const unit = (DISC_DIAMETER * ITEM_TO_DISC * k) / SPRITE_LENGTH;
    const handle = await ctx.resources.item(str(params.item, 'minecraft:crossbow'));
    const item = trackedItem(ctx, handle, { spriteTilt: SPRITE_TILT, unit, thickness: num(params.thickness, 3), shadow: 0, mirror: true });

    if (typeof params.sound === 'string') ctx.audio.cue(params.sound, appearAt(win), { gain: num(params.volume, 0.4) });

    return {
      duration: win.duration,
      cutTime: null,
      update(t: number) {
        const p = poseAt(t, win, overshoot);
        disc.visible = p.disc > 0;
        disc.scale.setScalar(Math.max(1e-4, radius * p.disc));
        item.update({ x: 0, y: 0, scale: p.item, tilt: ITEM_TILT, width: 1 });
      },
      dispose() {
        rimGeo.dispose();
        fillGeo.dispose();
        rimMat.dispose();
        fillMat.dispose();
        item.dispose();
      },
    };
  },
};

export default template;
