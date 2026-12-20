// C271 卷轴委任书（docs/templates/commission-scroll.md）。
import type { TemplateModule } from '@allay/template-sdk';
import { fontOf, num, str } from '../../_lib/src/gui-kit';
import { GLSL_COMMON, linearColor, shaderQuad } from '../../_lib/src/shader-kit';
import { recipeClock } from '../../_lib/src/recipe-grid';
import { CUES, pose, SEG, textDrift } from './layout';

const FRAGMENT = `
${GLSL_COMMON}
varying vec2 vPos;
uniform float fit, leftEdge, rightEdge, centerEdge, shift, bend, peel, lower, blockTitle, frame;
uniform vec3 paper, ink;
uniform float contactAlpha, titleOffset;
uniform vec4 fold, outline, flapEdges, drift;
uniform sampler2D titleMap, bodyMap;
float letter(sampler2D tex, vec2 uv) {
  return all(lessThan(abs(uv-0.5),vec2(0.5))) ? texture2D(tex,uv).r : 0.0;
}
// 默认标题按 12 个字母的左沿排版。粗竖笔与横笔单独构造，保留 O、B 的内孔。
float heading(vec2 q) {
  if (q.y<0.0 || q.y>=18.6) return 0.0;
  float y=q.y;
  for (int i=0;i<12;i++) {
    float start=i==0 ? 218.6 : i==1 ? 237.9 : i==2 ? 254.4 : i==3 ? 282.6 :
      i==4 ? 299.6 : i==5 ? 316.8 : i==6 ? 334.0 : i==7 ? 351.0 :
      i==8 ? 366.0 : i==9 ? 383.0 : i==10 ? 391.6 : 409.2;
    float x=q.x-start-(i==2 ? 0.28 : i==5 ? -0.16 : i>=8 ? 0.43 : 0.13);
    float width=i==0 ? 15.5 : i==2 ? 19.73 : i==7 ? 11.4 : i==9 ? 5.85 : 14.13;
    if (x<0.0 || x>=width) continue;
    bool cap=y<4.35 || y>=14.25;
    bool mid=y>=7.1 && y<11.45;
    if (i==0) return float(x<15.5 && (x<5.4 || x>10.0 || abs(x-3.7-0.44*y)<3.1));
    if (i==1 || i==6 || i==11) return float(x<13.8 && (x<5.85 || cap || (mid && x<11.7)));
    if (i==2) return float((y<14.4 && (x<5.6 || x>13.3)) || (y>=9.3 && y<13.2) ||
      (y>=5.6 && y<11.0 && abs(x-9.5)<2.1) || (y>=13.0 && (abs(x-4.7)<2.85 || abs(x-14.2)<2.85)));
    if (i==3 || i==4) {
      bool hollow=x>=5.91 && x<8.3 && !cap;
      if (i==4 && abs(y-9.0)<1.54) return float(x<12.2);
      return float(!hollow);
    }
    if (i==5) return float(x<13.8 && (y>=14.2 || x>8.0 || (x<5.4 && y>10.5)));
    if (i==7) return float(x<11.4 && (x<5.5 || cap));
    if (i==8) return float(x<13.5 && (y<3.9 || abs(x-6.8)<2.8));
    if (i==9) return 1.0;
    return float(x<13.8 && (y<10.5 ? x<5.3 || x>8.4 || y>=7.0 : abs(x-6.9)<(y<14.0 ? 4.9 : 2.9)));
  }
  return 0.0;
}
void main() {
  vec2 p=vec2(vPos.x,0.5*uStage.y-vPos.y)/fit+vec2(1.0-shift,0.0);
  float x=abs(p.x);
  float u=clamp((p.x+134.0)/267.0,0.0,1.0);
  float arc=4.0*u*(1.0-u);
  float stopY=mix(leftEdge,rightEdge,u)+arc*(centerEdge-(leftEdge+rightEdge)*0.5)+0.6;
  float screenX=p.x+319.0+shift;
  if (contactAlpha>0.0) {
    float falloff=1.0-smoothstep(60.0,68.0,abs(screenX-314.5));
    if (p.y>=1.0 || falloff<=0.0) discard;
    gl_FragColor=vec4(0.0,0.0,0.0,falloff*contactAlpha);
    return;
  }
  float fromLeft=screenX-fold.z, fromRight=fold.w+1.0-screenX;
  float edge=min(fromLeft,fromRight);
  float height=outline.y+1.0;
  // 卷尖绕斜折线翻转。右端切角先加深，翻过来后露出正面。
  if (frame<48.0) {
    // 斜边在 x=400 之后变陡，不能用最右的尖点向左外推整条底边。
    float angle=mix(0.222,0.207,smoothstep(26.0,32.0,frame));
    float bevel=mix(0.53,1.18,smoothstep(24.0,27.0,frame))*(1.0-smoothstep(32.0,39.0,frame));
    float low=(screenX-outline.z)*angle+0.69;
    low+=max(0.0,screenX-400.0)*0.075*smoothstep(35.0,39.0,frame);
    low=min(low,height-0.38-bevel*max(0.0,min(14.0,0.84*height)-fromRight));
    stopY=mix(low,stopY,smoothstep(40.0,46.0,frame));
  }
  float endBand=smoothstep(120.0,123.0,x);
  float wave=max(0.0,1.0-abs(p.x-42.0)/94.0);
  float top=21.3+wave*1.45+0.76*sin(p.x/42.0+frame*0.021);
  if (p.x< -104.0 && p.x> -119.0) top+=6.0*(p.x+119.0)/15.0;
  float capHeight=frame<46.0 ? 14.0 : outline.x+0.74;
  float capCenter=p.x<0.0 ? 129.0 : 125.0;
  top=mix(top,capHeight+0.025*pow(abs(x-capCenter),2.0),endBand);
  float notch=max(0.0,5.6-1.14*abs(abs(p.x-42.6)-6.4));
  float settled=118.0+smoothstep(46.0,110.0,x)*4.2+6.2*endBand-notch;
  settled+=0.61*cos(0.055*p.x+frame*0.043);
  float bottom=min(stopY,settled);
  float depth=5.4*smoothstep(75.0,119.0,stopY);
  if (frame>=44.0) {
    // 右卷筒最后铺平，左端下沿仍沿三条实测截线移动。
    float side=mix(0.7,1.0,smoothstep(0.0,130.0,p.x));
    float rounding=min(5.4,0.033*pow(abs(x-133.0),2.0));
    float endY=height-(1.0-side)*max(0.0,rightEdge-leftEdge)/0.3-0.65-rounding;
    float settledEnd=smoothstep(47.0,56.0,frame)*(1.0-smoothstep(321.0,332.0,frame));
    bottom=mix(bottom,endY,settledEnd*endBand);
    float point=smoothstep(447.0,461.0,screenX);
    bottom=mix(bottom,height-0.55,point*(1.0-settledEnd));
  }
  float band=23.0+3.5*sin(p.x*0.012);
  float start=min(top,stopY-band);
  float curl=0.0;
  if (frame<54.0) {
    float rollTop=(screenX-outline.w)*mix(0.36,0.45,smoothstep(36.0,44.0,frame));
    float tipTop=2.0+7.6*(frame-32.0)+0.032*pow(abs(fromRight-12.0),2.0);
    tipTop=mix(tipTop,bottom-max(2.8,6.1-0.43*(screenX-flapEdges.z)),smoothstep(38.0,41.0,frame));
    start=mix(rollTop,min(top,rollTop),smoothstep(34.0,36.0,frame));
    float seam=smoothstep(-1.3,2.4,screenX-flapEdges.z);
    start=mix(start,tipTop,seam*(1.0-smoothstep(47.0,51.0,frame)));
    float flap=screenX-flapEdges.y+0.46*p.y;
    if (frame>=39.5 && flap<0.0) start=max(start,flapEdges.x+max(0.0,3.0-fromLeft)*0.36);
    start=mix(start,top,smoothstep(46.0,49.0,frame));
    if (frame>=44.0) start=max(start,outline.x+0.87);
    float rate=mix(0.153,0.102,smoothstep(39.0,44.0,frame));
    curl=clamp(flapEdges.w-rate*(screenX-320.0),0.0,27.0);
    curl=max(curl,seam*6.8*(1.0-smoothstep(41.0,44.0,frame)));
  } else if (frame>=314.0) {
    start=max(outline.x+0.72,min(top,stopY-20.7));
    float turn=smoothstep(327.0,335.0,frame);
    curl=turn*(13.1+6.5*(1.0-u)+8.0*exp(-abs(p.x+125.0)/23.0));
    if (frame>335.0) start=mix(start,min(top,stopY-24.0),smoothstep(335.0,336.0,frame));
  }
  // 纸背在顶行仅有一两像素，斜向投影延伸到实测前沿。尖角以外保留软影。
  float taper=smoothstep(40.5,46.0,frame)*max(0.0,abs(p.y-0.56*height)-height*0.19)*0.091;
  // 纸背起点最初仅占 1–3 行。此处允许它越过含影轮廓，阴影仍在原来的投影范围内。
  float paperEdge=edge-0.64*smoothstep(47.0,54.0,frame)*(1.0-smoothstep(324.0,331.0,frame));
  if (frame<39.5 && fromLeft<0.0) {
    paperEdge=min(screenX-outline.z,3.0-p.y);
  } else if (frame>340.5 && fromLeft<0.0) {
    paperEdge=min(screenX-182.0,2.1-p.y);
  }
  float dist=max(taper-paperEdge,max(start-p.y,p.y-bottom));
  vec3 c=paper;
  float a=1.0;
  if (dist>0.0) {
    float drop=min(3.96+0.205*fromLeft,height)-p.y;
    float contact=0.155*exp(-max(0.0,dist-1.35)*0.19);
    if (frame<39.5 && fromLeft<0.0) contact*=exp(0.42*fromLeft);
    if (frame<39.5 && drop>=0.0 && edge>0.0 && p.y>=start) contact=max(contact,0.235);
    if (frame>=39.5 && frame<40.5 && fromLeft>=0.0 && fromLeft<6.0 && p.y>=1.0 && p.y<5.5) contact=max(contact,0.26);
    if (frame>340.5 && edge>=0.0 && p.y<4.0) contact=max(contact,0.24);
    a=contact;
    if (a<0.004) discard;
    c=vec3(0.0);
  } else {
    // 斑块两侧错开一格，跟随卷面，收纸时一起被背面挡住。
    float stainY=p.y<70.0 ? (p.y-0.36)/7.05 : (p.y-1.31)/7.57;
    vec2 tile=vec2(floor((p.x+0.72)/14.6),floor(stainY));
    bool stain=(tile.y==3.0 && (tile.x==2.0 || tile.x==4.0 || tile.x==5.0))
      || (tile.y==4.0 && (tile.x==3.0 || tile.x==5.0)) || (tile.y==5.0 && tile.x==6.0)
      || (tile.y==12.0 && tile.x==-6.0) || (tile.y==13.0 && (tile.x==-5.0 || tile.x==-3.0))
      || (tile.y==14.0 && (tile.x==-6.0 || tile.x==-4.0 || tile.x==-2.0));
    if (stain) c*=vec3(0.81,0.746,0.76);
    float margin=144.0-x;
    float crease=max(0.0,60.0-p.y)*0.61+max(0.0,p.y-60.0)*0.31;
    crease=min(26.5,crease+2.0+2.8*step(0.72,rand1(int(floor(p.y/6.0)),6u)));
    float ridge=3.7+2.1*step(0.45,fract(p.y/8.1));
    if (margin<crease+ridge) c*=vec3(0.82,0.746,0.73);
    if (margin<crease) c=paper*(margin<0.53*crease ? vec3(1.11,1.05,1.03) : vec3(1.2,1.19,1.2));
    if (p.x>112.0 && p.x<123.0 && abs(p.y-68.0)<2.0 && mod(floor(p.x/3.0),2.0)==0.0) c*=0.86;
    float along=clamp((p.x+104.0)/208.0,0.0,1.0);
    float arch=bend*pow(abs(p.x/102.0),1.6);
    float arrive=1.0-smoothstep(45.0,55.0,frame);
    float leave=smoothstep(319.0,336.0,frame);
    float tTop=43.0+0.84*arch+arrive*(along-0.45)*18.0-leave*(11.9-5.2*along);
    float settledText=smoothstep(54.0,70.0,frame)*(1.0-smoothstep(311.0,324.0,frame));
    float waveX=sin(6.28*along+frame*0.036);
    tTop+=drift.y+settledText*(0.53*waveX-0.12);
    float tHeight=19.35-5.0*arrive-leave*(11.0-4.5*along);
    float revealed=frame<100.0 ? smoothstep(0.0,0.056,peel*0.62-abs(along-0.465)) : smoothstep(0.0,0.09,along+peel*1.36-1.0);
    float body=frame<100.0 ? smoothstep(0.0,0.057,lower*1.27-along) : smoothstep(0.0,0.085,along+lower*1.49-1.0);
    float lift=fold.y*(14.3-8.0*along);
    float word=smoothstep(0.48,0.58,along)*(1.0-smoothstep(0.71,0.83,along));
    float subY=77.65+0.45*arch-lift+drift.w+settledText*(0.5-1.42*word-0.5*along);
    float skew=pow(along,3.0);
    if (frame<100.0) subY+=fold.x*(skew-0.13)+(1.0-lower)*(along*38.0-4.0);
    float subHeight=18.25-6.1*fold.y-3.4*(1.0-smoothstep(54.0,72.0,frame));
    for (int j=1;j>=0;j--) {
      vec2 q=vec2(p.x+319.0-drift.x-titleOffset,(p.y-tTop-float(j)*2.5)*18.6/tHeight);
      q.x=320.0+(q.x-320.0)/(1.0+0.00066*(q.y-8.0));
      float m=blockTitle>0.5 ? heading(q) : letter(titleMap,vec2((q.x-320.0)/205.0+0.5,q.y/18.6));
      float advance=1.5+1.65*sin(along*4.4)+drift.z;
      advance+=settledText*(1.08*word+0.86*(1.0-smoothstep(0.11,0.29,along))-0.38);
      vec2 sub=(p-vec2(-1.75+advance,subY+float(j)*2.2))/vec2(207.5,subHeight)+0.5;
      float stroke=max(letter(bodyMap,sub),.66*letter(bodyMap,sub+vec2(.32/207.5,0.)));
      m=max(m*revealed,body*stroke);
      c=mix(c,ink,m*(j==0 ? 1.0 : 0.44));
    }
    float surface=bottom-p.y;
    if (surface<curl) {
      float shade=0.284+0.015*min(surface,17.0)+0.02*smoothstep(5.0,18.0,surface);
      float seam=15.0+2.1*sin(p.y*0.49)+1.3*step(0.5,fract(p.y/5.8));
      if (fromRight<seam && frame<39.0) shade+=0.15*smoothstep(24.0,30.0,frame);
      if (abs(fromRight-seam)<1.6 && frame<39.0) shade*=0.91;
      vec2 uv=rot2(-0.39)*vec2(screenX-252.0,p.y-2.9);
      vec2 fleck=floor(uv/vec2(14.6,7.2));
      if (frame>36.0 && ((fleck.y==0.0 && (fleck.x==0.0 || fleck.x==3.0)) ||
          (fleck.y== -1.0 && (fleck.x==1.0 || fleck.x==2.0 || fleck.x==4.0)))) shade*=0.79;
      vec3 reverse=paper*shade;
      float flap=fromLeft+1.5*p.y-15.4-3.4*(frame-40.0);
      float overlap=smoothstep(39.0,40.0,frame)*(1.0-smoothstep(45.0,49.0,frame));
      c=mix(reverse,c,(1.0-smoothstep(-1.0,1.0,flap))*overlap);
    } else if (surface<depth) c=vec3(0.206,0.155,0.117);
  }
  gl_FragColor=vec4(c,a);
  #include <colorspace_fragment>
}`;
const template: TemplateModule = {
  async setup(ctx) {
    const { params, THREE, stage } = ctx;
    const clock = recipeClock(ctx, SEG);
    const label = (key: string, font: string, bold: boolean) => {
      const b = ctx.text.rasterize({ text: str(params[key], '').trim() || ' ', font: fontOf(params[font]), size: 2, cells: 2, bold });
      const w = Math.max(1, b.width), h = Math.max(1, b.height);
      const pixels = new Uint8Array(w * h * 4);
      b.data.forEach((v, i) => { pixels[i * 4] = 255 * v; });
      const tex = new THREE.DataTexture(pixels, w, h, THREE.RGBAFormat);
      tex.needsUpdate = true;
      return tex;
    };
    const title = label('title', 'titleFont', true), body = label('description', 'font', false);
    const font = fontOf(params.titleFont);
    const blockTitle = params.title === 'NEW OBJECTIVE' && font.family === 'minecraft:default' &&
      !font.italic && !font.bold && !font.underline && !font.strikethrough;
    const u = {
      contactAlpha: { value: 0 }, titleOffset: { value: 0 },
      drift: { value: textDrift(0) }, flapEdges: { value: [0, 0, 0, 0] },
      outline: { value: [0, 0, 0, 0] }, fold: { value: [0, 0, 0, 0] }, frame: { value: 0 }, shift: { value: 0 }, centerEdge: { value: 0 }, blockTitle: { value: Number(blockTitle) },
      titleMap: { value: title }, bodyMap: { value: body }, paper: { value: linearColor(ctx, params.paper, '#D4B291') }, ink: { value: linearColor(ctx, params.ink, '#30251E') },
      fit: { value: Math.min(stage.width / 330, stage.height / 360) * num(params.scale, 1) },
      leftEdge: { value: 0 }, rightEdge: { value: 0 }, bend: { value: 0 }, peel: { value: 0 }, lower: { value: 0 },
    };
    const layer = shaderQuad(ctx, { fragment: FRAGMENT, uniforms: u });
    for (const cue of CUES) clock.cue(cue);
    return {
      duration: clock.duration, cutTime: null,
      update(t) {
        const { f, visible } = clock.sample(t);
        const p = pose(f);
        layer.mesh.visible = visible && (p.visible || p.contact > 0);
        u.contactAlpha.value = p.contact;
        u.titleOffset.value = p.titleOffset;
        u.outline.value = [p.top, p.bottom, p.corner, p.rollX];
        u.frame.value = f;
        u.flapEdges.value = [p.capY, p.capX, p.seamX, p.reverseWidth];
        u.drift.value = textDrift(f);
        u.shift.value = p.shift;
        u.fold.value = [p.curl, p.squeeze, p.front, p.tip];
        u.centerEdge.value = p.center;
        u.leftEdge.value = p.left;
        u.rightEdge.value = p.right;
        u.bend.value = p.bend;
        u.peel.value = p.peel;
        u.lower.value = p.lower;
      },
      dispose() { title.dispose(); body.dispose(); layer.dispose(); },
    };
  },
};
export default template;
