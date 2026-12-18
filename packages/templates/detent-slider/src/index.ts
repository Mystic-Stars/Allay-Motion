import type { TemplateModule } from '@allay/template-sdk';
import { bool, fontOf, num, str } from '../../_lib/src/gui-kit';
import { refDurations, refFrameAt, timeAtRef } from '../../_lib/src/ref-track';
import { overlayWindows } from '../../_lib/src/timing';
import { detent, SEG, sliderAt } from './layout';

const vertexShader = `varying vec2 p;
  void main(){p=position.xy;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`;
const fragmentShader = `varying vec2 p;
  uniform sampler2D first, last;
  uniform vec2 firstSize, lastSize, stars;
  uniform float center, direction, frame, numbered;
  float glyph(vec2 q, vec2 size, sampler2D ink){
    vec2 uv=vec2(0.5+q.x/size.x,0.5-q.y/size.y);
    if(min(uv.x,uv.y)<0.||max(uv.x,uv.y)>=1.)return 0.;
    return texture2D(ink,uv).r;
  }
  float star(vec2 q,float a,float k){
    vec2 v=abs(mat2(cos(a),sin(a),-sin(a),cos(a))*q);
    return k*(1.-smoothstep(0.,1.,max(v.x*v.y/9.-k*2.,length(q)-20.*k)));
  }
  void main(){
    vec2 edge=abs(p)-vec2(203.5,45.5);
    if(max(edge.x,edge.y)>0.||edge.x+edge.y>-6.)discard;
    vec3 c=vec3(0.795,0.835,0.9);
    if(p.y<-39.)c=vec3(0.49,0.53,0.57);
    else if(p.y>40.||p.x<-198.)c=vec3(1.);
    vec2 q=p-vec2(center,0.);
    bool revealed=q.x*direction<0.;
    vec2 pos=p-vec2((revealed?-1.:1.)*direction*45.+6.,-1.);
    float a=0.;float shade=0.;
    if(numbered<0.5){
      if(revealed){a=glyph(pos,lastSize,last);shade=glyph(pos-vec2(3.,-3.),lastSize,last);}
      else{a=glyph(pos,firstSize,first);shade=glyph(pos-vec2(3.,-3.),firstSize,first);}
    }
    c=mix(c,vec3(0.46,0.49,0.53),shade);
    c=mix(c,vec3(0.02,0.024,0.028),a);
    vec2 d=abs(q)-vec2(43.,30.);
    float dist=max(max(d.x,d.y),d.x+d.y+6.);
    c*=1.-0.24*exp(-max(dist,0.)/5.);
    if(dist<0.){
      float light=clamp(0.48+cos(frame*0.047)*(q.x-q.y*0.66)/70.+0.12*sin(frame*0.1),0.,1.);
      c=mix(vec3(0.015,0.87,0.004),vec3(0.79,1.,0.01),light);
      if(q.y<-26.)c*=0.7;
      if(q.y>26.)c+=vec3(0.16);
      vec2 v=floor((q*vec2(direction,1.)+vec2(2.5))/5.);
      if((v.y==0.&&abs(v.x)<=4.)||(abs(v.y)<=3.&&abs(v.x+abs(v.y)-4.)<=0.5)||(abs(v.y)<=3.&&v.x+abs(v.y)==3.))c=vec3(1.);
    }
    float sparkle=max(star(q-vec2(24.*direction,16.),frame*0.1,stars.x),star(q+vec2(23.*direction,15.),-frame*0.08,stars.y));
    gl_FragColor=vec4(mix(c,vec3(1.),sparkle),1.);
    #include <colorspace_fragment>
  }`;

