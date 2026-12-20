// C194 路规挂牌（docs/templates/trail-code.md）
import type { TemplateModule } from '@allay/template-sdk';
import { recipeClock } from '../../_lib/src/recipe-grid';
import { CUES, SEG, pose, printSample, wallPose } from './layout';
import { fontOf, num, str } from '../../_lib/src/gui-kit';
import { loadImage, coverUv } from '../../_lib/src/channel-image';
import { shaderQuad, GLSL_NOISE, VERTEX } from '../../_lib/src/shader-kit';
const links = `
// 两侧宽扣间隔 36 像素，狭扣从宽扣中部穿过。
float link(vec2 p){
  vec2 q=abs(vec2(p.x,mod(p.y+18.,36.)-18.));
  float outer=step(max(q.x-9.,q.y-12.),0.);
  float hollow=step(max(q.x-3.,q.y-6.),0.);
  return max(outer*(1.-hollow),step(q.x,3.)*step(6.,q.y));
}
vec3 steel(vec2 p){
  vec2 cell=floor(p/6.);
  float y=mod(p.y+12.,36.);
  float shine=(p.x< -3.&&y<12.)||(abs(p.x)<3.&&y>18.&&y<25.)?1.61:1.;
  return vec3(.023,.031,.051)*(.69+.5*rand2(ivec2(cell),88u))*shine;
}`;
const wall = `
${GLSL_NOISE}
${links}
varying vec2 vUv, vPos;
uniform float edge,shift,travel,fit,sat,drift,frame,pitch,seam,slope,chains;
uniform vec3 brick;
void main(){
  vec2 p=vec2(vUv.x,1.-vUv.y)*vec2(640.,360.);
  if(p.y>edge+.053*(p.x-300.)||p.x>640.+shift)discard;
  vec2 base=vPos/fit*vec2(1.,-1.)+vec2(320.-travel*.958,180.);
  float u=base.x-320.-drift;
  vec2 q=vec2(u+(base.y-180.)*slope,base.y-seam-u*slope)*4./pitch;
  float row=floor(q.y/4.);
  // 砖面三格、灰缝一格。十六格横向重复，隔行错开半砖。
  vec2 cell=mod(q-vec2(1.5+8.*mod(row+1.,2.),0.),vec2(16.,4.));
  float horizontal=1.-smoothstep(.45,.55,abs(cell.y-.5));
  float vertical=1.-smoothstep(.45,.55,min(cell.x,16.-cell.x));
  float tile=rand2(ivec2(floor(q+vec2(0.,.03))),32u);
  float light=(.86+tile*.25)*mix(1.,.69,vertical*(1.-horizontal))*mix(1.,.464,horizontal);
  vec3 c=brick*light;
  float neutral=dot(c,vec3(.37,.50,.13));
  c=mix(vec3(neutral),c,sat);
  vec2 vignette=(p-vec2(320.+shift,180.))/vec2(337.,176.);
  c*=1.-.78*smoothstep(.84,1.53,length(vignette));
  c+=vec3(.002,.0018,.0016)*sat;
  // 斜链比砖墙更靠前，跟随镜头左右滑动，链节的中央和两边分别受光。
  float side=base.x<320.?1.:-1.;
  float x=base.x-drift+8.-.042*travel;
  vec2 a=vec2((x-320.)*side+320.-chains,base.y-344.);
  // 右下斜链的角度较缓，与左链不能直接镜像。
  float rise=side>0.?.656:.773;
  float run=sqrt(1.-rise*rise);
  vec2 chain=mat2(run,rise,-rise,run)*a/1.86;
  vec3 metal=steel(chain)*.34;
  c=mix(c,metal,link(chain)*smoothstep(76.,84.,frame));
  gl_FragColor=vec4(c,1.);
  #include <colorspace_fragment>
}`;
const printFragment = `
${GLSL_NOISE}
${links}
varying vec2 vUv;
uniform sampler2D photo,letters;
uniform vec2 labelSize;
uniform float folded,projection;
uniform vec3 ink;
uniform vec2 offset,extent;
uniform float usePhoto,sat,seed;
uniform vec3 paper,stain;
// 三张相纸共用同一批磨损边角，色斑在纸的局部坐标中随折痕翻面。
float fleck(vec2 p,vec2 centre,vec2 bounds){
  vec2 d=abs(p-centre)-bounds;
  return step(max(d.x,d.y),0.);
}
float marks(vec2 p){
  vec2 cell=3.*floor(p/3.)+1.5;
  float m=fleck(cell,vec2(-84.,-105.),vec2(6.,4.))+fleck(cell,vec2(-66.,-105.),vec2(5.,4.));
  m+=fleck(cell,vec2(-57.,-83.),vec2(4.,5.))+fleck(cell,vec2(-64.,-86.),vec2(2.,2.));
  m+=fleck(cell,vec2(70.,-100.),vec2(16.,4.))+fleck(cell,vec2(65.,-94.),vec2(9.,4.));
  m+=fleck(cell,vec2(77.,-80.),vec2(3.,7.))+fleck(cell,vec2(57.,-86.),vec2(2.,3.));
  m+=fleck(cell,vec2(-87.,57.),vec2(4.,5.))+fleck(cell,vec2(-92.,85.),vec2(4.,6.));
  m+=fleck(cell,vec2(78.,92.),vec2(4.,8.))+fleck(cell,vec2(86.,96.),vec2(3.,3.));
  if(seed==90.)m+=fleck(cell,vec2(51.,72.),vec2(2.,10.));
  if(seed!=91.)m+=fleck(cell,vec2(-49.,77.),vec2(4.,3.));
  return min(1.,m);
}
void main(){
  vec2 p=(vec2(vUv.x,1.-vUv.y)*vec2(248.,420.)-vec2(124.,286.));
  float halfHeight=projection*.5;
  vec2 d=vec2(98.,halfHeight)-abs(p);
  // 正面沿着折痕展开。下摆反面从原纸最下方往回取样，文字也在折痕处翻转。
  float front=(p.y+halfHeight)*(216.-folded)/projection-108.;
  bool underside=d.y>=0.&&folded>0.&&front>108.-2.*folded;
  p.y=underside?216.-2.*folded-front:front;
  float grain=rand2(ivec2(floor(p/3.)),uint(seed));
  // 宽缺口按纸面坐标固定，底边每隔一段有窄短的上切口。
  float sideChip=step(.72,rand2(ivec2(floor(p.y/13.),int(sign(p.x))),97u));
  float topChip=step(.74,rand2(ivec2(floor(p.x/6.),3),98u));
  float bottomChip=step(.77,rand2(ivec2(floor(p.x/6.),4),99u));
  float snip=min(abs(p.x+63.),min(abs(p.x+27.),min(abs(p.x-7.),abs(p.x-44.))));
  float cut=p.y<0.?3.3*topChip:2.4*bottomChip+4.2*step(snip,2.);
  // 撕口旁有窄小的倒角，不能随屏幕坐标移动。
  cut+=step(0.,p.y)*max(0.,2.-abs(snip-2.));
  float edge=min(d.x+1.1-4.5*sideChip,d.y-cut)-.43*grain;
  vec3 c=paper*(.942+.022*grain);
  float alpha=1.;
  if(edge<0.){c=vec3(0.);alpha=.64*exp(-length(min(d+vec2(0.,4.),vec2(0.)))*.13);}
  else if(edge<3.4)c*=.48+.16*grain;
  else c*=1.+.52*exp(-.48*(edge-3.4));
  float notch=step(.78,rand2(ivec2(floor(p.x/6.),7),143u));
  vec2 uv=(p+vec2(81.,74.-3.*notch))/vec2(162.,120.-3.*notch);
  if(edge>0.&&all(greaterThanEqual(uv,vec2(0.)))&&all(lessThan(uv,vec2(1.)))){
    if(usePhoto<.5)discard;
    vec2 st=offset+uv*extent;
    vec4 t=texture2D(photo,vec2(st.x,1.-st.y));
    c=t.rgb;
    alpha=t.a;
    c=mix(vec3(dot(c,vec3(.2126,.7152,.0722))),c,sat);
  }
  else if(edge>0.){
    float dye=marks(p)*(.965+.035*grain);
    c=mix(c,stain*(.56+.44*grain),dye*(seed==91.?1.:.61));
  }
  if(underside)c*=.82+.18*smoothstep(0.,4.,d.y);
  vec2 letterUV=(p-vec2(0.,65.5))/labelSize+.5;
  if(edge>0.&&all(greaterThanEqual(letterUV,vec2(0.)))&&all(lessThan(letterUV,vec2(1.)))){
    c=mix(c,ink,texture2D(letters,letterUV).r);
  }
  vec2 pin=vec2(p.x-1.5,p.y+107.);
  if(p.y< -90.&&link(pin)>.5){c=steel(pin);alpha=1.;}
  gl_FragColor=vec4(c,alpha);
  #include <colorspace_fragment>
}`;
const template: TemplateModule = {
  async setup(ctx) {
    const {
      params,
      stage,
      THREE,
      scene
    } = ctx;
    const clock = recipeClock(ctx, SEG);
    CUES.forEach((at, i) => clock.cue(at, i === 0 ? 'sound' : `sound${i + 1}`));
    const fit = Math.min(stage.width / 640, stage.height / 360) * num(params.scale, 1);
    const frame = { value: 0 };
    const wallKeys = {
      edge: { value: 0 }, shift: { value: 0 }, travel: { value: 0 }, sat: { value: 0 }, drift: { value: 0 },
      pitch: { value: 0 }, seam: { value: 0 }, slope: { value: 0 }, chains: { value: 0 }
    };
    const tint = (k: string) => ({
      value: new THREE.Color(str(params[k], '#FFFFFF'))
    });
    const bg = shaderQuad(ctx, {
      fragment: wall,
      renderOrder: -100,
      uniforms: {
        frame, ...wallKeys,
        fit: { value: fit },
        brick: tint('wall')
      }
    });
    const sheet = new THREE.PlaneGeometry(248, 420);
    const cards = await Promise.all([0, 1, 2].map(async i => {
      const group = new THREE.Group();
      scene.add(group);
      const photo = await loadImage(ctx, params[`photo${i + 1}`]);
      const [l, t, r, b] = coverUv(photo?.aspect ?? 1, 162 / 120);
      const colour = {
        value: 0
      };
      const folded = { value: 0 };
      const projection = { value: 216 };
      const label = ctx.text.rasterize({
        text: str(params[`rule${i + 1}`], ''), font: fontOf(params.font), size: 2.62, cells: 2, align: 'center'
      });
      const width = Math.max(1, label.width), height = Math.max(1, label.height);
      const bits = new Uint8Array(width * height);
      for (let j = 0; j < bits.length; j++) bits[j] = label.data[j] ? 255 : 0;
      const letters = new THREE.DataTexture(bits, width, height, THREE.RedFormat);
      letters.needsUpdate = true;
      const mat = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        vertexShader: VERTEX,
        fragmentShader: printFragment,
        uniforms: {
          sat: colour, folded, projection, ink: tint('ink'),
          letters: { value: letters },
          labelSize: { value: new THREE.Vector2(Math.min(72, width * 1.55), Math.min(30, height * 1.31)) },
          offset: {
            value: new THREE.Vector2(l, t)
          },
          extent: {
            value: new THREE.Vector2(r - l, b - t)
          },
          usePhoto: {
            value: photo ? 1 : 0
          },
          photo: {
            value: photo?.texture ?? null
          },
          seed: {
            value: 90 + i
          },
          paper: tint('paper'),
          stain: tint('stain')
        }
      });
      const card = new THREE.Mesh(sheet, mat);
      card.position.y = 76;
      group.add(card);
      card.renderOrder = i === 1 ? 10 : 0;
      return {
        group, folded, projection, letters,
        mat,
        colour,
        i
      };
    }));
    return {
      duration: clock.duration,
      cutTime: null,
      update(t) {
        const {
          f, frame: center,
          visible
        } = clock.sample(t);
        const p = pose(f);
        bg.mesh.visible = visible;
        frame.value = f;
        const wall = wallPose(f);
        wallKeys.edge.value = wall.edge;
        wallKeys.shift.value = p.shift;
        wallKeys.travel.value = p.travel;
        wallKeys.sat.value = wall.sat;
        wallKeys.drift.value = p.drift;
        wallKeys.pitch.value = wall.pitch;
        wallKeys.seam.value = wall.seam;
        wallKeys.slope.value = wall.slope;
        wallKeys.chains.value = wall.chains;
        for (const {
          group,
          colour, folded, projection,
          i
        } of cards) {
          const sample = printSample(f, center, i);
          const q = pose(sample.time, i);
          group.visible = visible && sample.visible && q.y > -132 && p.travel > -640;
          colour.value = q.colour;
          folded.value = q.folded;
          projection.value = q.projection / q.scale;
          group.scale.setScalar(fit * q.scale);
          group.position.set((q.x - 320) * fit + p.travel * stage.width / 640, (180 - q.y) * fit, i === 1 ? 100 : 0);
          group.rotation.z = q.angle;
        }
      },
      dispose() {
        bg.dispose();
        sheet.dispose();
        for (const c of cards) {
          c.mat.dispose();
          c.letters.dispose();
        }
      }
    };
  }
};
export default template;
