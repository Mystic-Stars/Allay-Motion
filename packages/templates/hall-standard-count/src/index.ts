import type { TemplateModule } from '@allay/template-sdk';
import { scoreAt, BANNER_SEG } from '../../_lib/src/banner-track';
import { digitSlots } from '../../_lib/src/digit-slots';
import { fontOf, num, str } from '../../_lib/src/gui-kit';
import { recipeClock } from '../../_lib/src/recipe-grid';
import { linearColor, shaderQuad } from '../../_lib/src/shader-kit';
import { hallPose, scoreWidth } from './layout';

// 按实际字面宽度排数字。1 有短挑，0 与 7 中腰不断笔，4 的顶边留空。
const flag = /* glsl */ `
varying vec2 vPos;
uniform float fit, centerX, rod, fold, scoreY, score, span, opacity;
uniform bool custom, named;
uniform vec3 dye;
bool digit(vec2 p, int n) {
  float x=p.x, y=p.y;
  if(y<0. || y>=53. || x<0. || x>=(n==1 ? 23.3 : 40.6))return false;
  if(n==1)return x>=5.9 || (y<19.5 && (y>4. || x>=3.));
  bool l=x<17.7, r=x>=23.;
  if(n==0)return l || r || y<14.4 || y>=38.7;
  if(n==7)return y<14.4 || r;
  if(n==4)return r || (l && y<32.) || (y>=24. && y<37.);
  if(y<14. || y>=39.)return !(x>36. && (n==3 || n==2 && y<5. || n==5 && y>48.));
  if(y>=19.5 && y<33.8)return !(n==8 && (x<3. || x>37.) && abs(y-26.5)<2.);
  if(y<20.)return (r && n!=5 && n!=6) || (l && n!=2 && n!=3);
  return (l && (n==2 || n==6 || n==8)) || (r && n!=2);
}
bool numberAt(vec2 p) {
  float x=p.x+.5*span;
  for(int i=0;i<3;++i){
    float factor=i==0 ? 100. : i==1 ? 10. : 1.;
    if(score<factor && i<2)continue;
    int n=int(mod(floor(score/factor),10.));
    if(digit(vec2(x,p.y+26.5),n))return true;
    x-=n==1 ? 26.5 : 43.8;
  }
  return false;
}
float tail(float x){return 131.5+4.*floor(abs(x)/4.);}
bool fabric(float x,float y){
  if(abs(x)>=50. || y< -10. || y>tail(x))return false;
  float band=abs(mod(x+19.8,39.6)-19.8);
  return y>=15.5 || band<(y< -5. ? 10. : 5.6) || (abs(x)>44. && y>0.);
}
bool crest(float x,float y){
  float j=floor(abs(x)/6.), k=floor((y-42.)/6.);
  if(k<0. || k>=11.)return false;
  if(k==0.)return j==4. || j==5.;
  if(k<3.)return j<7. && j>=max(0.,5.-2.*k);
  if(k==3.)return j<6.;
  if(k<6.)return j==0. || (j>=3. && j<5.);
  if(k<8.)return j==4. || (j<3. && (j>0. || k==7.));
  if(k==8.)return j<4. && j>0.;
  return j<3. && (k==9. || j!=1.);
}
void main(){
  float x=vPos.x/fit-centerX;
  float y=180.-vPos.y/fit;
  if(abs(x)>95.)discard;
  float dy=y-rod, back=2.*fold-y-rod;
  bool folded=y<=fold && fabric(x,back);
  vec3 color=vec3(0.);
  float alpha=1.;
  if(folded || (y<=fold && fabric(x,dy))){
    float h=folded ? back : dy;
    float rim=min(50.-abs(x),tail(x)-h);
    float shade=rim<4. ? .43 : 1.;
    shade+=.44*exp(-max(0.,rim-4.)/5.);
    if(h<20.)shade*=abs(mod(x+19.8,39.6)-19.8)>4.8 ? .56 : .98;
    if(folded)shade*=rim<4. ? .39 : 1.+.65*exp(-abs(y-fold)/6.);
    if(!named && crest(x,h))shade=.47;
    color=dye*vec3(.97,1.,1.04)*shade;
  }else if(abs(dy)<5. && abs(x)<70.){
    color=vec3(.068,.067,.049)*(1.+.58*dy/5.+.26*step(65.,abs(x)));
  }else if(!custom && numberAt(vec2(x,y-scoreY))){
    color=vec3(1.);alpha=opacity;
  }else{
    vec2 d=max(vec2(abs(x)-44.,max(rod-y,y-min(fold,rod+tail(x)))),vec2(0.));
    alpha=.36*exp(-dot(d,d)/169.);
    if(alpha<.005)discard;
  }
  gl_FragColor=vec4(color,alpha);
  #include <colorspace_fragment>
}`;

