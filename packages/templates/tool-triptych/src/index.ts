// C329 三工具并展（docs/templates/tool-triptych.md）
import type { TemplateModule } from '@allay/template-sdk';
import { recipeClock } from '../../_lib/src/recipe-grid';
import { CUES, SEG, TOOL_FIT, pose, sweepAt, triptychDuration } from './layout';
import { createGui, num, str, fontOf } from '../../_lib/src/gui-kit';
import { recipePiece } from '../../_lib/src/recipe-grid';
import { displayLine } from './display';
import { shaderQuad } from '../../_lib/src/shader-kit';
// 展板着色与前景深度遮罩共用同一组局部坐标，消散时孔内只露出底色。
const dissolve = `
uniform vec3 cards[3];
uniform vec2 holes[3];
vec2 localCard(vec2 p,int i){
  vec3 card=cards[i];
  vec2 q=p-vec2(151.+167.*float(i),180.+card.x);
  return mat2(cos(card.y),sin(card.y),-sin(card.y),cos(card.y))*q;
}
bool opening(vec2 p,int i){
  if(holes[i].y<=0.)return false;
  // 横排间距约 36.4，隔行错半格。孔心固定在舞台上，半径从两侧向中线依次增大。
  vec2 cell=abs(mod(p-vec2(320.,125.5)+18.2,36.4)-18.2);
  float d=min(cell.x+cell.y,36.4-cell.x-cell.y);
  float edge=i==1?abs(p.x-320.)/72.:(abs(p.x-320.)-109.)/128.;
  float radius=mix(holes[i].x,holes[i].y,pow(clamp(edge,0.,1.),1.22));
  return d<radius;
}`;
const fragment = `
${dissolve}
varying vec2 vPos, vUv;
uniform float frame,fit;
uniform vec3 sky,mist,ink,tones[3];
uniform float radius,opacity;
void main(){
 vec2 p=vPos/fit*vec2(1.,-1.)+vec2(320.,180.);
 if(length(vec2(vUv.x,1.-vUv.y)*vec2(640.,360.)-vec2(318.8,179.))>=radius)discard;
 // 粉色背景的左右明暗并不对称，左侧青色反光在展板升起前就出现。
 float right=smoothstep(300.,495.,p.x);
 float drift=smoothstep(44.,90.,frame)-.28*smoothstep(110.,160.,frame);
 float swell=sin((frame-29.)*.054);
 float upper=1.-smoothstep(0.,55.,p.y);
 float flank=exp(-pow(abs(p.y-75.)/65.,2.));
 float satin=smoothstep(46.,212.,p.x);
 float left=.60+.22*satin+.33*upper+.13*drift+.19*(1.-flank);
 float arch=exp(-pow(abs(p.x-330.-swell*8.)/(75.+.18*p.y+50.*right),2.));
 float rose=clamp(1.28*arch+.022*drift*satin+.12*right+.036*right*swell+.04*upper*right,0.,1.);
 rose+=.115*right*smoothstep(531.,640.,p.x);
 float foot=smoothstep(129.+6.*right,189.+20.*right-5.*drift,p.y);
 vec3 pink=sky*vec3(.938,left,.995);
 vec3 c=mix(pink,vec3(.982),rose);
 c=mix(c,vec3(.982),pow(foot,1.74));
 vec2 streak=vec2((p.x-214.+.65*(p.y-149.))/61.,(p.y-149.)/50.);
 float gleam=1.-smoothstep(.18,1.39,length(streak));
 c=mix(c,mist,gleam*.86);
 float haze=exp(-pow(abs(p.x-382.)/74.,3.))*smoothstep(208.,255.,p.y);
 c=mix(c,mist,haze*(.84-.49*smoothstep(263.,335.,p.y)));
 if((abs(p.y-19.)<.55&&abs(p.x-320.)>53.&&abs(p.x-320.)<303.)||(abs(abs(p.x-320.)-303.)<.46&&p.y>19.&&p.y<250.))c=mix(c,ink,.34);
 if(abs(abs(p.x-320.)-303.)<5.5&&abs(p.y-19.)<2.)c=ink;
 for(int i=0;i<3;i++){
   vec2 q=localCard(p,i);
   if(abs(q.x)>71.5||q.y< -126.||q.y>142.-abs(q.x)*.76)continue;
   if(opening(p,i))continue;
   float t=clamp((q.y+127.)/259.,0.,1.);
   float rim=pow(abs(q.x)/71.5,2.4);
   float shade=exp(-abs(q.x-.44*q.y)*.046);
   float left=1.-smoothstep(-65.,55.,q.x);
   float l=pow(t,i==1?2.12:2.72);
   float power=i==1?2.34+.9*rim:i==0?1.36+left*(.85+rim*1.36):.84+.72*rim;
   vec3 top=i==1?vec3(.012,.012,.014):i==0?vec3(.019,.0007,.032):vec3(.024,.0003,.022);
   vec3 face=top*(1.-smoothstep(0.,.54,t))+.001+tones[i]*l*power*(1.-.57*shade);
   if(i==0){
     face+=vec3(.011,.001,.022)*rim;
     face+=vec3(.022,.018,.075)*rim*t*left;
   }else if(i==1){
     face+=vec3(.008,.077,.091)*t*rim;
     face+=vec3(.012,.013,.004)*(1.-rim);
   }else face+=vec3(.015,.002,.016)*rim+vec3(.003,.004,.016)*t;
   c=face;
 }
 gl_FragColor=vec4(c,opacity);

  #include <colorspace_fragment>
}`;
const template: TemplateModule = {
  async setup(ctx) {
    const {
      stage,
      params,
      THREE
    } = ctx;
    const clock = recipeClock(ctx, SEG);
    const duration = triptychDuration(clock.duration);
    CUES.forEach((at, i) => clock.cue(at, i === 0 ? 'sound' : `sound${i + 1}`));
    const fit = Math.min(stage.width / 640, stage.height / 360) * num(params.scale, 1);
    const gui = createGui(ctx, 1);
    const own: {
      dispose(): void;
    }[] = [];
    gui.root.scale.setScalar(fit);
    const frame = {
      value: 0
    };
    const tint = (k: string) => ({
      value: new THREE.Color(str(params[k], '#FFFFFF'))
    });
    function label(key: string, x: number, y: number, height: number, width: number, color: string, face = 'font') {
      const text = str(params[key], '');
      const font = fontOf(params[face]);
      const display = font.family === 'embedded:sans' && !font.bold && !font.italic
        ? displayLine(ctx, text, height, width, color) : null;
      if (display) {
        gui.put(display.object, x - 320, y - 180, 130);
        own.push(display);
        return display;
      }
      const t = ctx.text.create({ text, font, size: height / 7, color, align: 'center' });
      t.object.scale.x = Math.min(1.55, width / Math.max(1, t.width));
      gui.put(t.object, x - 320, y - 180, 130);
      return { object: t.object, setOpacity(amount: number, progress: number) { t.setOpacity(amount * progress); } };
    }
    const maskGeo = new THREE.PlaneGeometry(stage.width, stage.height);
    const a = { value: 0 };
    const cards = Array.from({ length: 3 }, () => new THREE.Vector3());
    const holes = Array.from({ length: 3 }, () => new THREE.Vector2());
    const opacity = { value: 1 };
    const maskMat = new THREE.ShaderMaterial({
      colorWrite: false,
      depthWrite: true,
      uniforms: {
        a, frame, cards: { value: cards }, holes: { value: holes },
        viewport: { value: new THREE.Vector2(stage.width / fit, stage.height / fit) }
      },
      vertexShader: `varying vec2 st;
      void main(){st=vec2(uv.x,1.-uv.y);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
      fragmentShader: `varying vec2 st;
      ${dissolve}
      uniform float a,frame;
      uniform vec2 viewport;
      void main(){
        vec2 p=(st-.5)*viewport+vec2(320.,180.);
        bool cut=length(st*vec2(640.,360.)-vec2(318.8,179.))>=a;
        if(frame>174.){
          for(int i=0;i<3;i++){
            vec2 q=localCard(p,i);
            if(abs(q.x)<83.5&&q.y>=-127.&&opening(p,i))cut=true;
          }
        }
        if(!cut)discard;
        gl_FragColor=vec4(0.);
      }`
    });
    const mask = new THREE.Mesh(maskGeo, maskMat);
    mask.position.z = 1800;
    mask.renderOrder = -500;
    ctx.scene.add(mask);
    own.push(maskGeo, maskMat);
    const bg = shaderQuad(ctx, {
      fragment,
      renderOrder: -600,
      uniforms: {
        frame,
        fit: {
          value: fit
        },
        radius: a, opacity, holes: { value: holes },
        sky: tint('sky'),
        mist: tint('mist'),
        ink: tint('ink'),
        cards: {
          value: cards
        },
        tones: {
          value: [1, 2, 3].map(i => tint(`color${i}`).value)
        }
      }
    });
    bg.mesh.position.z = -800;
    own.push(bg);
    // 底色先于遮罩绘制，孔中保留底色，圆幕外仍然透明。
    bg.material.transparent = false;
    // 雾在物品之前遮住展板的下端，孔中仍能看到底色，圆幕以外不着色。
    const sweeps = new Float32Array(3);
    const fog = shaderQuad(ctx, {
      renderOrder: 500,
      uniforms: {
        frame, radius: a, fit: { value: fit }, mist: tint('mist'),
        cards: { value: cards }, holes: { value: holes }, sweeps: { value: sweeps },
        highlights: { value: [1, 2, 3].map(i => tint(`color${i}`).value) },
      },
      fragment: `varying vec2 vPos, vUv;
        ${dissolve}
        uniform float sweeps[3];
        uniform vec3 highlights[3];
        uniform float frame,radius,fit;
        uniform vec3 mist;
        void main(){
          if(length(vec2(vUv.x,1.-vUv.y)*vec2(640.,360.)-vec2(318.8,179.))>=radius)discard;
          vec2 p=vPos/fit*vec2(1.,-1.)+vec2(320.,180.);
          float centre=exp(-pow(abs(p.x-321.)/99.,3.));
          float edge=mix(253.,259.,smoothstep(30.,82.,frame))+centre*2.;
          float veil=smoothstep(edge,edge+47.+15.*centre,p.y);
          float light=exp(-pow(abs(p.x-376.)/102.,2.))*smoothstep(213.,271.,p.y);
          vec3 fog=mix(vec3(.982),mist,light*(1.-.65*smoothstep(272.,330.,p.y)));
          fog=mix(fog,vec3(.04,1.,1.),centre*.93*exp(-pow(abs(p.y-275.)/29.,2.)));
          // 斜扫光同时越过展板和物品，雾层仍在最前，空洞处不能补色。
          vec3 lit=vec3(0.);
          float shine=0.;
          for(int i=0;i<3;i++){
            vec2 q=localCard(p,i);
            if(abs(sweeps[i])>220.||abs(q.x)>71.5||q.y< -126.||q.y>142.-abs(q.x)*.76||opening(p,i))continue;
            float d=(q.x-.53*q.y-sweeps[i])/73.;
            shine=.34*exp(-d*d)*(1.-smoothstep(165.,220.,abs(sweeps[i])));
            lit=mix(highlights[i],vec3(1.),.46);
          }
          float alpha=veil+shine*(1.-veil);
          gl_FragColor=vec4((fog*veil+lit*shine*(1.-veil))/max(alpha,.00001),alpha);
          #include <colorspace_fragment>
        }`
    });
    own.push(fog);
    const title = label('title', 319, 39, 22, 135, str(params.ink, ''), 'bold');
    const tag = label('tag', 319, 19, 11, 79, str(params.ink, ''));
    const plates = await Promise.all([0, 1, 2].map(async i => {
      const x = 151 + 167 * i;
      const holder = new THREE.Group();
      gui.put(holder, x - 320, 0, 0);
      const item = await recipePiece(ctx, gui, `item${i + 1}`, 0, 0, i === 1 ? 163 : 162, 0, undefined, 'model');
      const reference = params[`item${i + 1}`] === ['minecraft:iron_sword', 'minecraft:bow', 'minecraft:crossbow'][i];
      const fit = TOOL_FIT[i]!;
      const roll = reference ? fit.roll : i === 1 ? 1.16 : 1.44;
      const mount = new THREE.Group();
      if (reference) {
        mount.scale.set(fit.width, fit.height, 1);
        mount.position.set(fit.x, -fit.y, 0);
        const [red, green, blue] = fit.light;
        item.holder.traverse(node => {
          if (node instanceof THREE.Mesh && node.material instanceof THREE.MeshBasicMaterial && node.material.map) {
            const { color } = node.material;
            color.r *= red;
            color.g *= green;
            color.b *= blue;
          }
        });
      }
      item.holder.rotation.set([.1, .23, .15][i]!, [-.22, .29, -.28][i]!, roll, 'ZXY');
      item.holder.position.y = reference ? 0 : -10;
      const first = label(`label${i + 1}`, 320, 75, 10, [62, 44, 28][i]!, '#FFFFFF');
      const second = label(`name${i + 1}`, 320, 89.5, 13, [64, 43, 64][i]!, '#FFFFFF', 'bold');
      mount.add(item.holder);
      holder.add(mount, first.object, second.object);
      return {
        holder,
        item,
        reference,
        first,
        second,
        i
      };
    }));
    return {
      duration,
      cutTime: null,
      update(t) {
        const { f, frame: whole, visible: withinClock } = clock.sample(t);
        const visible = withinClock && (duration - t) * stage.fps > .5;
        mask.visible = visible;
        const p = pose(f);
        gui.root.visible = visible;
        frame.value = f;
        fog.mesh.visible = bg.mesh.visible = visible;
        // 原片的圆边仅约 1 像素宽，展板仍按子帧运动。
        const circle = pose(whole);
        a.value = circle.radius;
        opacity.value = circle.opacity;
        bg.material.transparent = opacity.value < 1;
        const moveTitle = params.title === 'WEAPONS' && 'dispose' in title;
        const moveTag = params.tag === 'LEGENDARY' && 'dispose' in tag;
        title.object.position.x = moveTitle ? p.titleLeft - 253 : -1;
        tag.object.position.x = moveTag ? p.tagLeft - 281 : -1;
        title.setOpacity(1, p.title, !moveTitle, moveTitle);
        tag.setOpacity(1, p.tag, !moveTag, moveTag);
        for (const {
          holder,
          item,
          reference,
          first,
          second,
          i
        } of plates) {
          const q = pose(f, i);
          sweeps[i] = sweepAt(f, i);
          cards[i]?.set(q.y, q.roll, q.tile);
          holes[i]!.set(q.inner, q.outer);
          holder.position.y = -q.y;
          holder.rotation.z = q.roll;
          const reveal = Math.min(1, Math.max(0, (333 - q.y) / 62));
          const alpha = reveal;
          item.pose(q.inner < 18.2 ? reveal : 0);
          if (reference) {
            item.holder.scale.x *= [1.05, 1.13, 1.04][i]!;
            item.holder.scale.y *= [.96, 1.08, .53][i]!;
          }
          first.setOpacity(alpha, q.letters);
          second.setOpacity(alpha, q.letters);
        }
      },
      dispose() {
        for (const part of own) part.dispose();
      }
    };
  }
};
export default template;
