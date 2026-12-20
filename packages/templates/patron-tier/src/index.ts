// C260 席级凭牌（docs/templates/patron-tier.md）。
import type { TemplateModule } from '@allay/template-sdk';
import { num, str, fontOf } from '../../_lib/src/gui-kit';
import { coverUv, loadImage } from '../../_lib/src/channel-image';
import { GLSL_COMMON, linearColor, shaderQuad } from '../../_lib/src/shader-kit';
import { makeTextAtlas } from '../../_lib/src/text-atlas';
import { recipeClock } from '../../_lib/src/recipe-grid';
import { itemMap } from '../../_lib/src/split-item';
import { CUES, pose, SEG, tierRays, benefits, columns, PETALS } from './layout';

const FRAGMENT = `
${GLSL_COMMON}
varying vec2 vPos;
uniform float fit, zoom, f, hasImage;
uniform vec3 blank;
uniform vec4 crop;
uniform sampler2D photo;
uniform float pixelLabel, pixelRank, shore, viewScale, crossbar, tagWidth;
uniform float tilt, top, water, apertureY, halfWidth, radius, rays, hasToken, benefitCount;
uniform vec3 sky, iconPose, rankPose;
uniform vec2 sunCenter;
uniform float apertureX, lipX;
uniform sampler2D token;
// 三层山脊的 x 步长为 16，卡后遮挡区由两端插值。
const vec3 ridges[41]=vec3[41](
  vec3(177,207,239),vec3(176,208,238),vec3(181,209,237),vec3(182,211,237),
  vec3(182,213,237),vec3(178,219,237),vec3(174,221,237),vec3(173,224,238),
  vec3(167,225,241),vec3(160,226,244),vec3(160,225,246),vec3(160,221,248),
  vec3(165,218,251),vec3(168,219,251),vec3(178,221,254),vec3(184,224,255),
  vec3(185,225,255),vec3(186,226,255),vec3(186,227,255),vec3(186,228,255),
  vec3(187,229,255),vec3(187,230,255),vec3(187,231,255),vec3(187,231,255),
  vec3(187,232,255),vec3(188,233,254),vec3(188,233,253),vec3(183,226,253),
  vec3(178,221,255),vec3(174,213,247),vec3(169,202,245),vec3(163,192,245),
  vec3(160,188,242),vec3(157,186,241),vec3(158,188,240),vec3(166,194,239),
  vec3(167,199,239),vec3(166,202,239),vec3(170,206,240),vec3(168,208,239),vec3(166,208,239)
);
uniform sampler2D letters;
uniform float rows, headerInk, raysOpacity, sideInk;
float ink(float row, vec2 q, vec2 size) {
  vec2 uv=q/size+0.5;
  if (any(greaterThanEqual(abs(uv-0.5),vec2(0.5)))) return 0.0;
  return texture2D(letters,vec2(uv.x,(row+uv.y)/rows)).r;
}
vec4 picture(vec2 uv) {
  if (hasImage<0.5) return vec4(blank,1.0);
  vec2 src=mix(crop.xy,crop.zw,uv);
  return texture2D(photo,vec2(src.x,1.0-src.y));
}

// 原片的角标和卡面字体不同。03 的数字格为 5 × 7，零的内孔有斜笔。
float cornerText(vec2 p) {
  float x=p.x, y=p.y-18.35;
  if (y<0.0 || y>=27.0) return 0.0;
  if (x>=0.0 && x<20.0) return float(y<6.0 || (x>=5.5 && x<14.0));
  if (x>=23.0 && x<30.5) return 1.0;
  if (x>=35.0 && x<54.0) return float(x<43.0 || y<6.0 || y>=21.0 || (y>=10.5 && y<16.0 && x<51.0));
  if (x>=58.0 && x<77.0) return float(x<65.5 || y<6.0 || x>=69.0 || (y>=10.5 && y<16.0));
  return 0.0;
}
float cornerRank(vec2 p) {
  vec2 cell=floor((p-rankPose.xy)*11.0/rankPose.z);
  if (cell.y<0.0 || cell.y>6.0 || cell.x<0.0 || cell.x>10.0 || cell.x==5.0) return 0.0;
  float x=mod(cell.x,6.0), y=cell.y;
  if (y==0.0 || y==6.0) return float(x>0.0 && x<4.0);
  if (cell.x<5.0) return float(x==0.0 || x==4.0 || x+y==5.0);
  return float(y==3.0 ? x>=2.0 && x<4.0 : x==4.0 || (x==0.0 && (y==1.0 || y==5.0)));
}
void main() {
  vec2 p=vec2(vPos.x,-vPos.y)/fit;
  vec2 a=p/zoom+vec2(320,180);
  float broad=max(1.0,length(uStage/fit)/734.3);
  if (length(p-vec2(apertureX-320.0,apertureY-180.0))>radius*broad) discard;
  vec3 light=vec3(0.93,0.99,1.0);
  vec3 navy=vec3(0.005,0.043,0.092);
  // 天色按亮度曲线插值，湖岸以上三层远山跟随推镜。
  vec2 scene=(a-vec2(319.5,180.0))/viewScale+vec2(319.5,180.0);
  float t=clamp(scene.y/200.0,0.0,1.0);
  vec3 col=mix(sky,vec3(0.337,0.787,0.907),vec3(t*(0.69+0.31*t),t,t));
  float x=clamp(scene.x/16.0,0.0,39.999);
  int ix=int(x);
  vec3 ridge=mix(ridges[ix],ridges[ix+1],fract(x));
  col=mix(col,vec3(0.356,0.753,0.863),smoothstep(ridge.x-1.0,ridge.x+1.0,scene.y));
  col=mix(col,vec3(0.254,0.687,0.831),smoothstep(ridge.y-1.0,ridge.y+1.0,scene.y));
  col=mix(col,vec3(0.180,0.631,0.784),smoothstep(ridge.z-1.0,ridge.z+1.0,scene.y)*smoothstep(31.0,55.0,f));
  vec2 gate=vec2(abs(scene.x-319.5),(a.y-crossbar)/viewScale+129.0);
  float roof=gate.y-83.0+0.00073*gate.x*gate.x;
  float pillar=abs(gate.x-61.5-0.057*(gate.y-83.0));
  if ((gate.x<124.0-max(0.0,roof)*0.4 && abs(roof)<7.0) ||
      (gate.x<110.0 && abs(gate.y-129.0)<8.0) ||
      (gate.y>82.0 && a.y<shore && pillar<7.7) ||
      (gate.x<111.0-max(0.0,roof-8.0)*0.42 && abs(roof-12.0)<7.0) ||
      (gate.x>64.0 && gate.x<76.0 && gate.y>92.0 && gate.y<106.0)) {
    vec3 gateInk=mix(vec3(0.129,0.566,0.733),vec3(0.156,0.639,0.793),1.0-smoothstep(40.0,120.0,f));
    col=mix(col,gateInk,smoothstep(12.0,44.0,f));
  }
  float sun=length(a-sunCenter)/viewScale;
  col=mix(col,light,0.61*exp(-sun*sun/1050.0));
  col=mix(col,vec3(0.794,0.956,0.966),1.0-smoothstep(23.3,24.5,sun));
  if (a.y>shore) {
    vec3 lake=mix(vec3(0.53,0.864,0.933),vec3(0.284,0.706,0.835),clamp((a.y-shore)/97.0,0.0,1.0));
    float nearShore=smoothstep(17.0,73.0,f);
    float nearWater=smoothstep(319.0-f*0.54,324.0-f*0.54,a.y);
    col=mix(vec3(0.253,0.68,0.822),lake,nearShore);
    col=mix(col,mix(vec3(0.465,0.817,0.907),lake,nearShore),nearWater);
    if (a.y<shore+1.85) col=mix(col,light,0.21*nearShore);
    if (abs(abs(a.x-319.5)-72.0)<7.5 && a.y<water) col*=vec3(0.76,0.91,0.96);
    float dist=length((a-vec2(lipX,water))/vec2(1,0.103));
    float wave=sin(dist*0.22-f*0.11)*exp(-abs(dist-116.0)/57.0);
    col+=vec3(0.021*wave)*(1.0-smoothstep(46.0,105.0,f));
    float ripple=abs(dist-halfWidth-mix(34.5,18.,smoothstep(32.,65.,f)));
    col=mix(col,light,0.42*(1.0-smoothstep(0.4,3.4,ripple))*(1.0-smoothstep(55.0,100.0,f)));
    if (dist<halfWidth+3.0) col=mix(col,light,0.47*(1.0-smoothstep(0.0,3.0,dist-halfWidth)));
    if (dist<halfWidth) col=vec3(0.0034,0.031,0.080);
    float lip=a.y-water-0.102*sqrt(max(0.0,halfWidth*halfWidth-(a.x-lipX)*(a.x-lipX)));
    if (lip>0.0 && abs(a.x-lipX)<halfWidth) col=mix(col,light,0.24*exp(-lip/3.2));
  }
  for (int i=0;i<${PETALS.count};i++) {
    float h=rand1(i,${PETALS.seed}u);
    vec2 center=mod(vec2(940.0*h-f*${PETALS.drift},rand1(i,57u)*410.0+f*(0.18+h*0.42)),vec2(680,395))-20.0;
    vec2 leaf=rot2(f*0.05+h*9.0)*(a-center);
    if (length(leaf/vec2(${PETALS.radius},1.32))<1.0) col=mix(col,light,0.37+0.55*h);
  }
  vec2 b=scene-vec2(15.6,0.65);
  if (length(vec2(max(0.0,abs(b.x-tagWidth*0.5)-tagWidth*0.5+10.0),b.y-59.5))<10.0) col=navy;
  float title=pixelRank>0.5 ? cornerRank(a) : ink(1.0,b-vec2(128,41),vec2(76,48));
  if (pixelLabel>0.5) title=max(title,cornerText(b));
  else for (int i=-1;i<=1;i++) title=max(title,ink(0.0,b-vec2(39.0+float(i)*1.8,31),vec2(73,27)));
  title*=mix(smoothstep(45.0,99.0,f),0.49+0.51*smoothstep(31.0,111.0,f),step(rankPose.x-1.0,a.x));
  title=max(title,max(ink(2.0,b-vec2(26,59),vec2(35,10)),ink(2.0,b-vec2(27,59),vec2(35,10))));
  float sidebar=0.0;
  vec2 bd=abs(b-vec2(24,142))-vec2(21,62);
  if (abs(max(bd.x,bd.y))<0.51 || (abs(b.x-24.0)<21.0 && abs(b.y-184.0)<0.56)) sidebar=0.82;
  sidebar=max(sidebar,ink(58.0,b-vec2(24,194),vec2(31,8)));
  float n=floor((b.y-86.0)/12.6);
  if (n>=0.0 && n<8.0) {
    sidebar=max(sidebar,ink(9.0+n,b-vec2(24,92.3+12.6*n),vec2(10.7,10.8)));
    sidebar=max(sidebar,ink(17.0+n,b-vec2(12,92.3+12.6*n),vec2(10.7,10.8)));
  }
  float small=floor((b.y-90.0)/8.55);
  if (small>=0.0 && small<10.0) sidebar=max(sidebar,0.59*ink(47.0+small,b-vec2(37,94.0+8.55*small),vec2(6,6.7)));
  title=max(title,sidebar*smoothstep(10.0,96.0,f));
  title=max(title,ink(57.0,scene-vec2(51,352),vec2(75,7))*smoothstep(70.0,101.0,f));
  if (max(abs(a.x-626.0),abs(a.y-89.0))<4.5 && min(abs(a.x-626.0),abs(a.y-89.0))<0.95) title=1.0;
  float line=floor((a.y-94.0)/8.0);
  if (line>=0.0 && line<20.0) title=max(title,sideInk*ink(25.0+line,a-vec2(627,98.0+8.0*line),vec2(6,6)));
  col=mix(col,vec3(1.0),title);
  // 反射与实体共用同一局部坐标和水面裁切线。
  bool reflection=a.y>water;
  vec2 q=a-vec2(328,top);
  if (reflection) {
    // 倒影从椭圆近边露出，向下时倒字的行线斜率更陡。
    q.y=water-top-(a.y-water)-0.083*q.x;
    q.x-=2.7+0.38*sin(a.y*1.3-f*0.14);
  }
  q/=viewScale;
  // 卡片下边比上边平。透视缩短同时作用于相框、价格牌和权益行。
  q.y-=tilt*q.x*(1.0-0.0032*q.y);
  q.x+=tilt*0.61*q.y;
  q.x/=0.985+0.000071*q.y;
  float side=length(max(abs(q-vec2(3.6,117.0))-vec2(61,106),0.0));
  if (side<10.0 && !reflection) col=vec3(0.56,0.78,0.79);
  vec2 box=abs(q-vec2(0,116))-vec2(61,106);
  if (length(max(box,0.0))<10.0) {
    vec3 card=mix(vec3(0.965,0.987,0.995),vec3(0.903,0.948,0.958),smoothstep(-60.0,18.0,q.x));
    vec2 uv=(q-vec2(0,92.8))/vec2(122,110)+0.5;
    float border=length(max(abs(q-vec2(0,92.8))-vec2(57,51),0.0));
    if (border<5.0) {
      card=navy;
      if (border<3.4) {
        vec2 m=q-vec2(1.5,94);
        card=blank;
        if (hasImage>0.5) {
          vec4 img=picture(uv);
          card=mix(card,img.rgb,img.a);
        } else if (hasToken>0.0) {
          if (length(m)>1.0 && fract(atan(m.y,m.x)*rays/6.283185)<0.16) card=mix(blank,light,raysOpacity);
          vec2 iconUv=(q-iconPose.xy)*vec2(1.008,-.981)/iconPose.z;
          if (max(abs(iconUv.x),abs(iconUv.y))<0.5) {
            vec4 item=texture2D(token,iconUv+0.5);
            card=mix(card,item.rgb,item.a);
          }
        }
      }
    }
    // 右上角小胶囊与等级标题是两个独立的字框。
    vec2 tag=q-vec2(28.2,20.1);
    if (length(vec2(max(abs(tag.x)-5.4,0.0),tag.y))<3.8) {
      card=mix(navy,light,ink(2.0,tag,vec2(12.5,4.3)));
    }
    float textMask=max(ink(1.0,q-vec2(50.5,21.7),vec2(21,13)),ink(1.0,q-vec2(50.9,21.7),vec2(21,13)));
    for (int i=-1;i<=1;i++) textMask=max(textMask,ink(3.0,q-vec2(-32.2+float(i)*0.32,22.95),vec2(54,13.5)));
    textMask=max(textMask,ink(0.0,q-vec2(28.2,12.1),vec2(17,5.6)));
    textMask=max(textMask,0.7*ink(45.0,q-vec2(-31,8.6),vec2(54,4)));
    vec2 price=q-vec2(-32.7,149.3);
    if (length(max(abs(price)-vec2(25.9,7.0),0.0))<3.6) {
      float priceInk=ink(4.0,price,vec2(42.0,11.6));
      // 价格条出现时还透出相框下沿，直到停稳才接近实色。
      float opacity=1.0-0.34*exp(-0.044*max(0.0,f-22.0));
      card=mix(card,mix(navy,light,priceInk*(0.68+0.32*smoothstep(36.0,108.0,f))),opacity);
    }
    float stripWidth=88.0+32.0*smoothstep(43.0,125.0,f);
    if (benefitCount>0.0 && q.x>=-60.0 && q.x<stripWidth-60.0 && abs(q.y-168.0)<5.0) {
      card=vec3(0.52,0.82,0.91);
      if (abs(q.x+54.0)+abs(q.y-168.0)<2.9) card=navy;
      textMask=max(textMask,ink(46.0,q-vec2(0,168),vec2(58,4.7)));
    }
    for (int j=0;j<4;j++) {
      float i=float(j);
      vec2 r=q-vec2(-56,178.65+8.55*i);
      if (i<benefitCount && max(abs(r.x),abs(r.y))<1.9 && min(abs(r.x),abs(r.y))<0.62) textMask=1.0;
      float lineWidth=i==3.0 ? 64.5 : (i==0.0 ? 69.0 : 72.0);
      vec2 pos=r-vec2(4.2+lineWidth*0.5,0);
      vec2 dim=vec2(lineWidth,5.05);
      float stroke=ink(5.0+i,pos,dim);
      if (!reflection) stroke=max(stroke,0.68*ink(5.0+i,pos-vec2(.25,0.),dim));
      if (reflection) {
        // 湖面上的倒字比正文宽软，沿近岸水波分散覆盖率。
        for (int k=0;k<6;k++) {
          float angle=float(k)*1.047198;
          stroke+=ink(5.0+i,pos+vec2(cos(angle)*1.1,sin(angle)*1.45),dim);
        }
        stroke/=7.0;
      }
      textMask=max(textMask,stroke);
    }
    card=mix(card,navy,textMask);
    if (q.y<34.0) card=mix(vec3(0.907,0.947,0.961),card,headerInk);
    if (reflection) {
      card*=vec3(0.74,0.83,0.88);
      if (abs(a.x-319.5)>62.0) card*=vec3(0.36,0.77,0.85);
    }
    col=mix(col,card,reflection ? 0.36*smoothstep(0.0,2.6,length((a-vec2(lipX,water))/vec2(1,0.101))-halfWidth)*(1.0-smoothstep(0.0,112.0,a.y-water)) : 1.0);
  }
  vec4 c=vec4(col,1.0);
  gl_FragColor=c;
  #include <colorspace_fragment>
}`;

