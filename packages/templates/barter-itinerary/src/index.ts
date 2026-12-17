import type { TemplateModule } from '@allay/template-sdk';
import { createGui, num, rgbOf, str } from '../../_lib/src/gui-kit';
import { refDurations, refFrameAt, timeAtRef } from '../../_lib/src/ref-track';
import { overlayWindows } from '../../_lib/src/timing';
import { CUES, SEG, pose } from './layout';
import { ribbon } from './ribbon';
import { materialCopies } from '../../_lib/src/material-copies';

type Material = Parameters<Parameters<typeof materialCopies>[2]>[0];

// 第 160 帧按不透明色块测量，绿通道亮面接近饱和，暗边仍应保留。只处理实例副本。
function emeraldLight(material: Material) {
  const key = material.customProgramCacheKey();
  const before = material.onBeforeCompile.bind(material);
  material.onBeforeCompile = (...[shader, renderer]: Parameters<Material['onBeforeCompile']>) => {
    before(shader, renderer);
    shader.fragmentShader = shader.fragmentShader.replace('#include <color_fragment>', /* glsl */ `
      #include <color_fragment>
      vec4 gem = sRGBTransferOETF(diffuseColor);
      float green = max(0., gem.g - gem.r);
      gem.rb += vec2(.074, .014) * green;
      gem.g += min(min(.143 * gem.g, .24 * green), .11);
      diffuseColor.rgb = sRGBTransferEOTF(min(gem, vec4(1.))).rgb;
    `);
  };
  material.customProgramCacheKey = () => `${key}|barter-emerald`;
}

const template: TemplateModule = {
  async setup(ctx) {
    const { params: p, stage } = ctx;
    const d = refDurations(SEG);
    const win = overlayWindows(stage.fps, num(p.inDuration, d.inDuration), num(p.hold, d.hold), num(p.outDuration, d.outDuration));
    const unit = Math.min(stage.width / 640, stage.height / 360);
    const gui = createGui(ctx, 1);
    gui.root.scale.setScalar(unit);
    const extra = Math.max(0, stage.height / (2 * unit) - 180);
    const path = ribbon(ctx, gui, rgbOf(p.line, '#FFFFFF'));
    function cue(frame: number, key: string, volume: string) {
      const id = p[key];
      if (typeof id === 'string') ctx.audio.cue(id, timeAtRef(frame, win, SEG), { gain: num(p[volume], .3) });
    }
    cue(CUES[0], 'sound', 'volume');
    cue(CUES[1], 'markSound', 'markVolume');
    cue(CUES[2], 'lastSound', 'lastVolume');
    async function icon(key: string) {
      const item = await ctx.resources.item(str(p[key], ''), { optional: true });
      const obj = item?.single({ view: 'gui' }) ?? ctx.text.create({ text: '◆', size: .11, align: 'center' }).object;
      gui.put(obj, 0, 0, 6);
      obj.scale.setScalar(116);
      return obj;
    }
    const [first, last] = await Promise.all([icon('first'), icon('last')]);
    const light = p.first === 'minecraft:emerald' ? materialCopies(ctx.THREE, first, emeraldLight) : null;
    return {
      duration: win.duration,
      update(t) {
        const f = refFrameAt(t, win, SEG);
        gui.root.visible = t > win.in.start && t < win.out.end;
        const a = pose(f);
        // 竖幅只延伸靠近画外的行程，保留停留位置和白线的相对比例。
        const startY = a.start + extra * (Math.max(0, (a.start - 112) / 290) - Math.max(0, (64 - a.start) / 106));
        const endY = a.end + extra * Math.max(0, (a.end - 300) / (f < SEG.outStart ? 112 : 100));
        first.position.set(a.x, 180 - startY, 6);
        last.visible = f > 88 && f < 277;
        last.position.set(a.x, 180 - endY, 6);
        path.update(a.line, a.dx, a.dy + extra * a.dy / 224, a.arrow, a.opacity);
      },
      dispose() { light?.dispose(); path.dispose(); },
    };
  },
};
export default template;
