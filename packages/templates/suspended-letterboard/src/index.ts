import type { TemplateModule } from '@allay/template-sdk';
import { fontOf, num, rgbOf, str } from '../../_lib/src/gui-kit';
import { refDurations, refFrameAt, timeAtRef } from '../../_lib/src/ref-track';
import { overlayWindows } from '../../_lib/src/timing';
import { hangingAt, SEG, suspension } from './layout';

const vertexShader = `varying vec2 p;
  void main(){p=position.xy; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`;
const fragmentShader = `varying vec2 p;
  uniform float halfWidth;
  uniform vec3 paper;
  void main(){
    vec2 q=abs(p)-vec2(halfWidth,38.5);
    float d=max(max(q.x,q.y),q.x+q.y+3.);
    vec3 c=paper+vec3(0.12,0.071,0.145)*exp(-dot(p/vec2(halfWidth*0.61,25.),p/vec2(halfWidth*0.61,25.)));
    if(d>-6.) c=d<-2.?vec3(0.045,0.006,0.22):vec3(0.009,0.003,0.03);
    float a=1.;
    if(d>0.){ c=vec3(0.012,0.007,0.04);a=0.56*exp(-length(max(q,vec2(0.)))/12.); }
    gl_FragColor=vec4(c,a);
    #include <colorspace_fragment>
  }`;
const chainShader = `varying vec2 p;
  uniform float lengthPx;
  void main(){
    float x=abs(p.x*8.);
    float y=mod((p.y+0.5)*lengthPx,20.);
    if(x>6.||(x<2.&&y>6.&&y<14.)||(x>2.&&(y<3.||y>17.))) discard;
    vec3 c=p.x<0.&&y<16.?vec3(0.1,0.15,0.29):vec3(0.023,0.036,0.095);
    gl_FragColor=vec4(c,1.);
    #include <colorspace_fragment>
  }`;

const template: TemplateModule = {
  async setup(ctx) {
    const { THREE, params, stage, scene } = ctx;
    const d = refDurations(SEG);
    const win = overlayWindows(stage.fps, num(params.inDuration, d.inDuration), num(params.hold, d.hold), num(params.outDuration, d.outDuration));
    const text = str(params.line, '').trim();
    const label = text ? ctx.text.create({ text, align: 'center', size: 4.28, font: fontOf(params.font) }) : null;
    const width = Math.max(160, 100 + (label?.width ?? 0));
    const fit = Math.min(3 * num(params.scale, 1), stage.width * 0.8 / width);
    const root = new THREE.Group(), plate = new THREE.Group();
    root.scale.setScalar(fit);
    root.position.y = stage.height / 2;
    scene.add(root);
    root.add(plate);
    const geometry = new THREE.PlaneGeometry(width + 96, 173);
    const material = new THREE.ShaderMaterial({ vertexShader, fragmentShader, transparent: true, depthWrite: false,
      uniforms: { halfWidth: { value: width / 2 }, paper: { value: new THREE.Color(rgbOf(params.back, '#17091C')) } } });
    plate.add(new THREE.Mesh(geometry, material));
    if (label) {
      label.object.position.set(2, 0, 2);
      plate.add(label.object);
    }
    const link = new THREE.PlaneGeometry(1, 1);
    const chains = [-1, 1].map((side) => {
      const lengthPx = { value: 1 };
      const ink = new THREE.ShaderMaterial({ vertexShader, fragmentShader: chainShader, uniforms: { lengthPx } });
      const chain = new THREE.Mesh(link, ink);
      root.add(chain);
      return { chain, ink, side, lengthPx };
    });
    if (typeof params.sound === 'string') for (const f of [27, 612]) ctx.audio.cue(params.sound, timeAtRef(f, win, SEG), { gain: num(params.volume, 0.3) });
    return {
      duration: win.duration, cutTime: null,
      update(t) {
        const f = refFrameAt(t, win, SEG);
        root.visible = f > 7 && f < 621 && Math.min(t, win.duration - t) * stage.fps > 0.5;
        const pose = hangingAt(f, num(params.rope, 56), num(params.swing, 0));
        plate.position.set(pose.x, -pose.top - 38.5 * pose.scale, 0);
        plate.scale.setScalar(pose.scale);
        for (const { chain, side, lengthPx } of chains) {
          const { dx, dy, x, y } = suspension(pose, width, side);
          chain.visible = dy > 0;
          lengthPx.value = Math.hypot(dx, dy);
          chain.position.set(x, y, -1);
          chain.scale.set(16, lengthPx.value, 1);
          chain.rotation.z = Math.atan2(dx, dy);
        }
      },
      dispose() { geometry.dispose(); material.dispose(); link.dispose(); for (const { ink } of chains) ink.dispose(); },
    };
  },
};
export default template;
