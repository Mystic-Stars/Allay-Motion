import type { TemplateModule } from '@allay/template-sdk';
import { countLabel } from '../../_lib/src/count-label';
import { frameTime } from '../../_lib/src/digit-slots';
import { fontOf, num, rgbOf, str } from '../../_lib/src/gui-kit';
import { refDurations, refFrameAt, timeAtRef } from '../../_lib/src/ref-track';
import { overlayWindows } from '../../_lib/src/timing';
import { barAt, crossings, SEG, xpAt } from './layout';

const template: TemplateModule = {
  async setup(ctx) {
    const { THREE, params, stage, scene } = ctx;
    const d = refDurations(SEG);
    const win = overlayWindows(stage.fps, num(params.inDuration, d.inDuration), num(params.hold, d.hold), num(params.outDuration, d.outDuration));
    const xp = { level: num(params.level, 4), carry: num(params.carry, 80), gain: num(params.gain, 50), unit: num(params.unit, 100) };
    const levels = params.levels === true;
    const fit = Math.min(num(params.scale, 1) * 3, stage.width / 420, stage.height / 130);
    const root = new THREE.Group();
    scene.add(root);
    const color = rgbOf(params.fill, '#FA29E7');
    const edge = { value: 0 }, radius = { value: 0 }, tip = { value: 0 };
    const geometry = new THREE.PlaneGeometry(440, 116);
    const material = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: { edge, radius, tip, ink: { value: new THREE.Color(color) } },
      vertexShader: `varying vec2 p;
        void main(){p=position.xy+vec2(160.,0.);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
      fragmentShader: `varying vec2 p;
        uniform float edge, radius, tip;
        uniform vec3 ink;
        void main(){
          vec2 q=floor(p/2.)*2.+1.;
          float r=length(q);
          float h=abs(q.y);
          float end=min(q.x,edge-q.x);
          float d=max(h-8.,max(-end,h-4.-end));
          float dist=min(d,r-radius);
          float glow=exp(-max(dist,0.)*0.145);
          bool filled=q.x<tip && tip>30.;
          vec3 c=(filled||r<radius+12.)?ink*0.36:vec3(0.003);
          float a=glow*0.82;
          if(d<=0.){
            a=1.; c=vec3(0.003);
            if(d<-3.){
              float band=mod(q.x-30.,28.6);
              float v=band<2.?0.46:(q.y>2.?1.35:(q.y< -2.?0.52:0.93));
              c=(filled?ink:vec3(0.024))*v;
            }
          }
          if(radius>0. && r<radius){
            a=1.; c=r>radius*0.82?ink*(q.y<0.?0.63:1.):vec3(0.034,0.009,0.058);
          }
          gl_FragColor=vec4(c,a);
          #include <colorspace_fragment>
        }`,
    });
    const strip = new THREE.Mesh(geometry, material);
    strip.position.x = 160;
    root.add(strip);
    const id = str(params.item, 'minecraft:diamond');
    const item = (await ctx.resources.item(id)).single({ view: 'gui' });
    item.position.set(0, 0, 34);
    root.add(item);
    const font = { ...fontOf(params.font), shadow: true };
    const text = str(params.label, '');
    const title = text ? ctx.text.create({ text, size: 2.4, align: 'left', color, font: { ...font, bold: true } }) : null;
    if (title) root.add(title.object);
    const rank = levels ? countLabel(ctx, 3, font, 2.2, '#FFE761') : null;
    const rest = levels ? countLabel(ctx, 2, font, 2, '#FFFFFF') : null;
    const unit = levels ? ctx.text.create({ text: `/${xp.unit}`, size: 2, align: 'left', color: '#FFFFFF', font }) : null;
    const info = new THREE.Group();
    if (rank && rest && unit) {
      rank.group.position.x = rank.width / 2;
      rest.group.position.x = rank.width + 8 + rest.width / 2;
      unit.object.position.x = rank.width + 8 + rest.width;
      info.add(rank.group, rest.group, unit.object);
      info.position.set(187, 24, 2);
      info.scale.setScalar(Math.min(1, 126 / (unit.object.position.x + unit.width)));
      root.add(info);
    }
    if (typeof params.sound === 'string') {
      const events = levels ? crossings(xp) : [];
      const times = new Set(events.map((f) => Math.ceil(timeAtRef(f, win, SEG) * stage.fps - 1e-7) / stage.fps));
      if (!times.size) times.add(timeAtRef(14, win, SEG));
      for (const time of times) ctx.audio.cue(params.sound, time, { gain: num(params.volume, 0.3) });
    }
    return {
      duration: win.duration, cutTime: null,
      update(t) {
        const f = refFrameAt(t, win, SEG);
        const pose = barAt(f);
        root.visible = f > 3 && Math.min(t, win.duration - t) * stage.fps > 0.5;
        if (!root.visible) return;
        root.scale.setScalar(fit * pose.scale);
        root.position.x = -161 * pose.scale * fit;
        radius.value = pose.radius;
        edge.value = pose.edge;
        const value = xpAt(refFrameAt(frameTime(t, stage.fps), win, SEG), xp);
        tip.value = 30 + 286 * (levels ? value.remainder / xp.unit : pose.progress);
        item.visible = pose.radius > 0;
        if (id === 'minecraft:diamond') {
          item.scale.set(0.88 * pose.radius, 1.92 * pose.radius, pose.radius);
          item.rotation.z = pose.tilt - 0.71;
        } else {
          item.scale.setScalar(pose.radius * 1.48);
          item.rotation.z = pose.tilt;
        }
        if (title) {
          title.object.position.set(35, 22, 1);
          title.object.scale.setScalar(Math.min(1, (levels ? 144 : 280) / Math.max(1, title.width)) * pose.radius / 30);
          title.object.rotation.z = pose.tilt;
        }
        info.visible = pose.edge > 250;
        rank?.show(value.level, 1, 'right');
        rest?.show(value.remainder, 1, 'right');
      },
      dispose() { geometry.dispose(); material.dispose(); },
    };
  },
};
export default template;
