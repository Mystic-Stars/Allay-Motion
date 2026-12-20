import type { SetupContext } from '@allay/template-sdk';
import { fontOf, num, str } from '../../_lib/src/gui-kit';
import { coverUv, loadImage } from '../../_lib/src/channel-image';
import { annotation } from './layout';

// 所有纸页共用平面与着色程序。插画由像素化山脊、松林和夕阳组成，不嵌入任何截图。
const vertexShader = `varying vec2 p;
  void main(){p=position.xy;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`;
const fragmentShader = `varying vec2 p;
  uniform float cover, picture, seed, noteY, side, artHeight;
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
    float rim = min(-d.x,-d.y);
    float warm = smoothstep(0.,95.,-p.y)*smoothstep(-80.,60.,p.x);
    vec3 leather = mix(vec3(0.142,0.009,0.012),vec3(0.21,0.039,0.014),warm);
    vec3 c=leather*(0.96+grain*0.08)*(0.32+0.68*smoothstep(0.,3.8,rim));
    if(cover<0.5){
      float edge=max(d.x,d.y);
      float paperEdge = max(edge+6.6,d.x+d.y+17.5);
      if(paperEdge<0.){
        float binding = p.x+84.;
        float age = smoothstep(39.,94.,-p.y) + smoothstep(51.,80.,abs(p.x))*0.65;
        c = mix(vec3(.985,.912,.859),vec3(.94,.815,.64),age*.58)*(0.993+grain*.007);
        c *= 1.-0.31*exp(paperEdge/1.8);
        if(written){
          vec2 stitch=vec2(binding-14.,mod(93.-p.y,14.)-7.);
          float thread=abs(length(stitch*vec2(1.,.58))-2.8);
          if(stitch.x<.4 && thread<1.18) c=vec3(.37,.008,.026);
          if(abs(p.y-noteY)<.65 && p.x>62. && p.x<76.)c=vec3(.53,.09,.015);
          float fold=p.x-p.y-156.;
          if(fold>0.)c*=.68+.24*smoothstep(0.,3.,fold);
        }
      }
    }else if(cover<1.5){
      if(abs(p.y-24.)<8.)c=vec3(0.70,0.,0.047);
      if(max(abs(p.x),abs(p.y-24.))<12.)c=vec3(1.,0.54,0.017);
    }
    vec2 q=p-vec2(cover>.5?0.:3.,picture);
    float halfHeight=artHeight*.5;
    float halfWidth=cover>.5?64.:66.;
    float rough=hash(floor(p/2.))*1.7;
    if(abs(q.x)<halfWidth-rough&&abs(q.y)<halfHeight-rough){
      if(hasImage){
        vec2 uv=mix(crop.xy,crop.zw,q/vec2(2.*halfWidth,2.*halfHeight)+.5);
        vec4 photo=texture2D(image,uv);
        c=mix(c,photo.rgb,photo.a);
      }else{
        vec3 scene=landscape(q);
        float luma=dot(scene,vec3(.28,.59,.13));
        vec3 umber=mix(vec3(.018,.009,.004),vec3(.88,.70,.47),smoothstep(.015,.58,luma));
        c=mix(scene,umber,cover>.5?.38:.86);
      }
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
    const above = side < 0 && index > 0;
    const artHeight = cover ? 89 : index === 0 ? 74 : 78;
    const picture = cover === 1 ? -41 : cover || !hasArt ? 500 : above ? 51 : index === 0 ? -48 : -51;
    const noteY = { value: 500 };
    const image = cover === 1 ? coverImage : hasArt ? images[index] : null;
    const crop = coverUv(image?.aspect ?? 1, (cover ? 128 : 132) / artHeight);
    const material = new THREE.ShaderMaterial({ vertexShader, fragmentShader, uniforms: {
      artHeight: { value: artHeight }, written: { value: index >= 0 },
      image: { value: image?.texture ?? null }, hasImage: { value: !!image }, crop: { value: crop },
      cover: { value: cover }, picture: { value: picture }, seed: { value: index + 4 }, noteY,
    } });
    sheet.add(new THREE.Mesh(geometry, material));
    if (cover === 1) {
      const text = str(params.title, '').trim().replace(/\s+/u, '\n');
      if (text) {
        const title = ctx.text.create({ text, size: 2.05, color: '#FFCE48', font: { ...fontOf(params.font), bold: true }, align: 'center' });
        title.object.scale.setScalar(Math.min(1, 143 / title.width, 50 / title.height));
        title.object.position.set(0, 70, 1);
        sheet.add(title.object);
      }
    } else if (!cover && index >= 0) {
      const key = (side < 0 ? 'body' : 'note') + (index ? String(index + 1) : '');
      const text = str(params[key], '').trim();
      const font = fontOf(params[key + 'Font']);
      const top = hasArt && above ? 11 : 93;
      const bottom = hasArt && !above ? picture + artHeight / 2 + 2 : -91;
      const label = str(params[side < 0 ? 'leftHeading' : 'rightHeading'], '').trim();
      const heading = ctx.text.create({ text: label ? label + ' ' + (index + 1) : String(index + 1), font: { ...font, bold: true }, align: 'center', size: 1.4, color: '#441C13' });
      heading.object.position.set(3, top - 6, 1);
      heading.object.scale.setScalar(Math.min(1, 131 / Math.max(1, heading.width)));
      sheet.add(heading.object);
      const rows = text ? text.split(/\r?\n/u).map((line) => ctx.text.create({ text: line || ' ', font, align: 'left', size: 1, maxWidth: 129, color: '#482218' })) : [];
      const height = rows.reduce((sum, row) => sum + row.height + 2, 0);
      const fit = Math.min(1, (top - bottom - 16) / Math.max(1, height));
      let y = top - 16;
      const centers: number[] = [];
      for (const row of rows) {
        row.object.scale.setScalar(fit);
        row.object.position.set(-62, y - row.height * fit / 2, 1);
        sheet.add(row.object);
        const lines = Math.max(1, Math.round(row.height / 9));
        for (let i = 0; i < lines; i++) centers.push(y - row.height * fit * (i + 0.5) / lines);
        y -= (row.height + 2) * fit;
      }
      if (side < 0) noteY.value = annotation(centers, num(params.noteLine, 1)) ?? 500;
    }
    return { pivot, material, side };
  }
  return { page, geometry };
}
