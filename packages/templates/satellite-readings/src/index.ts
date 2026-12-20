import type { TemplateModule } from '@allay/template-sdk';
import { fontOf, num, str } from '../../_lib/src/gui-kit';
import { itemMap } from '../../_lib/src/split-item';
import { clipGlyph } from '../../_lib/src/clip-glyph';
import { showcase } from '../../_lib/src/showcase';
import { SEG, aperture, clamp, MOTES, readingAt, star, tagAt } from './layout';
import { MASK, ROOM } from './surface';

const template: TemplateModule = {
  async setup(ctx) {
    const { params } = ctx;
    const s = showcase(ctx, SEG);
    const f = { value: 0 };
    const span = { value: 0 };
    s.backdrop(MASK, { f, span }, true);
    s.backdrop(ROOM, { f });
    const radius = num(params.radius, 72);
    const id = str(params.item, '');
    const handle = id === 'minecraft:nether_star' ? await ctx.resources.item(id, { optional: true }) : null;
    const map = handle?.kind === 'item' ? itemMap(ctx, handle) : null;
    const item = map ? s.group(0, 0) : await s.item(s.root, 'item', 277);
    if (map) {
      // 厚面只沿资源栈里的轮廓向下延展。自选的其他展品保持原有材质。
      s.plane(item, 277, 277, 0, `varying vec2 screen; uniform sampler2D tex; uniform float f;
        void main(){
          vec2 uv=vec2(screen.x,1.-screen.y);
          vec4 base=texture2D(tex,uv);
          float side=0.;
          if(base.a<.5){
            for(int k=1;k<=18;k++){
              vec2 ray=uv+float(k)*vec2(-.45,1.)/277.;
              if(texture2D(tex,ray).a>.5){side=float(k);break;}
            }
            if(side==0.)discard;
          }
          float value=dot(base.rgb,vec3(.3,.59,.11));
          vec3 c=mix(vec3(.148,.123,.304),vec3(1.,.96,1.),smoothstep(.065,.83,value));
          if(base.r>base.b+.19)c=vec3(1.);
          if(max(abs(uv.x-.5),abs(uv.y-.5))<.03125)c=vec3(.975,.54,.985);
          if(side>0.)c=mix(vec3(.024,.016,.048),vec3(.004,.002,.012),side/18.);
          float cut=abs(dot(screen-.5,vec2(277.,222.))-(f-61.)*15.);
          float flash=1.-smoothstep(33.,71.,cut);
          c+=vec3(1.,.08,.85)*flash+vec3(1.)*(1.-smoothstep(0.,47.,cut));
          gl_FragColor=vec4(c,1.);
          #include <colorspace_fragment>
        }`, { tex: { value: map }, f });
    }
    const titleFont = fontOf(params.titleFont);
    const title = s.group(-194, -65, 4);
    const heading = str(params.title, '').trim();
    const limit = heading === 'Item' ? 115 : 240;
    const line = ctx.text.create({ text: heading || ' ', color: '#EAE5FF', size: 5.15,
      font: { ...titleFont, shadow: false }, align: 'left' });
    const fit = Math.min(1, limit / Math.max(1, line.width));
    line.object.position.x = -57;
    line.object.scale.set(fit * 1.035, fit * 1.09, 1);
    title.add(line.object);
    if (titleFont.shadow) {
      const shade = s.keep(clipGlyph(ctx, { text: heading || ' ', font: titleFont, size: 5.15, cells: 2,
        top: '#C4A3DE', bottom: '#87789F', shadow: null }));
      shade.object.position.set(-55 + shade.width * fit * 1.035 / 2, -3, -1);
      shade.object.scale.set(fit * 1.035, fit * 1.09, 1);
      shade.setOpacity(.35);
      title.add(shade.object);
    }
    const rows = [0, 1, 2].map(i => {
      const row = s.group(0, 0);
      const pin = s.group(0, 0, 0, row); pin.rotation.z = Math.PI / 4;
      const ink = s.keep(s.quads(2, null)); pin.add(ink.object);
      ink.rect(0, -4.6, -4.6, 9.2, 9.2); ink.color(0, '#FFE8FC');
      ink.rect(1, -3.6, -3.6, 7.2, 7.2); ink.color(1, '#E142C5'); ink.commit();
      const value = num(params[`value${i + 1}`], 42);
      const text = str(params[`label${i + 1}`], '');
      const alpha = { value: 0 };
      s.plane(row, 32, 32, -.5, `varying vec2 screen; uniform float alpha;
        void main(){float d=abs(screen.x-.5)+abs(screen.y-.5);
          gl_FragColor=vec4(.94,.62,.91,alpha*(1.-smoothstep(.006,.039,abs(d-.438))));
        }`, { alpha });
      const plain = value === 42 && !params.numbers;
      const copy = plain ? text : `${text}  ${value}`;
      const chars = Array.from(new Intl.Segmenter('en', { granularity: 'grapheme' }).segment(copy), part => part.segment);
      const line = s.group(16, 1.1, 2, row);
      let width = 0;
      const letters = chars.map((ch, j) => {
        if (!ch.trim()) { width += 5; return null; }
        const glyph = s.label(line, 'font', width, 0, 1.42, 90, '#FFFFFF', 'left', ch, 'font');
        width += glyph.line.width + 1.42;
        return (frame: number) => {
          const p = readingAt(frame, i, j, chars.length);
          glyph.line.setOpacity(p.opacity);
          glyph.holder.position.y = -p.drop;
        };
      });
      line.scale.x = Math.min(1.1, (plain && text === `Description ${i + 1}` ? 90 : 188) / Math.max(1, width - 1.42));
      return (frame: number) => {
        const pose = tagAt(frame, i, radius);
        row.position.set(pose.x - 320, 180 - pose.y, 0);
        pin.scale.setScalar(pose.size);
        alpha.value = .45 * pose.ring;
        for (const draw of letters) draw?.(frame);
      };
    });
    const sparks = Array.from({ length: MOTES.count }, (_, i) => {
      const chip = s.keep(s.quads(1, null, -150));
      const size = MOTES.size * (0.42 + 0.67 * (i % 5) / 4);
      chip.rect(0, -size / 2, -size / 2, size, size); chip.color(0, MOTES.color, 0.15 + i % 4 * 0.085); chip.commit();
      return (frame: number) => {
        const t = (frame + i * 53) % MOTES.life;
        chip.object.position.set((i * 137 % 574) - 243 + 17 * Math.sin(i + frame / 22), t * MOTES.speed - 218, -150);
        chip.object.rotation.z = frame * 0.028 + i;
      };
    });
    for (const at of [14, 194, 211]) s.cue(at, 'moveSound', 'moveVolume');
    s.cue(33); s.cue(54);
    return {
      duration: s.duration, cutTime: null, dispose: s.dispose,
      update(t) {
        const { f: frame, frame: center, visible } = s.sample(t);
        f.value = frame;
        s.root.visible = visible;
        const p = star(frame, radius);
        span.value = aperture(center);
        item.scale.setScalar(p.scale);
        item.position.set(p.x - 320, 180 - p.y, 0);
        item.rotation.set(p.pitch, p.yaw, p.roll);
        if (map) {
          // 对局部轴校正投影，保留物品自身的厚度与旋转。每次都从原始姿态重算。
          item.matrixAutoUpdate = false;
          item.updateMatrix();
          const e = item.matrix.elements;
          for (const j of [0, 4, 8]) {
            const x = e[j]!, y = e[j + 1]!;
            e[j] = p.xx * x - p.xy * y;
            e[j + 1] = -p.yx * x + p.yy * y;
          }
        }
        const bounce = Math.exp(-(((frame - 22) / 8) ** 2));
        title.scale.setScalar(clamp((frame - 6) / 8) * (1 + .1 * bounce));
        title.rotation.z = .045 * bounce;
        title.position.y = 63.5 + 5 * bounce;
        for (const draw of rows) draw(frame);
        for (const draw of sparks) draw(frame);
      },
    };
  },
};
export default template;
