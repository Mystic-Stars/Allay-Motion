// C207 物件挂牌 allay.builtin.inventory-nameplate（docs/templates/inventory-nameplate.md）。
// 一座结构（默认远古城市的一座废塔，等轴正交视角）带着头顶的名牌（游戏里实体名字那种：半透明黑底、白字）一起从一点长出来，
// 冲过头再回到原大；停着；最后一起收成一点。没有结构时画一件物品。节奏按参考片逐帧量（见 layout.ts）。
// 只用公开的模板接口：THREE 和所有辅助函数都从 ctx 拿，只从 template-sdk 做类型导入（04-templates.md 4.9）。
import type { SetupContext, TemplateInstance, TemplateModule } from '@allay/template-sdk';
import { fontOf, num, str } from '../../_lib/src/gui-kit';
import { isoStructure } from '../../_lib/src/iso-structure';
import { overlayWindows } from '../../_lib/src/timing';
import { appearAt, GROUP_CENTER, scaleAt, STRUCTURE_HEIGHT, STRUCTURE_OFFSET, TAG_FONT_PX, TAG_OFFSET } from './layout';

const template: TemplateModule = {
  async setup(ctx: SetupContext): Promise<TemplateInstance> {
    const { THREE, stage, params } = ctx;
    const win = overlayWindows(stage.fps, num(params.inDuration, 0.242), num(params.hold, 1.333), num(params.outDuration, 0.367));
    const overshoot = num(params.overshoot, 0.084);
    const k = (stage.height / 1080) * num(params.scale, 1);

    const iso = await isoStructure(ctx, {
      structure: str(params.structure, ''),
      fallbackItem: str(params.item, 'minecraft:lodestone'),
      azimuth: num(params.azimuth, 45),
      elevation: num(params.elevation, 30),
    });
    // 结构的投影高按参考片定，名牌和结构一起缩放（都挂在 group 下，group 的原点是整体中心）
    iso.setUnit((STRUCTURE_HEIGHT * k) / iso.height);
    const group = new THREE.Group();
    ctx.scene.add(group);
    ctx.scene.remove(iso.pivot);
    group.add(iso.pivot);
    iso.place(STRUCTURE_OFFSET[0] * k, STRUCTURE_OFFSET[1] * k);

    // 名牌：正对镜头；文字是游戏字体白字，底是 25% 不透明的黑（游戏里实体名字的样子），左右各多一个字体像素
    const tag = new THREE.Group();
    group.add(tag);
    const label = str(params.label, '');
    const text = ctx.text.create({ text: label, size: TAG_FONT_PX * k, color: '#FFFFFF', align: 'center', font: fontOf(params.font) });
    const plane = new THREE.PlaneGeometry(1, 1);
    const bgMat = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: num(params.tagOpacity, 0.25), depthWrite: false });
    const bg = new THREE.Mesh(plane, bgMat);
    bg.scale.set(text.width + 2 * TAG_FONT_PX * k, text.height + 2 * TAG_FONT_PX * k, 1);
    bg.position.z = -0.5;
    tag.add(bg, text.object);
    tag.visible = label.length > 0;
    iso.faceCamera(tag);
    tag.position.copy(iso.toWorld(TAG_OFFSET[0] * k, TAG_OFFSET[1] * k));
    const groupPos = iso.toWorld(GROUP_CENTER[0] * k, GROUP_CENTER[1] * k);

    if (typeof params.sound === 'string') ctx.audio.cue(params.sound, appearAt(win), { gain: num(params.volume, 0.4) });

    return {
      duration: win.duration,
      cutTime: null,
      update(t: number) {
        const s = scaleAt(t, win, overshoot);
        group.visible = s > 0;
        if (s <= 0) return;
        group.scale.setScalar(s);
        group.position.copy(groupPos);
      },
      dispose() {
        plane.dispose();
        bgMat.dispose();
        iso.dispose();
      },
    };
  },
};

export default template;
