// C313 参考片 55。面板固定，换位不改变外框或单位的位置。
import type { SetupContext, TemplateInstance, TemplateModule } from '@allay/template-sdk';
import { countLabel } from '../../_lib/src/count-label';
import { frameTime } from '../../_lib/src/digit-slots';
import { alphaOf, fontOf, num, rgbOf, str } from '../../_lib/src/gui-kit';
import { refFrameAt, timeAtRef } from '../../_lib/src/ref-track';
import { overlayWindows } from '../../_lib/src/timing';
import { opacityAt, SEG, tickAt, TICKS } from './layout';

const template: TemplateModule = {
  async setup(ctx: SetupContext): Promise<TemplateInstance> {
    const { THREE, params, scene, stage } = ctx;
    const win = overlayWindows(stage.fps, num(params.inDuration, 0.25), num(params.hold, 1.88333333), num(params.outDuration, 0.31666667));
    const from = num(params.start, 0);
    const to = num(params.end, 100);
    const align = params.align === 'left' || params.align === 'right' ? params.align : 'center';
    const color = rgbOf(params.digitColor, '#FFFFFF');
    const places = String(Math.max(from, to)).length;
    const digits = countLabel(ctx, places, { ...fontOf(params.digitFont), shadow: false }, 25, color);
    const shade = countLabel(ctx, places, { ...fontOf(params.digitFont), shadow: false }, 25, '#111111');
    const text = str(params.unit, '');
    const unit = text ? ctx.text.create({ text, size: 15, color, align: 'left', font: fontOf(params.unitFont) }) : null;
    const extra = unit ? unit.width + 20 : 0;
    const w = Math.max(495, digits.width + 45) + extra;
    const h = Math.max(231, unit ? unit.height + 32 : 0);
    const root = new THREE.Group();
    const fit = Math.min(num(params.scale, 1), (stage.width - 60) / w, (stage.height - 60) / h);
    root.scale.setScalar(fit);
    root.position.set(3 * fit, 0, 0);
    scene.add(root);
    const geometry = new THREE.PlaneGeometry(w, h);
    const material = new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, color: new THREE.Color(rgbOf(params.panelColor, '#000000')) });
    material.opacity = alphaOf(params.panelColor ?? '#000000A3');
    // 原片整组淡入淡出。若字、阴影、底板各自衰减，底板会透过白字，亮底上出现灰闪。
    const fade = { value: 1 };
    const composite = ctx.post(`
      uniform float groupOpacity;
      vec4 post(vec2 uv) { return texture(sceneColor, uv) * groupOpacity; }
    `, { groupOpacity: fade });
    root.add(new THREE.Mesh(geometry, material));
    digits.group.position.set(14 - extra / 2, -11, 2);
    shade.group.position.set(20 - extra / 2, -18, 1);
    root.add(shade.group);
    root.add(digits.group);
    if (unit) {
      unit.object.position.set((digits.width - extra) / 2 + 30, 0, 2);
      root.add(unit.object);
    }
    if (from !== to && typeof params.sound === 'string') {
      let previous = from;
      for (const f of TICKS) {
        const value = tickAt(f, from, to);
        if (value !== previous) ctx.audio.cue(params.sound, timeAtRef(f, win, SEG), { gain: num(params.volume, 0.3) });
        previous = value;
      }
    }
    return {
      duration: win.duration,
      cutTime: null,
      update(t: number) {
        // 首帧的正向子帧也必须全透明。用输出时间留半帧，避免拉长进入时提前露字。
        const opacity = opacityAt(refFrameAt(t, win, SEG)) * Math.max(0, Math.min(1, 2 * t * stage.fps - 1));
        root.visible = opacity > 0;
        fade.value = opacity;
        composite.enabled = opacity > 0 && opacity < 1;
        if (!root.visible) return;
        const value = tickAt(refFrameAt(frameTime(t, stage.fps), win, SEG), from, to);
        digits.show(value, 1, align);
        shade.show(value, 1, align);
      },
      dispose() {
        geometry.dispose();
        material.dispose();
      },
    };
  },
};
export default template;
