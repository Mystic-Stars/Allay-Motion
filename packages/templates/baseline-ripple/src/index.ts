import type { TemplateModule } from '@allay/template-sdk';
import { fontOf, num, rgbOf, str } from '../../_lib/src/gui-kit';
import { lerpKeys, refDurations, refFrameAt, timeAtRef } from '../../_lib/src/ref-track';
import { overlayWindows } from '../../_lib/src/timing';
import { letterAt, SEG, splitLine } from './layout';

// 在墨迹坐标里画黑边、下方厚度和窄亮带。所有格子在 setup 时从公开字体接口获取。
const fragmentShader = `varying vec2 p;
  uniform vec2 size;
  uniform sampler2D glyph;
  uniform float shine;
  uniform vec3 ink;
  float hit(vec2 q){
    vec2 uv=q/size+0.5;
    if(min(uv.x,uv.y)<0. || max(uv.x,uv.y)>=1.) return 0.;
    return texture2D(glyph,uv).r;
  }
  float expandInk(vec2 q,vec2 r){
    float a=hit(q);
    for(int i=0;i<4;i++) a=max(a,hit(q+r*vec2(i<2?1.:-1.,mod(float(i),2.)>0.?1.:-1.)));
    return a;
  }
  void main(){
    vec3 color=vec3(0.001);
    if(expandInk(p,vec2(1.1,1.85))>0.){
      color=ink*(p.y>size.y*0.5-2.?1.12:0.92);
      if(expandInk(p-vec2(0.,2.),vec2(1.1,1.85))<0.5) color*=0.58;
    }else if(expandInk(p,vec2(3.4,4.))<0.5){
      if(expandInk(p+vec2(0.,7.),vec2(3.4,4.))<0.5) discard;
      color=ink*0.046;
    }
    float delta=(shine-p.x+0.25*p.y)/19.;
    color+=vec3(0.061,0.042,0.042)*exp(-delta*delta);
    gl_FragColor=vec4(color,1.);
    #include <colorspace_fragment>
  }`;

const template: TemplateModule = {
  async setup(ctx) {
    const { THREE, scene, stage, params } = ctx;
    const d = refDurations(SEG);
    const win = overlayWindows(stage.fps, num(params.inDuration, d.inDuration), num(params.hold, d.hold), num(params.outDuration, d.outDuration));
    const chars = splitLine(str(params.line, ''));
    const font = { ...fontOf(params.font), bold: true, shadow: false };
    const root = new THREE.Group();
    const amplitude = num(params.amplitude, 7), wavelength = num(params.wavelength, 5);
    const ink = { value: new THREE.Color(rgbOf(params.color, '#ED0000')) };
    scene.add(root);
    let width = 0;
    const letters = chars.map((text, index) => {
      // 宽字母的内侧空隙在加粗后会闭合，由着色器统一扩笔。
      const wide = text === 'M' || text === 'W';
      const bitmap = ctx.text.rasterize({ text, size: 8, font: wide ? { ...font, bold: false } : font, align: 'left' });
      let left = bitmap.width, top = bitmap.height, right = -1, bottom = -1;
      bitmap.data.forEach((v, i) => {
        if (!v) return;
        const x = i % bitmap.width, y = Math.floor(i / bitmap.width);
        left = Math.min(left, x); top = Math.min(top, y);
        right = Math.max(right, x); bottom = Math.max(bottom, y);
      });
      if (right < left || !text.trim()) {
        width += Math.max(12, bitmap.width * 3.5);
        return null;
      }
      const w = right - left + 1, h = bottom - top + 1;
      const data = new Uint8Array(w * h * 4);
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        data[(y * w + x) * 4] = bitmap.data[(bottom - y) * bitmap.width + left + x] ? 255 : 0;
      }
      const glyph = new THREE.DataTexture(data, w, h, THREE.RGBAFormat);
      glyph.magFilter = glyph.minFilter = THREE.NearestFilter;
      glyph.needsUpdate = true;
      const advance = Math.max(13, (w + Number(wide)) * (h > 9 ? 4.6 : 6.16) * (wide ? 1.31 : 1));
      const center = width + advance / 2;
      width += advance + 4;
      const shine = { value: 0 };
      const geometry = new THREE.PlaneGeometry(advance + 8, 80);
      const material = new THREE.ShaderMaterial({
        transparent: true, depthWrite: false,
        uniforms: { glyph: { value: glyph }, size: { value: new THREE.Vector2(advance, 54) }, shine, ink },
        vertexShader: `varying vec2 p;
          void main(){p=position.xy;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
        fragmentShader,
      });
      const mesh = new THREE.Mesh(geometry, material);
      root.add(mesh);
      return { index, center, mesh, shine, dispose() { glyph.dispose(); geometry.dispose(); material.dispose(); } };
    });
    const fit = Math.min(3 * num(params.scale, 1), stage.width * 0.82 / Math.max(width, 1), stage.height / 125);
    root.scale.setScalar(fit);
    if (letters.some(Boolean) && typeof params.sound === 'string') {
      ctx.audio.cue(params.sound, timeAtRef(10, win, SEG), { gain: num(params.volume, 0.3) });
    }
    return {
      duration: win.duration, cutTime: null,
      update(t) {
        const f = refFrameAt(t, win, SEG);
        const light = lerpKeys([[54, 580], [65, 513], [81, 420], [98, 322], [110, 274], [125, 215], [143, 164], [158, 136], [174, 115], [205, 55]], f);
        root.visible = Math.min(t, win.duration - t) * stage.fps > 0.5;
        for (const letter of letters) {
          if (!letter) continue;
          const { index, center, mesh, shine } = letter;
          const pose = letterAt(f, index, chars.length, amplitude, wavelength);
          mesh.visible = pose.scale > 0;
          mesh.position.set(center - width / 2, 4 + pose.y, index * 0.01);
          mesh.rotation.z = pose.angle;
          mesh.scale.setScalar(pose.scale);
          shine.value = params.gleam === false || f < 54 || f > 205 ? 1000 : (light - 104) * width / 432 - center;
        }
      },
      dispose() { for (const letter of letters) letter?.dispose(); },
    };
  },
};
export default template;