const template: TemplateModule = {
  async setup(ctx) {
    const { THREE, stage, params } = ctx;
    const d = refDurations(SEG);
    const win = overlayWindows(stage.fps, num(params.inDuration, d.inDuration), num(params.hold, d.hold), num(params.outDuration, d.outDuration));
    const steps = num(params.steps, 5);
    const from = detent(num(params.from, 0), steps), target = detent(num(params.target, 100), steps);
    const numbered = bool(params.readout, false);
    const separate = numbered || Math.abs(target.index - from.index) !== steps - 1;
    const direction = target.x < from.x ? -1 : 1;
    function mask(key: string, fontKey: string) {
      const text = str(params[key], '').trim();
      const bitmap = ctx.text.rasterize({ text: text || ' ', font: { ...fontOf(params[fontKey]), bold: true }, size: 4, cells: 2 });
      const w = Math.max(1, bitmap.width), h = Math.max(1, bitmap.height);
      const pixels = new Uint8Array(w * h);
      if (text) pixels.set(bitmap.data.map((v) => v * 255));
      const ink = new THREE.DataTexture(pixels, w, h, THREE.RedFormat);
      ink.needsUpdate = true;
      // 遮罩按半个字体像素一格返回，原片字高约 28 像素。长文案留在把手与边框之间。
      const k = Math.min(2, 236 / w, 36 / h);
      return { ink, size: new THREE.Vector2(w * k, h * k) };
    }
    const first = mask('label', 'font'), last = mask('result', 'resultFont');
    const center = { value: from.x }, frame = { value: 0 }, stars = { value: new THREE.Vector2() };
    const geometry = new THREE.PlaneGeometry(407, 91);
    const material = new THREE.ShaderMaterial({ vertexShader, fragmentShader, uniforms: {
      center, frame, stars, numbered: { value: Number(separate) }, direction: { value: direction },
      first: { value: first.ink }, last: { value: last.ink }, firstSize: { value: first.size }, lastSize: { value: last.size },
    } });
    const root = new THREE.Group();
    ctx.scene.add(root);
    root.add(new THREE.Mesh(geometry, material));
    // 中间档的把手会遮住水平文字。数值模式把标签移到轨道上方，刻度以同一个档位函数定位。
    if (separate) {
      const mark = new THREE.PlaneGeometry(3, 10);
      const ink = new THREE.MeshBasicMaterial({ color: 0xffffff });
      for (let i = 0; numbered && i < steps; i++) {
        const tick = new THREE.Mesh(mark, ink);
        tick.position.set(detent(i * 100 / (steps - 1), steps).x, -55, 1);
        root.add(tick);
      }
      const labels = [from, target].map(({ percent }, i) => {
        const key = i ? 'result' : 'label';
        const label = str(params[key], '').trim();
        const text = ctx.text.create({ text: numbered ? `${label} ${percent}%`.trim() : label || ' ', size: 3.8, align: 'center', font: { ...fontOf(params[i ? 'resultFont' : 'font']), shadow: true } });
        text.object.scale.setScalar(Math.min(1, 390 / Math.max(1, text.width)));
        text.object.position.set(0, 74, 1);
        root.add(text.object);
        return text;
      });
      return runtime((f) => {
        labels[0]!.object.visible = f < 71 - 1e-6;
        labels[1]!.object.visible = !labels[0]!.object.visible;
      }, () => { mark.dispose(); ink.dispose(); });
    }
    return runtime();

    function runtime(setLabel?: (f: number) => void, cleanup?: () => void) {
      const fit = Math.min(3 * num(params.scale, 1), stage.width * 0.88 / 407);
      for (const f of [10, 71, 177]) {
        const sound = params[f === 71 ? 'sound' : 'moveSound'];
        if (typeof sound === 'string') ctx.audio.cue(sound, timeAtRef(f, win, SEG), { gain: num(params[f === 71 ? 'volume' : 'moveVolume'], 0.3) });
      }
      return {
        duration: win.duration, cutTime: null,
        update(t: number) {
          const f = refFrameAt(t, win, SEG);
          const pose = sliderAt(f, from.x, target.x);
          frame.value = pose.shine;
          center.value = pose.x;
          stars.value.set(pose.flare, pose.glint);
          root.visible = Math.min(t, win.duration - t) * stage.fps > 0.5;
          root.scale.setScalar(fit * pose.scale);
          root.rotation.z = pose.angle;
          root.position.set(-fit * pose.scale, pose.lift * fit, 0);
          setLabel?.(refFrameAt(Math.round(t * stage.fps) / stage.fps, win, SEG));
        },
        dispose() { cleanup?.(); geometry.dispose(); material.dispose(); first.ink.dispose(); last.ink.dispose(); },
      };
    }
  },
};
export default template;
