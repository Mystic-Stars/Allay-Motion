import type { SetupContext, TemplateModule } from '@allay/template-sdk';
import { num, str } from '../../_lib/src/gui-kit';
import { donations } from './donations';
import { drawing } from './drawing';
import { liveFeed } from './feed';
import { cursorPoint, layout, viewport } from './layout';
import { CARD_FRAMES, clamp, clock, cursorAt, funds, panelAt, streamAt } from './motion';
import { streamPage } from './page';

function cues(ctx: SetupContext, time: (frame: number) => number) {
  const { params } = ctx;
  function play(key: string, at: number, rate = 1) {
    const sound = str(params[key], '');
    const gain = clamp(num(params[key.replace(/Sound$/, 'Volume')], 0));
    if (sound && gain > 0) ctx.audio.cue(sound, time(at), { gain, rate });
  }
  play('zoomSound', 58);
  play('clickSound', 140);
  for (const [i, frame] of CARD_FRAMES.entries()) play('cardSound', frame, 0.88 + 0.09 * i);
  play('clickSound', 209, 1.16);
  const level = str(params.sound, '');
  const gain = clamp(num(params.volume, .4));
  if (level && gain > 0) ctx.audio.cue(level, time(funds(params).reached ? 240 : 208), { gain });
  play('zoomSound', 331, 1.2);
}

const template: TemplateModule = {
  async setup(ctx) {
    const { stage, params, THREE } = ctx;
    const l = layout(stage.width, stage.height, params);
    const timeline = clock(params, stage.fps);
    const chosen = Math.max(0, Math.min(3, Math.round(num(params.selected, 1)) - 1));
    const arc = ctx.ease.from(params.easing);
    const d = drawing(ctx);
    const root = d.group(ctx.scene, -stage.width / 2, -stage.height / 2);
    root.scale.setScalar(l.unit);
    root.visible = false;

    const [page, feed, panel] = await Promise.all([
      streamPage(d, root, l), liveFeed(d, root, l), donations(d, root, l, chosen),
    ]);
    const pointerAlpha = { value: 0 };
    const pointer = d.plane(root, 28, 35, POINTER, { pointerAlpha }, 48, 460);
    const blur = { value: 0 };
    const modal = { value: new THREE.Vector4() };
    const pointerPos = { value: new THREE.Vector4() };
    const post = ctx.post(DEFOCUS, { blur, modal, pointerPos, canvas: { value: new THREE.Vector2(l.w, l.h) },
      corner: { value: l.modal.scale * 17.65 } });
    cues(ctx, timeline.time);
    return {
      duration: timeline.duration, cutTime: null,
      update(t) {
        const { f, visible } = timeline.sample(t);
        root.visible = visible;
        const stream = streamAt(f);
        const view = viewport(l, stream.full, f > 282);
        page(f, view.page, stream);
        feed(f, view);
        const state = panelAt(f);
        const y = panel(f, state);
        const path = cursorAt(f);
        const target = cursorPoint(l, path, chosen, y, state.top, arc);
        const scale = path.scale * target.scale;
        pointerAlpha.value = path.opacity;
        pointer.visible = path.opacity > 0;
        pointer.scale.setScalar(scale);
        pointer.position.set(target.x + 11 * scale, -(target.y + 14.5 * scale), 460);
        pointerPos.value.set(pointer.position.x, -pointer.position.y, 14 * scale, 18 * scale);
        modal.value.set(l.modal.x, y, l.modal.width * l.modal.scale / 2, l.modal.height * l.modal.scale / 2);
        blur.value = state.blur;
        post.enabled = visible && state.blur > 0;
      },
      dispose() {
        ctx.scene.remove(root);
        d.dispose();
      },
    };
  },
};

export default template;

// 箭尖为局部原点。用同一条封闭折线计算白色主体、黑边及下方的小投影。
const POINTER = /* glsl */ `
  uniform float pointerAlpha;
  float arrow(vec2 q) {
    const vec2 points[7] = vec2[7](vec2(0.),vec2(18.,13.3),vec2(10.4,14.9),
      vec2(15.95,23.9),vec2(12.45,25.9),vec2(6.75,16.8),vec2(1.7,22.5));
    float d=1000.;
    float s=1.;
    for(int i=0;i<7;i++){
      vec2 a=points[i], b=points[(i+1)%7];
      vec2 v=b-a, w=q-a;
      vec2 nearest=w-v*clamp(dot(w,v)/dot(v,v),0.,1.);
      d=min(d,dot(nearest,nearest));
      if((a.y>q.y)!=(b.y>q.y) && q.x<a.x+v.x*w.y/v.y) s=-s;
    }
    return s*sqrt(d);
  }
  void main() {
    vec2 q=p-3.;
    float d=arrow(q);
    float shadow=.4*exp(-max(0.,arrow(q-vec2(.7,1.5)))*.72);
    gl_FragColor=vec4(vec3(ink(d)),max(ink(d-1.3),shadow)*pointerAlpha);
  }
`;

// 弹窗上方保持锐利。使用场景已合成的预乘颜色，按设计尺寸取样，避免把透明边缘染黑。
const DEFOCUS = /* glsl */ `
  uniform float blur,corner;
  uniform vec2 canvas;
  uniform vec4 modal,pointerPos;
  vec4 post(vec2 uv){
    vec2 p=vec2(uv.x,1.-uv.y)*canvas;
    vec2 q=abs(p-modal.xy)-modal.zw+corner;
    float distanceToPanel=length(max(q,0.))+min(max(q.x,q.y),0.)-corner;
    vec4 center=texture(sceneColor,uv);
    if(distanceToPanel<1.5 || all(lessThan(abs(p-pointerPos.xy),pointerPos.zw))) return center;
    vec2 stepUV=1.05*blur/canvas;
    vec4 sum=center*4.;
    for(int i=0;i<4;i++){
      float direction=1.5707963268*float(i);
      vec2 axis=vec2(cos(direction),sin(direction));
      sum+=2.*texture(sceneColor,uv+stepUV*axis);
      sum+=texture(sceneColor,uv+stepUV*(axis+vec2(-axis.y,axis.x)));
      sum+=.5*texture(sceneColor,uv+stepUV*axis*2.);
    }
    return sum/18.;
  }
`;
