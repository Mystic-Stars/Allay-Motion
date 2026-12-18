import type { TemplateModule } from '@allay/template-sdk';
import { calendarItem } from '../../_lib/src/calendar-item';
import { countLabel } from '../../_lib/src/count-label';
import { frameTime } from '../../_lib/src/digit-slots';
import { fontOf, num, rgbOf, str } from '../../_lib/src/gui-kit';
import { lerpKeys, refDurations, refFrameAt, timeAtRef } from '../../_lib/src/ref-track';
import { overlayWindows } from '../../_lib/src/timing';
import { attendanceAt, FRONT, pageAt, SEG, STAMPS } from './layout';

// 以装订处为原点。前页和背页共享凹槽、投影和页边，背页不带徽章和装订环。
const paper = `varying vec2 p;
  uniform float flare, front, daily, binding;
  uniform vec3 accent;
  void main(){
    float y=p.y;
    float x=p.x/mix(1.,flare,clamp(y/212.,0.,1.));
    float ax=abs(x);
    vec3 c=vec3(0.);
    if(binding>0.5 && y<6. && y>=-16. && ax>44. && ax<210. && abs(mod(ax-58.,29.)-14.5)<4.){
      c=vec3(y < -3. ? 0.91 : 0.64);
    }else if(binding>0.5 && ax<37. && y>=-5. && y<73.){
      float d=min(37.-ax,min(y+5.,73.-y));
      c=accent*(d<3.?0.05:d<8.?1.3:d<13.?0.55:0.24);
      if(daily<0.5 && front>0.5){
        vec2 q=floor(vec2(x,y-31.)/4.);
        float gem=abs(q.x+0.5)+abs(q.y+0.5);
        if(gem<5.) c=gem>=4.?vec3(0.04,0.18,0.18):q.y<0.?vec3(0.72,1.,0.92):vec3(0.02,0.68,0.59);
      }
    }else if(ax<226. && y>=-2. && y<68.){
      float d=min(226.-ax,min(y+2.,68.-y));
      c=accent*(d<3.?0.11:d<8.?1.48:d<15.?0.96:0.48);
    }else if(ax<215. && y>=0. && y<218.){
      c=vec3(y>=212.||x>207.?0.085:x< -208.?1.:0.565);
      if(ax<201. && y>=84. && y<150.){
        float u=mod(x+201.,67.);
        c=vec3(u<4.||y<88.?0.09:u>63.||y>146.?1.:0.35);
      }
      if(ax<116. && y>=161. && y<204.) c=vec3(x< -114.||y<163.?0.004:x>114.||y>202.?1.:0.088);
    }else discard;
    gl_FragColor=vec4(c*(0.84+0.16*front),1.);
    #include <colorspace_fragment>
  }`;

