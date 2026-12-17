import type { SetupContext } from '@allay/template-sdk';
import { fontOf, num, str } from '../../_lib/src/gui-kit';
import { coverUv, loadImage } from '../../_lib/src/channel-image';
import { annotation } from './layout';

// 所有纸页共用平面与着色程序。插画由像素化山脊、松林和夕阳组成，不嵌入任何截图。
const vertexShader = `varying vec2 p;
  void main(){p=position.xy;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`;
const fragmentShader = `varying vec2 p;
  uniform float cover, picture, seed, noteY, side;
  uniform bool written, hasImage;
  uniform sampler2D image;
  uniform vec4 crop;
  float hash(vec2 q){return mod(q.x*71.+q.y*37.+q.x*q.y*13.,127.)/127.;}
  vec3 landscape(vec2 q){
    q=floor(q/2.);
    vec3 c=mix(vec3(1.,0.48,0.13),vec3(0.31,0.52,0.75),clamp(q.y/19.+0.3,0.,1.));
    if(length(q-vec2(14.-seed,8.))<5.)c=vec3(1.,0.94,0.52);
    float ridge=7.*sin(q.x*0.083+seed)+3.*sin(q.x*0.23)+hash(q);
    if(q.y<ridge)c=mix(vec3(0.11,0.067,0.046),vec3(0.31,0.21,0.12),hash(q));
    float tree=abs(mod(q.x,8.)-4.);
    float crown=hash(vec2(floor(q.x/8.),seed))*12.-2.;
    if(q.y<-9.||q.y<crown-tree*3.) c=vec3(0.022,0.056,0.028)*(1.+hash(q));
    return c;
  }
  void main(){
    vec2 d=abs(p)-vec2(84.,103.);
    if(d.x+d.y>-4.)discard;
    float grain=hash(floor(p*0.5));
    vec3 c=vec3(0.16,0.012,0.016)*(0.83+grain*0.21);
    if(cover<0.5){
      float edge=max(d.x,d.y);
      if(edge<-5.){
        c=vec3(1.,0.92,0.79)*(0.94+0.06*grain-0.28*exp((edge+5.)/6.));
        float spine=84.+side*p.x;
        c*=1.-0.16*exp(-spine/8.);
        if(written && abs(spine-10.)<1.3 && abs(mod(p.y+5.,15.)-7.5)<4.7)c=vec3(0.28,0.012,0.02);
        if(abs(p.y-noteY)<0.9&&p.x>54.)c=vec3(0.53,0.09,0.015);
      }
    }else if(cover<1.5){
      if(abs(p.y-24.)<8.)c=vec3(0.81,0.001,0.072);
      if(max(abs(p.x),abs(p.y-24.))<12.)c=vec3(1.,0.54,0.017);
    }
    vec2 q=p-vec2(0.,picture);
    float halfHeight=cover>0.5?47.:35.;
    if(abs(q.x)<65.&&abs(q.y)<halfHeight){
      if(hasImage){
        vec2 uv=mix(crop.xy,crop.zw,q/vec2(130.,2.*halfHeight)+.5);
        vec4 photo=texture2D(image,uv);
        c=mix(c,photo.rgb,photo.a);
      }else c=landscape(q);
    }
    gl_FragColor=vec4(c,1.);
    #include <colorspace_fragment>
  }`;

export async function paperKit(ctx: SetupContext, spreads: number) {
  const { THREE, params } = ctx;
  const coverImage = await loadImage(ctx, params.coverImage);
  const images = await Promise.all(Array.from({ length: Math.min(7, spreads) }, (_, i) => loadImage(ctx, params[`image${i + 1}`])));
  const geometry = new THREE.PlaneGeometry(168, 206);
  function page(side: number, index: number, cover = 0) {
    const pivot = new THREE.Group(), sheet = new THREE.Group();
    pivot.add(sheet);
    sheet.position.x = side * 84;
    const hasArt = side < 0 ? [0, 1, 4].includes(index) : [2, 3, 4, 5, 6].includes(index);
    const picture = cover === 1 ? -43 : cover || !hasArt ? 500 : side < 0 && index > 0 ? 57 : -57;
    const noteY = { value: 500 };
    const image = cover === 1 ? coverImage : hasArt ? images[index] : null;
    const crop = coverUv(image?.aspect ?? 1, 130 / (cover ? 94 : 70));
    const material = new THREE.ShaderMaterial({ vertexShader, fragmentShader, uniforms: {
      side: { value: side }, written: { value: index >= 0 },
      image: { value: image?.texture ?? null }, hasImage: { value: !!image }, crop: { value: crop },
      cover: { value: cover }, picture: { value: picture }, seed: { value: index + 4 }, noteY,
    } });
    sheet.add(new THREE.Mesh(geometry, material));
    if (cover === 1) {
      const text = str(params.title, '').trim().replace(/\s+/u, '\n');
      if (text) {
        const title = ctx.text.create({ text, size: 2.05, color: '#FFCE48', font: { ...fontOf(params.font), bold: true }, align: 'center' });
        title.object.scale.setScalar(Math.min(1, 143 / title.width, 50 / title.height));
        title.object.position.set(0, 65, 1);
        sheet.add(title.object);
      }
    } else if (!cover && index >= 0) {
      const key = (side < 0 ? 'body' : 'note') + (index ? String(index + 1) : '');
      const text = str(params[key], '').trim();
      const font = fontOf(params[key + 'Font']);
      const top = picture === 57 ? 16 : 93;
      const bottom = picture === -57 ? -16 : -93;
      const heading = ctx.text.create({ text: String(index * 2 + (side < 0 ? 1 : 2)), font: { ...font, bold: true }, align: 'center', size: 1.36, color: '#411F1B' });
      heading.object.position.set(0, top - 6, 1);
      sheet.add(heading.object);
      const rows = text ? text.split(/\r?\n/u).map((line) => ctx.text.create({ text: line || ' ', font, align: 'left', size: 1.06, maxWidth: 133, color: '#321C19' })) : [];
      const height = rows.reduce((sum, row) => sum + row.height + 2, 0);
      const fit = Math.min(1, (top - bottom - 16) / Math.max(1, height));
      let y = top - 16;
      const centers: number[] = [];
      for (const row of rows) {
        row.object.scale.setScalar(fit);
        row.object.position.set(-66, y - row.height * fit / 2, 1);
        sheet.add(row.object);
        const lines = Math.max(1, Math.round(row.height / 9.54));
        for (let i = 0; i < lines; i++) centers.push(y - row.height * fit * (i + 0.5) / lines);
        y -= (row.height + 2) * fit;
      }
      if (side < 0) noteY.value = annotation(centers, num(params.noteLine, 1)) ?? 500;
    }
    return { pivot, material };
  }
  return { page, geometry };
}
