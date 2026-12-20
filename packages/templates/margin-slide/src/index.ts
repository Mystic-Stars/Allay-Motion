// C265 留白画页（docs/templates/margin-slide.md）。
import type { TemplateModule } from '@allay/template-sdk';
import { num, str, fontOf } from '../../_lib/src/gui-kit';
import { coverUv, loadImage } from '../../_lib/src/channel-image';
import { GLSL_COMMON, linearColor, shaderQuad } from '../../_lib/src/shader-kit';
import { makeTextAtlas } from '../../_lib/src/text-atlas';
import { recipeClock } from '../../_lib/src/recipe-grid';
import { CUES, pose, SEG, ARROW, LETTERS, noteAt, prefixOpacity, reflectionPose, wipeBounds } from './layout';

// 最前方的不写色深度片统一挡住底纸、实体、发光层及其镜像。
const MASK = `
${GLSL_COMMON}
varying vec2 vPos;
uniform sampler2D bounds;
uniform float tick, wipe;
void main() {
  vec2 uv=vec2(vPos.x,-vPos.y)/uStage+0.5;
  float phase=wipe<46.0 ? 0.0 : wipe<110.0 ? 1.0 : wipe<296.0 ? 2.0 : 3.0;
  vec2 edges=floor(texture2D(bounds,vec2(uv.y,(phase+0.5)/4.0)).xy*255.0+0.5);
  float col=floor(uv.x*111.0);
  if (tick<153.0) {
    float noise=rand2(ivec2(col,floor(uv.y*62.0)),34u);
    if (abs(col-0.5*(edges.x+edges.y))>=2.0 || noise<=0.74) discard;
  } else if (col<edges.x || col>=edges.y) discard;
  gl_FragColor=vec4(1.0);
}`;

const LIGHT = `
varying vec2 vPos;
uniform float fit, zoom, k, inset;
uniform vec3 paper;
void main(){
  vec2 p=vec2(vPos.x,-vPos.y)/(fit*zoom*k);
  float scale=1.0-(inset-20.0)*0.005;
  vec2 q=(p-vec2(-5,42))/scale;
  // 胸口和触须的光在实体前，镜面反光沿脚底折返。
  float mirror=smoothstep(107.0,112.0,q.y);
  q.y=min(q.y,222.0-q.y);
  vec2 heart=(q-vec2(2,3))/vec2(26,30);
  float shine=exp(-dot(heart,heart));
  vec2 left=(q-vec2(-38,-88))/vec2(13,14);
  vec2 right=(q-vec2(77,-74))/vec2(13,14);
  float horns=exp(-dot(left,left))+exp(-dot(right,right));
  vec2 side=(q-vec2(-48,-19))/vec2(18,43);
  vec2 toe=(q-vec2(11,80))/vec2(14,12);
  float tint=exp(-dot(side,side));
  // 留出原版心脏贴图与肋骨之间的暗缝，左臂加侧光。
  float light=shine*0.115+horns*0.31+tint*0.09+0.069*exp(-dot(toe,toe));
  float core=exp(-dot(heart,heart)*2.7);
  light=min(0.94,light+0.08*core);
  vec3 cyan=vec3(0.008,.86,1.0);
  vec2 arm=(q-vec2(-78.,38.))/vec2(25.,54.);
  float fill=.102*exp(-dot(arm,arm));
  cyan=mix(cyan,vec3(.76,.72,.74),fill/max(.001,light+fill));
  light+=fill;
  // 倒影远端保留胸前青光，脚底附近还有抬起的脚掌和两只手臂的模糊反光。
  float foot=exp(-pow(abs(q.x-14.0)/14.0,2.0))*exp(-pow(abs(q.y-98.0)/24.0,2.0));
  float haze=0.216+0.08*smoothstep(0.0,150.0,111.0-q.y);
  vec3 reflected=mix(paper*vec3(0.94,1.09,1.21),vec3(0.32,1,1),clamp(light*1.42+foot*0.57,0.0,1.0));
  // 镜面上的远手比几何镜像更靠近脚底，边界沿反射方向逐渐散开。
  float depth=111.0-q.y;
  float leftArm=1.0-smoothstep(18.0,29.0,abs(q.x+75.0-0.17*depth));
  float rightArm=1.0-smoothstep(19.0,27.0,abs(q.x-78.0+0.073*depth));
  float arms=leftArm*smoothstep(1.0,32.0,depth)+rightArm*smoothstep(-13.0,14.0,depth);
  float reflection=haze+light*0.64+foot*0.22;
  vec3 reflectedArms=mix(vec3(0.202,0.257,0.288),vec3(0.24,0.45,0.48),tint);
  reflected=mix(reflected,reflectedArms,arms);
  reflection=mix(reflection,0.94,arms);
  gl_FragColor=vec4(mix(cyan,reflected,mirror),mix(light,reflection,mirror));
  #include <colorspace_fragment>
}`;

