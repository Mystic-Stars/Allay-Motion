import type { TemplateModule } from '@allay/template-sdk';
import { fontOf, num, str } from '../../_lib/src/gui-kit';
import { refDurations, refFrameAt, timeAtRef } from '../../_lib/src/ref-track';
import { itemMap } from '../../_lib/src/split-item';
import { overlayWindows } from '../../_lib/src/timing';
import { completed, marginLayout, objectiveAt, SEG } from './layout';

// 文字、图标和底板共用局部坐标，收尾的波形遮罩也会切到字和物品。
const vertexShader = `varying vec2 p;
  void main(){p=position.xy;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`;
const fragmentShader = `varying vec2 p;
  uniform float wipe,angle,zoom,frame,done,hasMap;
  uniform sampler2D icon,head,body;
  uniform vec2 headSize,bodySize;
  float textAt(vec2 q,vec2 wh,sampler2D mask,float direction){
    if(frame<9.)return 0.;
    float enter=1.-smoothstep(5.,21.,frame-q.x*0.033);
    q.y+=direction*enter*(7.+q.x*0.33);
    vec2 uv=vec2(q.x/wh.x,0.5-q.y/wh.y);
    if(min(uv.x,uv.y)<0.||max(uv.x,uv.y)>=1.)return 0.;
    return texture2D(mask,uv).r;
  }
  void main(){
    vec2 d=abs(p)-vec2(161.,27.5);
    if(length(max(d,vec2(0.)))>14.)discard;
    if(0.5-p.y/83.>wipe+0.14*cos(p.x*0.052+frame*0.22))discard;
    vec3 c=mix(vec3(0.019,0.001,0.001),vec3(0.,0.016,0.),done);
    float x=mix(-106.,-114.,done);
    vec2 top=p-vec2(x,8.), bottom=p-vec2(-106.,-14.);
    float a=textAt(top,headSize,head,-1.);
    float b=textAt(bottom,bodySize,body,1.);
    c=mix(c,mix(vec3(1.,0.03,0.04),vec3(0.15,1.,0.004),done),a);
    c=mix(c,vec3(0.97),b);
    if(hasMap>0.5 && zoom>0.){
      vec2 offset=p-vec2(-142.,1.);
      vec2 uv=mat2(cos(angle),-sin(angle),sin(angle),cos(angle))*offset/(54.*zoom)+0.5;
      c+=vec3(0.002,0.04,0.047)*exp(-dot(offset,offset)/460.)*zoom;
      if(min(uv.x,uv.y)>0.&&max(uv.x,uv.y)<1.){
        vec4 tex=texture2D(icon,uv);
        c=mix(c,tex.rgb*1.22,tex.a);
      }
    }
    gl_FragColor=vec4(c,1.);
    #include <colorspace_fragment>
  }`;

const template: TemplateModule = {
  async setup(ctx) {
    const { THREE, scene, params, stage } = ctx;
    const d = refDurations(SEG);
    const win = overlayWindows(stage.fps, num(params.inDuration, d.inDuration), num(params.hold, d.hold), num(params.outDuration, d.outDuration));
    const line = str(params.line, '').trim();
    const minimal = params.minimal === true;
    const scale = 3 * num(params.scale, 1);
    const root = new THREE.Group();
    scene.add(root);
    if (typeof params.sound === 'string') for (const f of minimal ? [10] : [10, 70, 161]) ctx.audio.cue(params.sound, timeAtRef(f, win, SEG), { gain: num(params.volume, 0.3) });
    if (minimal) {
      const text = line ? ctx.text.create({ text: line, font: fontOf(params.font), align: 'left', size: 2.8 }) : null;
      const width = text?.width ?? 0;
      const fit = Math.min(scale, stage.width * 0.8 / (width + 32));
      const dock = marginLayout(width, stage.width / fit, params.side === 'right');
      const geometry = new THREE.PlaneGeometry(18, num(params.stroke, 3));
      const material = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, depthWrite: false });
      const rule = new THREE.Mesh(geometry, material);
      rule.position.x = dock.rule;
      root.add(rule);
      if (text) { text.object.position.x = dock.left; root.add(text.object); }
      root.scale.setScalar(fit);
      return {
        duration: win.duration, cutTime: null,
        update(t) {
          const pose = objectiveAt(refFrameAt(t, win, SEG));
          root.visible = Math.min(t, win.duration - t) * stage.fps > 0.5;
          root.position.y = stage.height / 2 - (pose.bottom - 40) * fit;
          material.opacity = Math.max(0, Math.min(1, pose.wipe));
          text?.setOpacity(material.opacity);
        },
        dispose() { geometry.dispose(); material.dispose(); },
      };
    }
    const mask = (key: string, font: string) => {
      const text = str(params[key], '').trim();
      const ink = ctx.text.rasterize({ text: text || ' ', font: { ...fontOf(params[font]), bold: true }, cells: 2, size: 2.25 });
      const w = Math.max(1, ink.width), h = Math.max(1, ink.height);
      const pixels = new Uint8Array(w * h);
      if (text) pixels.set(ink.data.map((v) => v * 255));
      const texture = new THREE.DataTexture(pixels, w, h, THREE.RedFormat);
      texture.needsUpdate = true;
      return { texture, size: new THREE.Vector2(Math.min(280, w * 1.11), 19) };
    };
    const pending = mask('pending', 'pendingFont'), complete = mask('complete', 'completeFont'), body = mask('line', 'font');
    const handle = await ctx.resources.item(str(params.icon, 'minecraft:diamond'));
    const map = handle.kind === 'item' ? itemMap(ctx, handle) : null;
    const block = map ? null : handle.single({ view: 'gui' });
    if (block) { block.position.set(-142, 1, 32); root.add(block); }
    const head = { value: pending.texture }, headSize = { value: pending.size };
    const done = { value: 0 }, frame = { value: 0 }, wipe = { value: 1 }, angle = { value: 0 }, zoom = { value: 0 };
    const geometry = new THREE.PlaneGeometry(350, 83);
    const material = new THREE.ShaderMaterial({ vertexShader, fragmentShader, transparent: true, depthWrite: false,
      uniforms: { done, frame, wipe, angle, zoom, head, headSize, body: { value: body.texture }, bodySize: { value: body.size }, icon: { value: map }, hasMap: { value: Number(!!map) } } });
    root.add(new THREE.Mesh(geometry, material));
    const fit = Math.min(scale, stage.width * 0.95 / 426);
    return {
      duration: win.duration, cutTime: null,
      update(t) {
        const f = refFrameAt(t, win, SEG), pose = objectiveAt(f);
        const changed = completed(refFrameAt(Math.round(t * stage.fps) / stage.fps, win, SEG));
        const heading = changed ? complete : pending;
        head.value = heading.texture;
        headSize.value = heading.size;
        frame.value = f;
        done.value = Number(changed);
        zoom.value = pose.icon;
        angle.value = pose.angle;
        wipe.value = pose.wipe;
        root.visible = Math.min(t, win.duration - t) * stage.fps > 0.5 && f < 163;
        root.position.set(pose.x * fit, stage.height / 2 - (pose.bottom - 41.5 * pose.scale) * fit, 0);
        root.scale.setScalar(fit * pose.scale);
        if (block) {
          block.scale.setScalar(42 * pose.icon * Math.max(0, Math.min(1, (pose.wipe - 0.24) * 2)));
          block.rotation.z = pose.angle;
        }
      },
      dispose() { material.dispose(); geometry.dispose(); for (const m of [pending, complete, body]) m.texture.dispose(); },
    };
  },
};
export default template;
