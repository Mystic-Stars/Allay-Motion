import type { TemplateModule } from '@allay/template-sdk';
import { fontOf, num, str } from '../../_lib/src/gui-kit';
import { refDurations, refFrameAt, timeAtRef } from '../../_lib/src/ref-track';
import { overlayWindows } from '../../_lib/src/timing';
import { beatAt, dotAt, finishAt, SEG } from './layout';

const vertexShader = `varying vec2 p;
  void main(){ p=position.xy;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`;
const fire = `varying vec2 p;
  uniform float frame, opacity, kind, dots;
  uniform sampler2D mask;
  uniform vec2 size;
  float noise(vec2 v){return mod((v.x+67.)*(v.y+91.)*31.+v.x*19.+v.y*7.,251.)/251.;}
  void main(){
    vec2 uv=p/size+0.5;
    float a=texture2D(mask,uv).r;
    if(dots>0.5 && max(abs(fract(uv.x*15.)-0.5),abs(fract(uv.y*9.)-0.5))>0.455) discard;
    if(a<0.001) discard;
    vec2 q=floor(vec2(p.x,p.y-frame*1.85)/7.);
    float ember=noise(q)+0.45*noise(floor(q/2.));
    vec3 low=kind<0.5?vec3(1.,0.18,0.):kind<1.5?vec3(0.38,0.,0.91):kind<2.5?vec3(1.,0.1,0.84):vec3(0.05,0.96,0.001);
    vec3 high=kind<0.5?vec3(1.,0.6,0.):kind<1.5?vec3(0.,0.79,1.):kind<2.5?vec3(0.26,0.,0.78):vec3(0.96,1.,0.08);
    vec3 c=mix(low,high,uv.y*uv.y*(kind>2.5?smoothstep(246.,282.,frame):1.));
    float hot=smoothstep(0.63,1.13,ember-uv.y*0.81);
    if(kind>1.5 && kind<2.5 && dots<0.5) hot=max(hot,0.65*(1.-smoothstep(0.,0.51,uv.y)));
    c=mix(c,kind<0.5?vec3(1.,1.,0.04):kind<1.5?vec3(0.78,0.02,0.91):kind<2.5?vec3(1.):vec3(0.67,1.,0.02),hot);
    gl_FragColor=vec4(c,a*opacity);
    #include <colorspace_fragment>
  }`;
const burst = `varying vec2 p;
  uniform float frame, radius, fade;
  uniform vec3 star;
  void main(){
    vec3 c=vec3(0.4,1.,0.04);
    float a=0.;
    if(frame<280.){
      float i=floor((p.x+169.)/39.);
      float x=i*39.-155.+sin(i*14.)*13.;
      float y=mod(frame*(9.+mod(i,4.))+i*146.,520.)-260.;
      if(i>=0. && i<9. && abs(p.x-x)<3. && abs(p.y-y)<38.) a=0.62*smoothstep(232.,242.,frame)*(1.-smoothstep(250.,280.,frame));
    }else if(radius>0.){
      float angle=radians(star.x);
      vec2 v=abs(mat2(cos(angle),sin(angle),-sin(angle),cos(angle))*p);
      float r=length(v);
      float ring=max(star.z-r,r-radius);
      float ray=(v.x*v.y-0.5*star.y*star.y)/max(1.,r);
      float d=frame<300.?r-radius:max(ray,r-radius*1.3);
      float arc=smoothstep(-0.4,0.65,dot(p,vec2(0.83,0.56))/max(1.,r));
      float arcFade=smoothstep(321.,325.,frame);
      float ringLight=(1.-smoothstep(-2.,17.,ring))*mix(1.,0.68*arc,arcFade);
      float edge=1.-smoothstep(-3.,5.,d);
      if(frame>=300.) edge=max(edge,(1.-arcFade)*(1.-smoothstep(-2.,4.,ring)));
      float glow=exp(-max(d,0.)/17.);
      a=max(edge,max(glow*0.82,ringLight));
      c=mix(vec3(1.,0.19,0.008),vec3(1.,0.96,0.26),edge);
      a=max(a,0.36*fade*smoothstep(298.,305.,frame));
      a*=smoothstep(0.,0.12,fade);
    }
    gl_FragColor=vec4(c,a);
    #include <colorspace_fragment>
  }`;

