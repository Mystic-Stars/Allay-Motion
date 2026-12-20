// C334 波列拾物。投影采样当前帧的物品轮廓，物品换成其他资源时一起变化。
import type { TemplateModule } from '@allay/template-sdk';
import { num, str } from '../../_lib/src/gui-kit';
import { multiPoseAt } from '../../_lib/src/multi-item';
import { refDurations, timeAtRef } from '../../_lib/src/ref-track';
import { overlayWindows } from '../../_lib/src/timing';
import { HEIGHT_RATIO, SEG, TRACKS, UNIT_RATIO } from './layout';

const SHADOW = /* glsl */ `
  uniform vec2 stepUV, center;
  uniform float strength;
  vec4 post(vec2 uv) {
    vec4 src=texture(sceneColor,uv);
    vec2 q=(uv-center)/stepUV;
    if(src.a>=1. || max(abs(q.x),abs(q.y))>23.) return src;
    float sum=0.;
    for(int y=-3;y<=3;y++) for(int x=-3;x<=3;x++){
      vec2 offset=vec2(float(x),float(y));
      vec2 sampleUV=uv+offset*stepUV;
      if(all(greaterThanEqual(sampleUV,vec2(0.))) && all(lessThanEqual(sampleUV,vec2(1.))))
        sum+=exp(-.25*dot(offset,offset))*texture(sceneColor,sampleUV).a;
    }
    src.a+=(1.-src.a)*strength*sum/12.279;
    return src;
  }
`;

const template: TemplateModule = {
  async setup(ctx) {
    const { stage, params, THREE } = ctx;
    const d = refDurations(SEG);
    const win = overlayWindows(stage.fps, num(params.inDuration, d.inDuration), num(params.hold, d.hold), num(params.outDuration, d.outDuration));
    const id = str(params.item1, 'minecraft:crossbow').trim();
    const root = new THREE.Group();
    const unit = Math.min(stage.height, stage.width) * UNIT_RATIO * num(params.scale, 1);
    const strength = num(params.shadow, 0.3);
    const stepUV = new THREE.Vector2();
    const center = new THREE.Vector2();
    const shadow = strength > 0 && id ? ctx.post(SHADOW, { stepUV: { value: stepUV }, center: { value: center }, strength: { value: strength } }) : null;
    if (id) {
      const handle = await ctx.resources.item(id);
      const item = handle.single();
      item.rotation.y = Math.PI / 30;
      item.scale.z = num(params.thickness, 3);
      root.add(item);
      ctx.scene.add(root);
      if (typeof params.sound === 'string') ctx.audio.cue(params.sound, timeAtRef(5, win, SEG), { gain: num(params.volume, 0.4) });
    }
    return {
      duration: win.duration, cutTime: null,
      update(t) {
        const p = multiPoseAt(TRACKS, 0, t, win, SEG, Math.min(stage.height, stage.width));
        root.visible = p.scale > 0;
        if (shadow) shadow.enabled = root.visible;
        if (!root.visible) return;
        const side = unit * p.scale;
        root.position.set(p.x, p.y, 0);
        root.rotation.z = -p.tilt * Math.PI / 180;
        root.scale.set(side, side * HEIGHT_RATIO, side);
        center.set(0.5 + p.x / stage.width, 0.5 + p.y / stage.height);
        stepUV.set(side / (30 * stage.width), side / (30 * stage.height));
      },
      dispose() { ctx.scene.remove(root); },
    };
  },
};

export default template;