const template: TemplateModule = {
  async setup(ctx) {
    const { THREE, params, stage, scene } = ctx;
    const d = refDurations(SEG);
    const win = overlayWindows(stage.fps, num(params.inDuration, d.inDuration), num(params.hold, d.hold), num(params.outDuration, d.outDuration));
    const before = num(params.before, 100), after = num(params.after, 45), day = num(params.day, 5);
    const daily = params.daily === true;
    const root = new THREE.Group();
    scene.add(root);
    const fit = Math.min(num(params.scale, 1) * 3, stage.width / 620, stage.height / 320);
    const geometry = new THREE.PlaneGeometry(600, 260);
    const pages = Array.from({ length: FRONT + 1 }, (_, i) => {
      const pivot = new THREE.Group();
      const flare = { value: 1 }, binding = { value: 0 };
      const material = new THREE.ShaderMaterial({
        transparent: true, depthWrite: false,
        uniforms: { binding, front: { value: Number(i === FRONT) }, flare, daily: { value: Number(daily) }, accent: { value: new THREE.Color(rgbOf(params.headerColor, '#B80038')) } },
        vertexShader: `varying vec2 p;
          void main(){p=vec2(position.x,100.-position.y);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
        fragmentShader: paper,
      });
      const mesh = new THREE.Mesh(geometry, material);
      mesh.position.y = -100;
      pivot.position.set(-11, 114, i);
      pivot.add(mesh);
      root.add(pivot);
      return { pivot, material, flare, binding };
    });
    const front = pages[FRONT]!.pivot;
    const font = { ...fontOf(params.font), shadow: true };
    const label = (key: string, x: number, y: number, size: number, width: number) => {
      const text = str(params[key], '');
      if (!text) return;
      const t = ctx.text.create({ text, font, align: 'center', size, color: '#FFFFFF' });
      t.object.position.set(x, -y, 3);
      t.object.scale.setScalar(Math.min(1, width / Math.max(t.width, 1)));
      front.add(t.object);
    };
    label('left', -124, 31, 1.92, 150);
    label('right', 124, 31, 1.92, 150);
    label('label', 21, 183, 2.1, 130);
    const count = countLabel(ctx, 3, font, 3.5, '#FFFFFF');
    count.group.position.set(-79, -183, 4);
    count.group.scale.setScalar(Math.min(1, 67 / count.width));
    front.add(count.group);
    const date = daily ? countLabel(ctx, 2, font, 3.8, '#FFFFFF') : null;
    if (date) {
      date.group.position.set(0, -32, 4);
      front.add(date.group);
    }
    const items: Awaited<ReturnType<typeof calendarItem>>[] = [];
    for (let i = 0; i < STAMPS.length; i++) {
      const id = str(params[`slot${i + 1}`], 'minecraft:diamond');
      const item = await calendarItem(ctx, id);
      if (id === 'minecraft:diamond') item.holder.rotation.z = -0.71;
      front.add(item.holder);
      items.push(item);
    }
    if (typeof params.sound === 'string') {
      for (const f of daily ? [87] : [9, 20, 38, 44, 49, 53, 57, 185]) {
        ctx.audio.cue(params.sound, timeAtRef(f, win, SEG), { gain: num(params.volume, 0.3) });
      }
    }
    return {
      duration: win.duration, cutTime: null,
      update(t) {
        const f = refFrameAt(t, win, SEG);
        const pose = pageAt(f, FRONT);
        root.visible = pose.scale > 0 && Math.min(t, win.duration - t) * stage.fps > 0.5;
        if (!root.visible) return;
        root.scale.setScalar(fit * pose.scale);
        pages.forEach(({ pivot, flare, binding }, i) => {
          const page = pageAt(f, i);
          pivot.visible = page.visible;
          pivot.scale.y = page.height;
          flare.value = i === FRONT ? page.flare : 1 + 0.22 * (1 - page.height);
          binding.value = Number(i === FRONT || (f <= 17 && !pageAt(f, i + 1).visible));
        });
        const state = attendanceAt(refFrameAt(frameTime(t, stage.fps), win, SEG), before, after, day, daily);
        count.show(state.count, 1, 'right');
        if (date) {
          date.show(state.date, 1, 'center');
          date.group.scale.y = attendanceAt(f, before, after, day, daily).flip;
        }
        items.forEach(({ holder }, i) => {
          const k = lerpKeys([[-0.5, 0], [0, 0.47], [1, 0.86], [2, 1.03], [4, 1]], f - STAMPS[i]!);
          holder.visible = k > 0;
          holder.position.set((i - 2.5) * 67 * (1 + (pose.flare - 1) * 117 / 212), -117, 45);
          if (params[`slot${i + 1}`] === 'minecraft:diamond') holder.scale.set(0.24 * k, 0.53 * k, 0.4 * k);
          else holder.scale.setScalar(0.405 * k);
        });
      },
      dispose() {
        for (const page of pages) page.material.dispose();
        for (const item of items) item.dispose();
        geometry.dispose();
      },
    };
  },
};
export default template;
