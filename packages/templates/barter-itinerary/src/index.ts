import type { TemplateModule } from '@allay/template-sdk';
import { createGui, num, rgbOf, str } from '../../_lib/src/gui-kit';
import { refDurations, refFrameAt, timeAtRef } from '../../_lib/src/ref-track';
import { overlayWindows } from '../../_lib/src/timing';
import { CUES, SEG, iconCenters, iconVisibility, pose } from './layout';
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

// 只在末件原版图腾的材质副本上重映射金色明暗与绿眼，保留资源栈的纹理、轮廓和高光。
function roseTotem(material: Material) {
  const key = material.customProgramCacheKey();
  const before = material.onBeforeCompile.bind(material);
  material.onBeforeCompile = (shader, renderer) => {
    before(shader, renderer);
    shader.fragmentShader = shader.fragmentShader.replace('#include <color_fragment>', /* glsl */ `
      #include <color_fragment>
      vec3 tone = sRGBTransferOETF(diffuseColor).rgb;
      float gold = smoothstep(.018,.18,tone.r-tone.b);
      float eye = smoothstep(.08,.31,tone.g-tone.r);
      float lift = smoothstep(.74,1.,tone.r);
      vec3 rose = vec3(tone.r-.045+.022*lift,
        tone.g-.26-.12*smoothstep(.25,.73,tone.g)+.09*smoothstep(.85,1.,tone.g),
        tone.b+.17*(1.-smoothstep(.23,.54,tone.b)));
      vec3 lime = tone + vec3(.34-.18*tone.r,.075,-.24);
      tone = mix(mix(tone,rose,gold),lime,eye);
      diffuseColor.rgb = sRGBTransferEOTF(vec4(clamp(tone,0.,1.),1.)).rgb;
    `);
  };
  material.customProgramCacheKey = () => key + '|barter-rose';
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
    const gem = p.first === 'minecraft:emerald';
    const idol = p.last === 'minecraft:totem_of_undying';
    const light = gem ? materialCopies(ctx.THREE, first, emeraldLight) : null;
    const rose = idol && p.roseTotem === true ? materialCopies(ctx.THREE, last, roseTotem) : null;
    return {
      duration: win.duration,
      update(t) {
        const f = refFrameAt(t, win, SEG);
        const frame = refFrameAt(Math.round(t * stage.fps) / stage.fps, win, SEG);
        const visible = iconVisibility(frame);
        gui.root.visible = visible.first && Math.min(t, win.duration - t) * stage.fps > .5;
        const a = pose(f);
        const { start, end } = iconCenters(f, gem, idol);
        // 竖幅只延伸靠近画外的行程，保留停留位置和白线的相对比例。
        const startY = start + extra * (Math.max(0, (start - 112) / 290) - Math.max(0, (64 - start) / 106));
        const endY = end + extra * Math.max(0, (end - 300) / (f < SEG.outStart ? 112 : 100));
        first.position.set(a.x, 180 - startY, 6);
        last.visible = visible.last;
        last.position.set(a.x, 180 - endY, 6);
        path.update(frame < 35 - 1e-6 || frame >= 297 - 1e-6 ? 0 : a.line, a.dx, a.dy + extra * a.dy / 224,
          frame < 91 - 1e-6 || frame >= 262 - 1e-6 ? 0 : a.arrow, a.opacity);
      },
      dispose() { light?.dispose(); rose?.dispose(); path.dispose(); },
    };
  },
};
export default template;