const FRAGMENT = `
${GLSL_COMMON}
varying vec2 vPos;
uniform float fit, zoom, f, hasImage;
uniform vec3 blank;
uniform vec4 crop;
uniform sampler2D photo;
uniform float model, slabTitle, slabPrefix;
uniform vec3 prefixAlpha;
uniform vec4 notes[13];
uniform vec2 noteCount;
uniform float tick, k, wipe, inset, headingScale;
uniform vec3 paper;
uniform sampler2D letters;
uniform float rows;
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

// 六个字母的面宽约 65，字间隔约 5.5，竖笔宽 16。
float heading(vec2 pos) {
  int cell=int(floor(pos.x/70.5));
  float x=pos.x-float(cell)*70.5, y=pos.y;
  if (x<0.0 || x>=65.65 || y<0.0 || y>=65.0 || cell<0 || cell>5) return 0.0;
  bool left=x<16.35, right=x>=49.3, cap=y<15.8, base=y>=49.0;
  if (cell==0) return float(left || right || (x>=25.0 && x<41.0 && y>=24.6 && y<41.0) || (abs(x-32.5)>=3.1 && y>=35.3 && y<52.0));
  if (cell==1) return float(y<15.25 ? x>=16.0 && x<49.5 : left || right || y<16.15 || (y>=32.6 && y<48.7));
  if (cell==2) return float(left || (cap && !right) || (right && y>=13.3 && y<29.2)
    || (x<49.0 && y>=25.0 && y<41.0) || (right && y>=35.8));
  if (cell==3) return float(left || ((cap || base) ? !right : right));
  if (cell==4) return float(left || cap || base || (x<49.0 && y>=25.0 && y<41.0));
  return float(left || right || (y>=14.0 && y<29.0 && x<29.0) || (y>=24.0 && y<39.0 && x>=25.0 && x<41.0)
    || (y>=36.0 && y<51.0 && x>=36.0));
}
void main() {
  vec2 p=vec2(vPos.x,-vPos.y)/fit;
  vec2 q=p/(k*zoom);
  vec3 paperColor=paper;
  vec2 glow=(q-vec2(0.0,38.0))/vec2(121,74);
  paperColor=mix(paperColor,vec3(0.035,1,1),0.88*exp(-dot(glow,glow))*(1.0-smoothstep(81.0,165.0,q.y)));
  vec4 c=vec4(paperColor,1.0);
  vec2 titlePos=p/(headingScale*zoom);
  float cell=floor((titlePos.x+213.0)/70.5);
  float onset=cell==4.0 ? ${LETTERS[4]}.0 : cell==2.0 ? ${LETTERS[2]}.0 : cell==5.0 ? ${LETTERS[5]}.0 :
    cell==1.0 ? ${LETTERS[1]}.0 : cell==0.0 ? ${LETTERS[0]}.0 : ${LETTERS[3]}.0;
  vec2 r=titlePos+vec2(4,81);
  float hue=clamp(0.5+titlePos.x/417.0,0.0,1.0);
  vec3 base=mix(vec3(0.155,0.762,0.842),vec3(0.135,0.276,0.334),hue);
  base+=vec3(0.019,0.002,0.070)*smoothstep(0.0,0.35,hue)*(1.0-smoothstep(0.49,0.73,hue));
  vec3 gradient=pow(base,vec3(2.2));
  gradient*=1.0+clamp(r.y/32.5,-1.0,1.0)*0.095;
  if (tick>=onset) {
    float title=max(ink(0.0,r,vec2(417,65)),ink(0.0,r-vec2(2,1),vec2(417,65)));
    title=max(title,ink(0.0,r+vec2(3,2),vec2(417,65)));
    title=max(title,ink(0.0,r-vec2(4,3),vec2(417,65)));
    title=max(title,max(ink(0.0,r+vec2(-3,2),vec2(412,61)),ink(0.0,r+vec2(3,-2),vec2(412,61))));
    if (slabTitle>0.5) title=heading(titlePos+vec2(213.24,114));
    c.rgb=mix(c.rgb,gradient,title);
  }
  vec2 mark=titlePos+vec2(40,153);
  int letter=int(clamp(floor(mark.x/27.0),0.0,2.0));
  float prefix=max(ink(1.0,titlePos+vec2(1,141),vec2(77,24)),ink(1.0,titlePos+vec2(3,142),vec2(77,24)));
  if (slabPrefix>0.5) {
    float x=mark.x-27.0*float(letter), y=mark.y;
    bool crossbar=y>=9.1 && y<14.5;
    bool stroke=letter==0 ? (y<5.45 || abs(x-11.5)<2.85) : letter==1 ?
      (x<5.7 || x>=17.5 || crossbar) : (x<5.7 || y<5.45 || y>=18.1 || (crossbar && x<17.4));
    prefix=float(x>=0.0 && x<23.5 && y>=0.0 && y<23.9 && stroke);
  }
  c.rgb=mix(c.rgb,vec3(0.028),prefix*prefixAlpha[letter]);
  vec2 label=rot2(0.12)*(p/zoom-vec2(182,14));
  // 每字占一行图集，窄笔画与宽笔画独立旋转，空格不产生墨迹。
  if (label.x> -112.0 && label.x<96.0 && abs(label.y)<42.0) {
    for (int j=0;j<2;j++) {
      int count=int(noteCount[j]);
      int slots=j==0 ? 9 : 4;
      int offset=j==0 ? 0 : 9;
      for (int i=0;i<16;i++) {
        if (i>=count) break;
        float t=(float(i)+0.5)*float(slots)/float(count)-0.5;
        float u=clamp(t,0.0,float(slots-1));
        int index=int(floor(u));
        vec4 a=notes[offset+index], b=notes[offset+min(slots-1,index+1)];
        vec4 glyph=mix(a,b,fract(u));
        if (glyph.z<0.5) continue;
        float width=j==0 && i==5 && count==9 ? 9.7 : j==1 && i==3 && count==4 ? 5.2 : 13.72;
        width*=min(1.0,float(slots)/float(count))*min(1.0,glyph.z/14.5);
        float x=glyph.x+(t-u)*17.0;
        vec2 local=rot2(-glyph.w)*(label-vec2(x,glyph.y-0.5*glyph.z));
        if (abs(local.x)>width*0.6 || abs(local.y)>glyph.z*0.55) continue;
        float row=5.0+float(i)+(j==0 ? 0.0 : noteCount.x);
        vec2 dim=vec2(width*0.86,glyph.z);
        vec2 thick=vec2(width*0.068,0.0);
        float stroke=max(ink(row,local-thick,dim),ink(row,local+thick,dim));
        vec3 color=mix(vec3(0.025,0.057,0.067),vec3(0.0008),smoothstep(-75.0,37.0,label.x));
        c.rgb=mix(c.rgb,color,stroke*smoothstep(0.0,4.0,glyph.z));
      }
    }
  }
  c.rgb=mix(c.rgb,gradient,ink(4.0,q-vec2(258.0-inset,135),vec2(25,12)));
  // 箭头的空格在推进时保持相对位置，每一行按从左到右的 19 列编码。
  float drift=3.8*(1.0-smoothstep(40.0,78.0,tick))+3.1*smoothstep(85.0,120.0,tick);
  vec2 grid=rot2(-0.16)*(titlePos-vec2(-163.25+drift,6.82))/${ARROW.step};
  ivec2 cellXY=ivec2(floor(grid+0.5));
  if (abs(cellXY.x)<=9 && abs(cellXY.y)<=5) {
    const int arrow[11]=int[11](${['           o       ','            *      ','           ##      ','           * *     ',' o  * ** o  ** o   ','  *#* * : *  ** o  ',' * o o#*  **o      ','           * **    ','           : *     ','            o      ','           o       '].map(row=>row.split('').reduce((sum,ch,i)=>sum+(ch===' ' ? 0 : 1<<i),0)).join(',')});
    if ((arrow[cellXY.y+5] & (1 << (cellXY.x+9)))!=0) {
      float h=rand2(cellXY,${ARROW.seed}u);
      float scatter=rand2(cellXY,${ARROW.seed + 1}u);
      float growth=step(20.0,tick)*smoothstep(float(${ARROW.onset})+h*5.0,float(${ARROW.settle})+scatter*5.0,tick+2.8-float(cellXY.x)*0.5);
      vec2 offset=grid-vec2(cellXY)+0.24*(vec2(h,scatter)-0.5);
      float particle=1.0-smoothstep(0.33,0.51,max(abs(offset.x),abs(offset.y))/max(0.001,growth));
      float bloom=0.28*exp(-dot(offset,offset)*2.6)*growth;
      c.rgb=mix(c.rgb,vec3(0.002,0.37+h*0.20,0.98),min(1.0,particle+bloom));
    }
  }
  vec2 uv=(q-vec2(-5,42))/(vec2(202,221)*(1.0-(inset-20.0)*0.005))+0.5;
  if (model<0.5 && uv.x>=0.0 && uv.x<1.0 && uv.y>=0.0 && uv.y<1.7) {
    float alpha=uv.y<=1.0 ? 1.0 : 0.45*(1.0-smoothstep(1.0,1.32,uv.y));
    if (uv.y>1.0) uv.y=2.0-uv.y;
    vec4 pic=picture(uv);
    c.rgb=mix(c.rgb,pic.rgb,pic.a*alpha);
  }
  gl_FragColor=c;
  #include <colorspace_fragment>
}`;

