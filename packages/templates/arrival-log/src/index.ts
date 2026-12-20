import type { TemplateModule } from '@allay/template-sdk';
import { fontOf, num, str } from '../../_lib/src/gui-kit';
import { refDurations, refFrameAt, timeAtRef } from '../../_lib/src/ref-track';
import { overlayWindows } from '../../_lib/src/timing';
import { ARRIVALS, LINE, logAt, SEG, SOUNDS } from './layout';

const vertexShader = `varying vec2 p;
  void main(){p=position.xy*vec2(1.,-1.);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`;
const fragmentShader = `varying vec2 p;
  uniform sampler2D nameInk, verbInk;
  uniform vec2 nameSize, verbSize, box, offset;
  uniform float nextLine, alpha, clipTop, clipBottom;
  float maskAt(sampler2D ink,vec2 size,vec2 q){
    if(min(q.x,q.y)<0.||q.x>=size.x||q.y>=size.y)return 0.;
    return texture2D(ink,q/size).r;
  }
  float label(vec2 q){
    vec2 v=nextLine>0.?vec2(0.,nextLine):vec2(nameSize.x+7.,0.);
    return max(maskAt(nameInk,nameSize,q),maskAt(verbInk,verbSize,q-v));
  }
  void main(){
    vec2 q=p+box*0.5;
    vec2 at=q+offset;
    if(at.y<clipTop||at.y>=clipBottom||at.x<0.)discard;
    q-=vec2(2.8,2.65);
    float a=label(q),shadow=label(q-vec2(1.6));
    vec3 color=mix(vec3(0.057,0.041,0.001)*shadow,vec3(1.,.82,.005),a);
    gl_FragColor=vec4(color,alpha*mix(.744,1.,max(a,shadow)));
    #include <colorspace_fragment>
  }`;

const template: TemplateModule = {
  async setup(ctx) {
    const { THREE, params, stage } = ctx;
    const d = refDurations(SEG);
    const win = overlayWindows(stage.fps, num(params.inDuration, d.inDuration), num(params.hold, d.hold), num(params.outDuration, d.outDuration));
    const count = num(params.count, 14), rows = num(params.visibleRows, 10);
    const root = new THREE.Group();
    const fit = Math.min(3 * num(params.scale, 1), stage.width * 0.94 / 314, stage.height / 360);
    root.scale.setScalar(fit);
    root.position.set(-stage.width / 2, -stage.height / 2 + 360 * fit, 0);
    ctx.scene.add(root);
    function mask(key: string, font: string) {
      const text = str(params[key], '').trim();
      const bitmap = ctx.text.rasterize({ text: text || ' ', font: fontOf(params[font]), size: 1.57, cells: 2, maxWidth: 302 });
      const w = Math.max(1, bitmap.width), h = Math.max(1, bitmap.height);
      const texture = new THREE.DataTexture(text ? bitmap.data.map((a) => a * 255) : new Uint8Array(w * h), w, h, THREE.RedFormat);
      texture.minFilter = texture.magFilter = THREE.LinearFilter;
      texture.needsUpdate = true;
      const size = new THREE.Vector2(text ? Math.min(w * .785, 302) : 0, text ? h * .785 : 0);
      return { texture, size };
    }
    const verb = mask('verb', 'font');
    const lines = Array.from({ length: count }, (_, i) => {
      const key = `name${i + 1}`;
      const name = mask(key, key + 'Font');
      const next = name.size.x + verb.size.x + 7 > 302 && verb.size.x ? Math.ceil(name.size.y / LINE) * LINE : 0;
      const height = LINE * Math.max(1, Math.ceil(Math.max(name.size.y, next + verb.size.y) / LINE));
      const geometry = new THREE.PlaneGeometry(309, height);
      const offset = new THREE.Vector2();
      const alpha = { value: 0 }, clipTop = { value: 0 }, clipBottom = { value: 344 };
      const material = new THREE.ShaderMaterial({ vertexShader, fragmentShader, transparent: true, depthWrite: false, uniforms: {
        nameInk: { value: name.texture }, verbInk: { value: verb.texture }, nameSize: { value: name.size }, verbSize: { value: verb.size },
        nextLine: { value: next }, box: { value: new THREE.Vector2(309, height) }, offset: { value: offset }, alpha, clipTop, clipBottom,
      } });
      const mesh = new THREE.Mesh(geometry, material);
      root.add(mesh);
      return { height, mesh, alpha, clipTop, clipBottom, offset, dispose() { name.texture.dispose(); geometry.dispose(); material.dispose(); } };
    });
    const heights = lines.map((line) => line.height);
    if (typeof params.sound === 'string') {
      for (const f of SOUNDS) if (f <= ARRIVALS[count - 1]! + 11) ctx.audio.cue(params.sound, timeAtRef(f, win, SEG), { gain: num(params.volume, 0.3) });
    }
    return {
      duration: win.duration, cutTime: null,
      update(t) {
        root.visible = Math.min(t, win.duration - t) * stage.fps > 0.5;
        for (const pose of logAt(refFrameAt(t, win, SEG), heights, rows)) {
          const line = lines[pose.index]!;
          line.mesh.visible = pose.visible;
          line.offset.set(pose.x + 5, pose.y);
          line.mesh.position.set(pose.x + 159.5, -pose.y - line.height / 2, 0);
          line.alpha.value = pose.alpha;
          line.clipTop.value = pose.top;
          line.clipBottom.value = pose.bottom;
        }
      },
      dispose() { for (const line of lines) line.dispose(); verb.texture.dispose(); },
    };
  },
};
export default template;
