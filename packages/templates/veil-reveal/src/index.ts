import type { TemplateModule } from '@allay/template-sdk';
import { num, str } from '../../_lib/src/gui-kit';
import { showcase } from '../../_lib/src/showcase';
import { itemMap } from '../../_lib/src/split-item';
import { SEG, clamp, DUST, keyAt, unveiling } from './layout';
import { neon } from './neon';

const template: TemplateModule = {
  async setup(ctx) {
    const { params, THREE } = ctx;
    const s = showcase(ctx, SEG);
    const lift = num(params.lift, 60);
    const group = s.group(0, 0);
    const bounds = { value: new THREE.Vector3() };
    const frameShader = `varying vec2 screen; uniform vec3 bounds; uniform bool cover; uniform vec3 tint;
      void main(){vec2 p=(screen-.5)*vec2(668.,376.);
        vec2 d=bounds.xy*.5-abs(p);
        float k=min(min(d.x,d.y),max(d.x,d.y)-7.);
        float hem=bounds.z+3.*sin(p.x*.121)-.06*p.x;
        if(k<0.||(cover&&(abs(p.x)>132.||p.y>hem)))discard;
        vec2 q=abs(fract(p/(bounds.y*.109)+.5)-.5);
        float grid=1.-smoothstep(.008,.033,min(q.x,q.y));
        float y=screen.y;
        float light=exp(-abs(p.x)/73.);
        float open=clamp((bounds.x-446.)/194.,0.,1.);
        vec3 c=mix(vec3(10.,1.,30.),vec3(15.,2.,78.),y)+vec3(4.,3.,26.)*light;
        c+=open*mix(vec3(6.,2.,31.),vec3(0.,0.,14.),y);
        c+=vec3(4.,0.,19.)*exp(-abs(p.y)/119.-abs(p.x)/178.);
        c+=grid*vec3(4.,3.,13.)*(.19+.65*y);
        c+=vec3(7.,3.,10.)*exp(-abs(p.x+134.)/102.)*y;
        if(k>6.+open&&k<8.+open)c+=vec3(34.,12.,117.)*(.72+.4*screen.x);
        gl_FragColor=vec4(pow((c/255.+.055)/1.055,vec3(2.4)),1.);
        if(cover)gl_FragColor.rgb=mix(gl_FragColor.rgb,tint,.55*exp(-abs(p.y-hem)));
        #include <colorspace_fragment>
      }`;
    const tint = { value: new THREE.Color(str(params.cloth, '#506472')) };
    s.plane(group, 668, 376, -300, frameShader, { bounds, tint, cover: { value: false } });
    s.plane(group, 668, 376, 560, `varying vec2 screen; uniform vec3 bounds;
      void main(){vec2 d=bounds.xy*.5-abs((screen-.5)*vec2(668.,376.));
      if(min(min(d.x,d.y),max(d.x,d.y)-7.)>=0.)discard;gl_FragColor=vec4(0.);}`, { bounds }, true);
    const titles = [neon(ctx, s, group, 'label', -90, 208, 27), neon(ctx, s, group, 'unknown', 20, 41, 47),
      neon(ctx, s, group, 'name', -46, 409, 68), neon(ctx, s, group, 'suffix', 41, 263, 68)];
    const keyItems = await Promise.all([0, 1].map(async i => {
      const holder = s.group(i ? 127 : -130, 10, 0, group);
      const key = await s.item(holder, `key${i + 1}`, 105);
      const note = s.label(holder, `note${i + 1}`, 0, 93, 1.72, 114, '#FFFFFF', 'center', undefined, 'font');
      note.holder.scale.x = 1.32;
      return { holder, key, note };
    }));
    const id = str(params.item, '').trim();
    const handle = id ? await ctx.resources.item(id, { optional: true }) : null;
    const relic = s.group(0, 0, 0, group);
    if (handle) relic.add(handle.single({ view: 'gui', glint: false }));
    else s.label(relic, 'font', 0, 0, .09, 1, '#FFFFFF', 'center', '?', 'font');
    const map = handle?.kind === 'item' ? itemMap(ctx, handle) : null;
    const turn = { value: 0 };
    // 布色仅落在展品轮廓内。无平面贴图时复用底板的颜色和网格盖住方块或问号。
    const covers = map ? [-1, 1].map(side => {
      const cloth = s.plane(relic, 1, 1, .036 * side, `varying vec2 screen;
        uniform sampler2D tex;uniform vec3 bounds,tint;uniform float turn,side;
        void main(){
          vec2 uv=vec2(side<0.?1.-screen.x:screen.x,1.-screen.y);
          if(texture2D(tex,uv).a<.5)discard;
          vec2 p=vec2(uv.x-.5,screen.y-.5)*211.;
          float y=p.y*cos(turn)-p.x*sin(turn);
          float edge=bounds.z+3.*sin(p.x*.121);
          if(y>edge)discard;
          gl_FragColor=vec4(tint*(.054+.48*exp(-abs(y-edge)*.8)),1.);
          #include <colorspace_fragment>
        }`, { bounds, turn, side: { value: side }, tex: { value: map }, tint });
      if (side < 0) cloth.rotation.y = Math.PI;
      return cloth;
    }) : [s.plane(group, 668, 376, 270, frameShader, { bounds, tint, cover: { value: true } })];
    const border = s.keep(s.quads(4, null, -185)); group.add(border.object);
    const dots = s.keep(s.quads(DUST.count, null, -151)); group.add(dots.object);
    for (const at of [72, 81, 90, 99, 107]) s.cue(at);
    for (const at of [18, 238, 391]) s.cue(at, 'moveSound', 'moveVolume');
    return {
      duration: s.duration, cutTime: null, dispose: s.dispose,
      update(t) {
        const { f: frame, frame: center, visible } = s.sample(t);
        const p = unveiling(frame, lift);
        s.root.visible = visible && p.width > 0 && center < 410;
        group.position.y = -p.drop;
        bounds.value.set(p.width, p.height, p.edge);
        for (const draw of titles) draw(frame);
        const zoom = clamp((p.width - 446) / 211);
        keyItems.forEach(({ holder, key, note }, i) => {
          const pose = keyAt(frame, i === 1, p.width);
          holder.position.x = pose.x;
          key.rotation.z = pose.angle;
          note.line.setOpacity(pose.note);
          holder.scale.setScalar(clamp((frame - 12 - 2 * i) / 10));
        });
        relic.visible = p.exposed > 0;
        relic.scale.setScalar(211 * p.scale);
        turn.value = .95 - 1.085 * clamp((frame - 227) / 42);
        relic.rotation.set(0, p.yaw - Math.PI, turn.value);
        for (const cloth of covers) cloth.visible = p.exposed > 0 && p.exposed < 1;
        for (let i = 0; i < 4; i++) {
          const a = clamp((frame - 50 - 9 * i) / 19) * clamp((237 - frame) / 14);
          border.rect(i, i === 1 ? 47 : -48, i === 2 ? 104 : -64, i % 2 ? 1 : 96 * a, i % 2 ? 169 * a : 1);
          border.color(i, '#D7CFFF', a * (1 - zoom) * .72);
        }
        border.commit();
        for (let i = 0; i < DUST.count; i++) {
          const age = (frame + i * 17) % DUST.travel;
          dots.rect(i, (i * 131) % 419 - 210, (i * 81) % 166 - age, DUST.size, DUST.size);
          dots.color(i, DUST.color, Math.sin(Math.PI * age / DUST.travel) * .63);
        }
        dots.commit();
      },
    };
  },
};
export default template;