const template: TemplateModule = {
  async setup(ctx) {
    const { params, THREE, scene, stage } = ctx;
    const d = refDurations(SEG);
    const win = overlayWindows(stage.fps, num(params.inDuration, d.inDuration), num(params.hold, d.hold), num(params.outDuration, d.outDuration));
    const start = num(params.start, 3), descending = params.descending === true;
    const text = str(params.finish, '');
    const custom = text && text !== 'GO' ? ctx.text.rasterize({ text, size: 8, font: { ...fontOf(params.font), bold: true }, align: 'center' }) : null;
    const frame = { value: 0 }, radius = { value: 0 }, fade = { value: 0 };
    const fit = Math.min(stage.height / 360, stage.width / 310);
    const word = (w: number, h: number, width: number, height: number, dots: boolean) => {
      const data = new Uint8Array(w * h * 4);
      const map = new THREE.DataTexture(data, w, h, THREE.RGBAFormat);
      map.magFilter = map.minFilter = THREE.NearestFilter;
      const opacity = { value: 0 }, kind = { value: 3 };
      const geometry = new THREE.PlaneGeometry(width, height);
      const material = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, vertexShader, fragmentShader: fire,
        uniforms: { frame, opacity, kind, dots: { value: Number(dots) }, mask: { value: map }, size: { value: new THREE.Vector2(width, height) } } });
      const mesh = new THREE.Mesh(geometry, material);
      scene.add(mesh);
      return {
        mesh, opacity, kind,
        paint(get: (x: number, y: number) => number) {
          for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) data[((h - y - 1) * w + x) * 4] = Math.round(get(x, y) * 255);
          map.needsUpdate = true;
        },
        dispose() { geometry.dispose(); material.dispose(); map.dispose(); },
      };
    };
    const cell = descending ? num(params.dotSize, 8) * 1.5 : 14.8;
    const number = word(15, 9, 15 * cell, 9 * cell, descending);
    const w = Math.max(1, custom?.width ?? 17), h = Math.max(1, custom?.height ?? 9);
    const end = word(w, h, 133 * w / h, 133, false);
    // 默认结束词使用原创方块字，用户输入的其他文字经 SDK 字体排版。
    const g = [127, 255, 224, 224, 231, 227, 227, 255, 127];
    const o = [126, 255, 231, 231, 231, 231, 231, 255, 126];
    end.paint((x, y) => custom ? Number(Boolean(custom.data[y * w + x])) : x === 8 ? 0 : ((x < 8 ? g : o)[y]! >> (7 - x % 9)) & 1);
    const endScale = Math.min(fit * num(params.scale, 1), stage.width * 0.9 * h / (133 * w), stage.height / 165);
    const unit = stage.height / 360;
    const geometry = new THREE.PlaneGeometry(stage.width / unit, 360);
    const star = { value: new THREE.Vector3() };
    const material = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, vertexShader, fragmentShader: burst, uniforms: { frame, radius, fade, star } });
    const flash = new THREE.Mesh(geometry, material);
    flash.position.z = 3;
    scene.add(flash);
    if (typeof params.sound === 'string') {
      const beats = start === 3 ? (descending ? [1, 81, 156, 241] : [12, 93, 172, 240, 244]) : [...Array.from({ length: start }, (_, i) => i * 235 / start), 241];
      if (params.flash !== false) beats.push(286);
      for (const f of beats) ctx.audio.cue(params.sound, timeAtRef(Math.max(1, f), win, SEG), { gain: num(params.volume, 0.3) });
    }
    return {
      duration: win.duration, cutTime: null,
      update(t) {
        const f = refFrameAt(t, win, SEG);
        const beat = beatAt(f, start, descending);
        const finish = finishAt(f);
        const visible = Math.min(t, win.duration - t) * stage.fps > 0.5;
        frame.value = f;
        number.mesh.visible = visible && beat.scale > 0;
        if (number.mesh.visible) {
          number.paint((x, y) => dotAt(beat, x, y));
          number.kind.value = beat.index % 3;
          number.opacity.value = beat.alpha;
          number.mesh.position.set(-7 * fit, -2 * fit, 1);
          number.mesh.scale.setScalar(beat.scale * Math.min(fit * num(params.scale, 1), stage.width * 0.9 / (cell * 15), stage.height / (cell * 11)));
        }
        end.mesh.visible = visible && !!text && finish.alpha > 0;
        end.mesh.scale.setScalar(endScale);
        end.mesh.position.set(finish.x * fit, finish.y * fit, 2);
        end.opacity.value = finish.alpha;
        flash.visible = visible && f >= 232 && f < 328 && (f < 280 || params.flash !== false);
        const expansion = Math.max(stage.width / unit / 640, 1);
        radius.value = finish.radius * expansion;
        star.value.set(finish.angle, finish.core * expansion, finish.inner * expansion);
        fade.value = finish.fade;
        flash.scale.setScalar(unit);
      },
      dispose() { number.dispose(); end.dispose(); geometry.dispose(); material.dispose(); },
    };
  },
};
export default template;
