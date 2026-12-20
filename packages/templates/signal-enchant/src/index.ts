import type { TemplateModule } from '@allay/template-sdk';
import { enchant } from '../../_lib/src/controls/enchant';
import { bool, num } from '../../_lib/src/gui-kit';
import { recipeClock } from '../../_lib/src/recipe-grid';
import { bookProjection, SEG, signalAt, SOUNDS } from './layout';

// 输入、输出均为线性预乘色。用真实物品和符文当前帧的亮度分配散光，透明处只留投影。
const FINISH = `
uniform vec2 span;
uniform vec4 pose;
uniform vec3 optics;
vec4 post(vec2 uv) {
  float k=max(pose.z/142.,.001);
  vec2 p=((uv-.5)*span-pose.xy)/k;
  float endX=pose.w/k;
  float book=1.-smoothstep(58.,76.,p.x);
  float squash=mix(1.,optics.x,book);
  vec2 at=uv+vec2(0.,(1./squash-1.)*p.y*k/span.y);
  if(at.y<0.||at.y>1.)return vec4(0.);
  vec4 c=texture(sceneColor,at);
  float d=length(max(vec2(-p.x-46.,abs(p.y)-38.),vec2(0.)));
  float right=max(p.x-endX,0.);
  float shadow=.34*exp(-.5*(d*d+right*right)/(29.*29.));
  float flash=optics.y;
  float page=book*smoothstep(.6,.99,c.a);
  c.rgb+=page*vec3(.48,.10,.45)*flash;
  c.rgb+=page*c.rgb*vec3(.45,.36,.45)*optics.z;
  float letter=(1.-book)*smoothstep(.06,.65,c.r);
  c.rgb+=letter*vec3(.14,.068,.14)*optics.z;
  c.rgb=min(c.rgb,vec3(c.a));
  c.a+=(1.-c.a)*shadow;
  return c;
}`;

const template: TemplateModule = {
  async setup(ctx) {
    const { stage, params, THREE } = ctx;
    const shift = num(params.shift, 7);
    const clock = recipeClock(ctx, SEG);
    const scene = await enchant(ctx, { seg: SEG, sounds: SOUNDS, level: null, pose: (f) => signalAt(f, shift) });
    const fit = Math.min(3 * num(params.scale, 1), stage.width * .9 / 420);
    const book = params.item === 'minecraft:enchanted_book';
    const glow = bool(params.glint, true);
    const pose = new THREE.Vector4();
    const optics = new THREE.Vector3();
    const finish = ctx.post(FINISH, {
      span: { value: new THREE.Vector2(stage.width / fit, stage.height / fit) },
      pose: { value: pose }, optics: { value: optics },
    });
    return {
      ...scene,
      update(t) {
        scene.update(t);
        const { f, frame, visible } = clock.sample(t);
        const p = signalAt(f, shift);
        finish.enabled = visible && p.width > 0 && frame < 119.5;
        pose.set(p.x - 320, 180 - p.y, p.width, frame + 1e-6 >= 14 ? p.right - p.x : p.width * .34);
        optics.set(book ? bookProjection(f) : 1, glow ? p.pulse : 0, glow ? 1 : 0);
      },
    };
  },
};
export default template;
