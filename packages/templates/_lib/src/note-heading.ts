import type { SetupContext } from '@allay/template-sdk';
import { fontOf, num } from './gui-kit';
import { lerpKeys, refDurations, refFrameAt, timeAtRef } from './ref-track';
import { overlayWindows } from './timing';

// 177、178 的底板与标题共用一套时间。坐标按 640 × 360 量测，局部原点在牌子左上角。
export const NOTE_SEG = { inStart: 1, inEnd: 70, outStart: 578, outEnd: 598 };
export function noteAt(f: number) {
  const fade = lerpKeys([[578, 1], [595, 0]], f);
  return {
    fade,
    panel: fade * lerpKeys([[0, 0], [4, 0.13], [20, 0.69], [29, 1]], f),
    stroke: lerpKeys([[2, 0], [4, 0.18], [6, 0.33], [8, 0.435], [12, 0.58], [16, 0.69], [20, 0.765], [24, 0.825], [28, 0.87], [36, 0.945], [44, 0.98], [58, 1]], f),
  };
}
export function popAt(f: number, i: number, count: number) {
  const age = f - 5 - i * Math.min(3, 25 / Math.max(1, count - 1));
  return lerpKeys([[0, 0], [1, 0.19], [3, 0.59], [5, 0.83], [7, 0.97], [11, 1.115], [14, 1.12], [24, 1.01], [32, 1]], age);
}

const vertexShader = `varying vec2 v;
  void main(){ v=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`;
const color = `vec3 ink(float t){return mix(leftInk,rightInk,clamp(t,0.,1.));}`;
const letters = `varying vec2 v;
  uniform sampler2D bitmap;
  uniform vec2 dims;
  uniform vec3 leftInk, rightInk;
  uniform float offset, span, opacity;
  ${color}
  void main(){
    vec2 p=v*dims-4.;
    vec2 q=(floor(p)+0.5)/(dims-8.);
    float a=texture2D(bitmap,q).r;
    float shadow=texture2D(bitmap,q+vec2(0.,2./(dims.y-8.))).r;
    float halo=0.;
    for(int i=-2;i<=2;i++)for(int j=-2;j<=2;j++){
      vec2 d=vec2(float(i),float(j));
      halo+=texture2D(bitmap,q+2.*d/(dims-8.)).r*exp(-dot(d,d)*0.4);
    }
    float coverage=max(max(a,shadow),halo*0.024);
    gl_FragColor=vec4(ink(offset+span*v.x)*(a>0.5?1.:shadow>0.5?0.22:0.75),coverage*opacity);
    #include <colorspace_fragment>
  }`;
const underline = `varying vec2 v;
  uniform float progress, opacity, bend, endY;
  uniform vec3 leftInk, rightInk;
  ${color}
  void main(){
    float x=v.x;
    float y=floor(v.y*30.)-9.-floor(4.*bend*x*(1.-x)+endY*x);
    float dist=max(abs(y)-1.-1.85*sin(3.14159*pow(x,0.78)),(x-progress)*270.);
    float shade=max(abs(y+2.)-1.8-1.85*sin(3.14159*x),(x-progress)*270.);
    float a=dist<=0.?1.:shade<=0.?0.76:0.105*exp(-dist/3.);
    gl_FragColor=vec4(ink(x)*(dist<=0.?1.:shade<=0.?0.15:0.7),opacity*a);
    #include <colorspace_fragment>
  }`;

export function noteHeading(ctx: SetupContext, title: string, note: boolean) {
  const { THREE, stage, params } = ctx;
  const d = refDurations(NOTE_SEG);
  const win = overlayWindows(stage.fps, num(params.inDuration, d.inDuration), num(params.hold, d.hold), num(params.outDuration, d.outDuration));
  const group = new THREE.Group();
  ctx.scene.add(group);
  const heading = new THREE.Group();
  group.add(heading);
  const colors = {
    leftInk: { value: new THREE.Color(note ? '#FF48FD' : '#00FF14') },
    rightInk: { value: new THREE.Color(note ? '#FF00EF' : '#91FF00') },
  };
  const opacity = { value: 1 }, progress = { value: 0 };
  const chars = new Intl.Segmenter('en', { granularity: 'grapheme' }).segment(title.trim());
  let width = 0;
  const glyphs = Array.from(chars, ({ segment: text }) => {
    const { data, width: w, height: h } = ctx.text.rasterize({ text, size: 5, cells: 2, font: { ...fontOf(params.font), bold: true } });
    const start = width;
    width += Math.max(1, w) * 2.34;
    // 留一圈透明像素，最近邻采样时描边不会把首末列延伸到整块平面。
    const pixels = new Uint8Array((w + 2) * (h + 2));
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) pixels[(h - y) * (w + 2) + x + 1] = data[y * w + x]! * 255;
    const bitmap = new THREE.DataTexture(pixels, w + 2, h + 2, THREE.RedFormat);
    bitmap.needsUpdate = true;
    const dims = new THREE.Vector2(w + 10, h + 10);
    const offset = { value: 0 }, span = { value: 0 };
    const material = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, vertexShader, fragmentShader: letters,
      uniforms: { ...colors, bitmap: { value: bitmap }, dims: { value: dims }, opacity, offset, span } });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(dims.x * 2.34, dims.y * 2.35), material);
    heading.add(mesh);
    return { mesh, material, offset, span, start, w, bitmap };
  });
  const geometry = new THREE.PlaneGeometry(1, 1);
  const lineInk = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, vertexShader, fragmentShader: underline,
    uniforms: { ...colors, opacity, progress, bend: { value: note ? 6 : 9 }, endY: { value: note ? -3 : 2 } } });
  const line = new THREE.Mesh(geometry, lineInk);
  const paper = new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, color: 0x000000 });
  const panel = new THREE.Mesh(geometry, paper);
  group.add(panel, line);
  return {
    group, width, win,
    place(w: number, h: number, x: number, baseline: number, lineX: number, lineY: number, length: number) {
      panel.position.set(w / 2, -h / 2, -2);
      panel.scale.set(w, h, 1);
      heading.position.set(x, -baseline, 0);
      heading.scale.x = Math.min(1, (w - x - 8) / Math.max(1, width));
      line.scale.set(length, 30, 1);
      line.position.set(lineX + length / 2, 6 - lineY, -1);
      for (const g of glyphs) {
        g.offset.value = (g.start - 11.7) / width;
        g.span.value = (g.w + 10) * 2.34 / width;
      }
      if (typeof params.sound === 'string') ctx.audio.cue(params.sound, timeAtRef(note ? 9 : 11, win, NOTE_SEG), { gain: num(params.volume, 0.3) });
    },
    update(t: number) {
      const f = refFrameAt(t, win, NOTE_SEG);
      const state = noteAt(f);
      group.visible = Math.min(t, win.duration - t) * stage.fps > 0.5 && state.fade > 0;
      paper.opacity = state.panel * (note ? 0.75 : 0.726);
      opacity.value = state.fade;
      progress.value = state.stroke;
      line.visible = width > 0 && state.stroke > 0;
      glyphs.forEach(({ mesh, start, w }, i) => {
        const scale = popAt(f, i, glyphs.length);
        mesh.visible = scale > 0;
        mesh.scale.setScalar(scale);
        mesh.position.set(start + w * 1.17, 14.1 * scale, 1);
      });
      return { f, fade: state.fade };
    },
    dispose() {
      for (const { mesh, material, bitmap } of glyphs) { mesh.geometry.dispose(); material.dispose(); bitmap.dispose(); }
      geometry.dispose(); paper.dispose(); lineInk.dispose();
    },
  };
}