const template: TemplateModule = {
  setup(ctx) {
    const { stage, params, scene } = ctx;
    const clock = recipeClock(ctx, BANNER_SEG);
    const ticks = recipeClock({ ...ctx, params: { ...params, volume: num(params.volume, .25) * .45 } }, BANNER_SEG);
    const start = num(params.start, 100), end = num(params.end, 0);
    const name = str(params.realm, '');
    const fit = Math.min(num(params.scale, 1) * 3, stage.width / 184, stage.height / 327);
    const digits = params.blockDigits === false ? digitSlots(ctx, fontOf(params.digitFont), 12,
      String(Math.max(start, end)).length, '#FFFFFF', '#262626', .25) : null;
    const label = name ? ctx.text.create({ text: name, font: fontOf(params.font), size: 2.8, align: 'center', color: '#FFFFFF' }) : null;
    const u = {
      fit: { value: fit }, centerX: { value: 0 }, rod: { value: 0 }, fold: { value: 0 },
      scoreY: { value: 0 }, score: { value: 0 }, span: { value: 0 }, opacity: { value: 0 },
      custom: { value: !!digits }, named: { value: !!name }, dye: { value: linearColor(ctx, params.banner, '#A40095') },
    };
    const sheet = shaderQuad(ctx, { fragment: flag, uniforms: u, renderOrder: -1 });
    if (digits) {
      digits.group.scale.set(fit*Math.min(.513,121/digits.width), fit*52/digits.height, 1);
      scene.add(digits.group);
    }
    if (label) {
      label.object.scale.setScalar(fit*Math.min(2/3,79/Math.max(1,label.width),47/Math.max(1,label.height)));
      scene.add(label.object);
    }
    let last = start;
    for (const f of [4,14,81,85,88,91,95,98,102,105,109,112,116,119,123,126,130,133,136,140,143,147,150,154,232]) {
      const tick = f>=81 && f<=154, value = scoreAt(f,start,end);
      if (!tick || last!==value) (tick ? ticks : clock).cue(f);
      last=value;
    }
    return {
      duration: clock.duration, cutTime: null,
      update(t) {
        const { f, frame, visible } = clock.sample(t);
        const p = hallPose(f), value = scoreAt(frame, start, end);
        sheet.mesh.visible = visible && p.visible;
        u.centerX.value = p.center - 320;
        u.rod.value = p.rod;
        u.fold.value = p.fold;
        u.scoreY.value = p.scoreY;
        u.score.value = value;
        u.span.value = scoreWidth(value);
        u.opacity.value = p.alpha;
        if (digits) {
          digits.group.visible = sheet.mesh.visible;
          digits.group.position.set((p.center-320)*fit,(180-p.scoreY)*fit,3);
          digits.show(String(value),p.alpha,()=>1);
        }
        if (label) {
          label.object.visible = sheet.mesh.visible;
          label.object.position.set((p.center-320)*fit,(180-p.rod-77)*fit,4);
          label.setOpacity(Math.max(0,Math.min(1,(p.fold-p.rod-137)/29)));
        }
      },
      dispose() {
        if (label) scene.remove(label.object);
        if (digits) { scene.remove(digits.group); digits.dispose(); }
        sheet.dispose();
      },
    };
  },
};
export default template;