const template: TemplateModule = {
  async setup(ctx) {
    const { params, stage } = ctx;
    const clock = recipeClock(ctx, SEG);
    const pic = await loadImage(ctx, params.image);
    const { THREE, scene } = ctx;
    const id = str(params.guardian, 'minecraft:warden');
    const actor = pic ? null : await ctx.resources.entity(id, { optional: true });
    const body = new THREE.Group();
    const mirror = new THREE.Group();
    if (actor) {
      if (id === 'minecraft:warden') {
        actor.setPose({
          yaw: 16,
          controls: { heart: 1, tendrils: 1 },
          parts: {
            body: { x: -3.03, y: 1.55, z: 3.5 }, head: { x: -4, y: 5.5, z: 3.4 },
            right_arm: { x: -37, y: 11, z: -1.75 }, left_arm: { x: 24, y: -0.5, z: -2.65 },
            right_tendril: { z: -28 }, left_tendril: { z: 25 },
            left_leg: { x: -55.65, y: -2.85, z: -1.2 }, right_leg: { x: 14.95, y: -4.75, z: 0.2 },
          },
        });
        // 原片前脚抬起，后脚着地。先在各自父部件的局部空间调整轴心，再复制到镜面。
        actor.object.traverse(part => {
          switch (part.name) {
            case 'body': part.position.set(-0.3, -20.96, -0.15); part.scale.set(1.01, 1.04, 1); break;
            case 'head': part.position.set(1.33, -12.46, 0.28); part.scale.set(1.01, 0.888, 1); break;
            case 'right_arm': part.position.set(-12.03, -11.27, 1.44); part.scale.set(1, 0.99, 1.02); break;
            case 'left_arm': part.position.set(13.48, -12.35, 1.6); break;
            case 'right_leg': part.position.set(-5.31, -12.76, 0.25); part.scale.set(1.02, 0.97, 1); break;
            case 'left_leg': part.position.set(3.0, -9.96, -0.64); part.scale.set(1.01, 0.96, 0.94); break;
          }
          // 发光纹理仍由实体提供，胸前的亮点通过加色叠在胸骨上。
          if (part instanceof THREE.Mesh && part.parent?.name === 'body' && part.material instanceof THREE.MeshBasicMaterial) {
            part.material.blending = THREE.AdditiveBlending;
            part.material.color.setRGB(.86, 5.4, 6.1);
          }
        });
      }
      actor.object.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(actor.object);
      const size = box.getSize(new THREE.Vector3());
      const centre = box.getCenter(new THREE.Vector3());
      // 触须几何含大块透明区域。以脚底为镜面，躯干按模型的 50 个像素高量取。
      const ratio = id === 'minecraft:warden' ? 70.3 : 221 / Math.max(0.001, size.y);
      actor.object.scale.setScalar(ratio);
      // 触须角度会改变模型包围框，默认姿态按躯干原点对齐。
      actor.object.position.set(id === 'minecraft:warden' ? 0 : -centre.x * ratio, -box.min.y * ratio, 0);
      body.add(actor.object);
      mirror.add(actor.object.clone());
      scene.add(body, mirror);
    }
    // 文字只在初始化时光栅化。逐行裁掉上下空白，保留空行的索引。
    const lines = [str(params.label, ''), str(params.prefix, ''), str(params.note, ''), str(params.detail, ''), num(params.page, 2) === 2 ? '' : String(params.page)];
    const first = Array.from(lines[2]!), second = Array.from(lines[3]!);
    lines.push(...first, ...second);
    const letters = makeTextAtlas(ctx, lines, fontOf(params.font));
    // 四个阶段各 62 行，左右端点均为 0–111 的列号。
    const data = new Uint8Array(62 * 4 * 4);
    for (let step = 0; step < 4; step++) for (let i = 0; i < 62; i++) {
      const [left, right] = wipeBounds((i + 0.5) * 360 / 62, step);
      const base = (step * 62 + i) * 4;
      data[base] = Math.round(left * 111 / 640);
      data[base + 1] = Math.round(right * 111 / 640);
    }
    const bounds = new ctx.THREE.DataTexture(data, 62, 4, ctx.THREE.RGBAFormat);
    bounds.needsUpdate = true;
    const uniforms = {
      bounds: { value: bounds },
      model: { value: Number(!!actor) },
      slabTitle: { value: Number(lines[0] === 'WARDEN' && fontOf(params.font).family === 'minecraft:default' && !fontOf(params.font).italic) },
      slabPrefix: { value: Number(lines[1] === 'THE' && fontOf(params.font).family === 'minecraft:default' && !fontOf(params.font).italic) },
      notes: { value: new Array<number>(52).fill(0) },
      noteCount: { value: [first.length, second.length] },
      prefixAlpha: { value: prefixOpacity(0) },
      fit: { value: Math.min(stage.width / 640, stage.height / 360) },
      zoom: { value: num(params.scale, 1) },
      f: { value: 0 },
      blank: { value: linearColor(ctx, params.blank, '#103846') },
      photo: { value: pic?.texture ?? null },
      hasImage: { value: pic ? 1 : 0 },
      crop: { value: coverUv(pic?.aspect ?? 1, 202 / 221) },
      headingScale: { value: 1 },
      tick: { value: 0 },
      k: { value: 0 },
      wipe: { value: 0 },
      paper: { value: linearColor(ctx, params.paper, '#FDFDFD') },
      inset: { value: num(params.inset, 20) },
      letters: { value: letters },
      rows: { value: lines.length },
    };
    const layer = shaderQuad(ctx, { fragment: FRAGMENT, uniforms, renderOrder: -20 });
    layer.mesh.position.z = -650;
    layer.material.depthTest = true;
    const mask = shaderQuad(ctx, { fragment: MASK, uniforms, renderOrder: -1000 });
    mask.mesh.position.z = 650;
    mask.material.transparent = false;
    mask.material.depthWrite = true;
    mask.material.depthTest = true;
    mask.material.colorWrite = false;
    const light = shaderQuad(ctx, { fragment: LIGHT, uniforms, renderOrder: 200 });
    light.material.depthTest = true;
    light.mesh.position.z = 560;
    for (const frame of CUES) clock.cue(frame);
    return {
      duration: clock.duration,
      cutTime: null,
      update(t) {
        const { f, visible } = clock.sample(t);
        const p = pose(f);
        layer.mesh.visible = visible && p.visible;
        mask.mesh.visible = layer.mesh.visible && p.tick >= 150;
        body.visible = mirror.visible = light.mesh.visible = layer.mesh.visible && !!actor;
        const scale = uniforms.fit.value * uniforms.zoom.value * p.k;
        const { size, floor, reflectedHeight } = reflectionPose(scale, uniforms.inset.value);
        body.position.set(-5 * scale + (id === 'minecraft:warden' ? 7 : 0) * size, -floor, 0);
        mirror.position.copy(body.position);
        body.scale.setScalar(size);
        mirror.scale.set(size, reflectedHeight, size);
        uniforms.f.value = f;
        uniforms.tick.value = p.tick;
        uniforms.notes.value = Array.from({ length: 13 }, (_, i) => noteAt(f, i)).flat();
        uniforms.prefixAlpha.value = prefixOpacity(p.tick);
        uniforms.headingScale.value = p.headingScale;
        uniforms.k.value = p.k;
        uniforms.wipe.value = p.wipe;
      },
      dispose() { scene.remove(body, mirror); mask.dispose(); light.dispose(); bounds.dispose(); letters.dispose(); layer.dispose(); },
    };
  },
};
export default template;