const template: TemplateModule = {
  async setup(ctx) {
    const { params, stage } = ctx;
    const clock = recipeClock(ctx, SEG);
    const pic = await loadImage(ctx, params.mark);
    const id = str(params.token, '');
    const handle = !pic && id ? await ctx.resources.item(id, { optional: true }) : null;
    const icon = handle ? itemMap(ctx, handle) : null;
    const perks = benefits(str(params.benefit, ''));
    const tier = num(params.tier, 3);
    const rows = (list: string[], n: number) => Array.from({ length: n }, (_, i) => list[i] ?? '');
    // 文字只在初始化时光栅化。逐行裁掉上下空白，保留空行的索引。
    const [right, left] = columns(str(params.vertical, ''));
    const heading = str(params.perksTitle, '').replace('{tier}', String(tier).padStart(2, '0'));
    const lines = [str(params.label, ''), String(tier).padStart(2, '0'), str(params.tag, ''), str(params.name, ''), str(params.price, ''), ...rows(perks, 4), ...rows(right ?? [], 8), ...rows(left ?? [], 8), ...rows(Array.from(str(params.side, '')), 20), str(params.cardHeader, ''), heading, ...rows(Array.from(str(params.narrow, '')), 10), str(params.credit, ''), str(params.levelLabel, '') + String(tier)];
    const letters = makeTextAtlas(ctx, lines, fontOf(params.font));
    const pixelCorner = fontOf(params.font).family === 'system:sans' && !fontOf(params.font).italic;
    const uniforms = {
      pixelLabel: { value: Number(pixelCorner && lines[0] === 'TIER') },
      pixelRank: { value: Number(pixelCorner && tier === 3) },
      fit: { value: Math.min(stage.width / 640, stage.height / 360) },
      zoom: { value: num(params.scale, 1) },
      f: { value: 0 },
      blank: { value: linearColor(ctx, params.blank, '#C8EBF4') },
      photo: { value: pic?.texture ?? null },
      hasImage: { value: pic ? 1 : 0 },
      crop: { value: coverUv(pic?.aspect ?? 1, 122 / 110) },
      headerInk: { value: 0 }, raysOpacity: { value: 0 }, sideInk: { value: 0 },
      shore: { value: 0 }, viewScale: { value: 1 }, crossbar: { value: 0 }, tagWidth: { value: 0 },
      tilt: { value: 0 }, top: { value: 0 },
      lipX: { value: 310 }, water: { value: 0 }, apertureY: { value: 0 }, halfWidth: { value: 0 },
      radius: { value: 0 }, apertureX: { value: 0 },
      iconPose: { value: [0, 0, 1] }, rankPose: { value: [0, 0, 1] }, sunCenter: { value: [0, 0] },
      sky: { value: linearColor(ctx, params.sky, '#55D0E7') },
      rays: { value: tierRays(tier) },
      token: { value: icon },
      hasToken: { value: icon ? 1 : 0 },
      benefitCount: { value: perks.length },
      letters: { value: letters },
      rows: { value: lines.length },
    };
    const layer = shaderQuad(ctx, { fragment: FRAGMENT, uniforms });
    for (const frame of CUES) clock.cue(frame);
    return {
      duration: clock.duration,
      cutTime: null,
      update(t) {
        const { f, visible } = clock.sample(t);
        const p = pose(f);
        layer.mesh.visible = visible && p.visible;
        uniforms.f.value = f;
        uniforms.headerInk.value = p.headerInk;
        uniforms.raysOpacity.value = p.raysOpacity;
        uniforms.sideInk.value = p.sideInk;
        uniforms.shore.value = p.shore;
        uniforms.viewScale.value = p.view;
        uniforms.crossbar.value = p.crossbar;
        uniforms.tagWidth.value = p.tagWidth;
        uniforms.top.value = p.top;
        uniforms.tilt.value = p.tilt;
        uniforms.water.value = p.water;
        uniforms.apertureY.value = p.apertureY;
        uniforms.halfWidth.value = p.lipWidth;
        uniforms.lipX.value = p.lipX;
        uniforms.radius.value = p.radius;
        uniforms.apertureX.value = p.apertureX;
        uniforms.iconPose.value = [p.tokenX, p.tokenY, p.tokenSize];
        uniforms.rankPose.value = [p.rankLeft, p.rankTop, p.rankWidth];
        uniforms.sunCenter.value = [p.sunX, p.sunY];
      },
      dispose() { letters.dispose(); layer.dispose(); },
    };
  },
};
export default template;
