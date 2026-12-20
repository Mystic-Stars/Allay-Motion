import type { TemplateModule } from '@allay/template-sdk';
import { fontOf, num, str } from '../../_lib/src/gui-kit';
import { showcase } from '../../_lib/src/showcase';
import { SEG, clamp, leader, noteAt, smokeProfile, specimen } from './layout';
import { blockHeading } from './heading';
import { LETTERING, MASK, ROOM } from './surface';

const template: TemplateModule = {
  async setup(ctx) {
    const { params } = ctx;
    const s = showcase(ctx, SEG);
    const f = { value: 0 }, smokeFrame = { value: 0 };
    const edge = { value: -52 };
    const upper = { value: new ctx.THREE.Vector3() };
    const lower = { value: new ctx.THREE.Vector3() };
    s.backdrop(MASK, { f: smokeFrame, edge, upper, lower }, true);
    s.backdrop(ROOM, { f, edge });
    // 整幅内容一起从左侧推出，擦除直边与画面共用同一条轨迹。
    const stage = s.group(0, 0);
    const model = await s.item(stage, 'item', 201, false);
    const page = s.group(110, -9, 0, stage);
    s.plane(page, 287, 284, -90, `varying vec2 screen;
      void main(){vec2 q=abs(screen-.5);vec2 d=(.5-q)*vec2(287.,284.);
        float inset=screen.y<.5?9.*(1.-screen.x):7.*(1.-screen.x);
        if((d.x<15.&&d.y<15.+inset)||d.y<inset)discard;
        float shine=exp(-abs(screen.x-.73)*6.)*smoothstep(.35,1.,screen.y);
        vec3 c=mix(vec3(.008,.005,.008),vec3(.015,.004,.014),screen.y);
        c+=vec3(.016,.006,.012)*shine;
        gl_FragColor=vec4(c,.925);
        #include <colorspace_fragment>
      }`, {});
    const { THREE } = ctx;
    const titles = ['heading', 'name'].map((key, i) => {
      const font = fontOf(params.titleFont);
      const text = str(params[key], '').trim() || ' ';
      const face = blockHeading(text, font);
      const bmp = face ?? ctx.text.rasterize({ text, font, size: 1, cells: 2 });
      const data = face?.data ?? bmp.data.map((a, j) => a || (j % bmp.width && bmp.data[j - 1] && !bmp.data[j + 1]) ? 255 : 0);
      const tex = s.keep(new THREE.DataTexture(data.length ? data : new Uint8Array(1), Math.max(1, bmp.width), Math.max(1, bmp.height), THREE.RedFormat));
      tex.minFilter = tex.magFilter = THREE.NearestFilter;
      tex.needsUpdate = true;
      const extent = new THREE.Vector2(i ? 215 : 74, face ? (i ? 35 : 11) : (i ? 40 : 13));
      const progress = { value: 0 };
      const title = s.plane(page, extent.x + 18, extent.y + 16, 2, LETTERING, {
        ink: { value: tex }, green: { value: Boolean(i) }, extent: { value: extent }, progress,
      });
      title.position.set(i ? -4 : -2, i ? (face ? 65.5 : 64) : 90.5, 2);
      return (frame: number) => { progress.value = clamp((frame - (i ? 24 : 25)) / (i ? 15 : 10)); };
    });
    const reach = num(params.reach, 82);
    const wires = s.keep(s.quads(8, null, 25));
    stage.add(wires.object);
    const notes = ['topNote', 'bottomNote'].map((key, i) => {
      const text = str(params[key], '');
      const group = s.group(-124, i ? 56 : -5, 2, page);
      const lines = text.split('\n').slice(0, i ? 3 : 2);
      const segmenter = new Intl.Segmenter('en', { granularity: 'grapheme' });
      const head = s.group(0, -18, 1, group);
      let advance = 0;
      const header = i ? Array.from(segmenter.segment(str(params.abilities, '').trim()), ({ segment }) => {
        const glyph = s.label(head, 'abilities', advance, 0, 1.55, 238, '#FFFFFF', 'left', segment, 'font');
        advance += segment.trim() ? glyph.line.width + 1.55 : 6;
        return glyph.holder;
      }) : [];
      head.scale.x = Math.min(1, 238 / Math.max(1, advance));
      const rows = lines.map((row, j) => {
        const line = s.group(i ? 13 : 0, i ? [0, 13, 32][j]! : j * 15, 1, group);
        const accent = !i && j === 1 ? row.indexOf('by the ') : -1;
        let x = 0;
        const letters = Array.from(segmenter.segment(row), ({ segment, index }) => {
          if (!segment.trim()) { x += 6; return null; }
          const color = i ? j === 2 ? '#FB79F7' : '#F9F53E' : accent >= 0 && index >= accent ? '#EC4DCB' : '#FFFFFF';
          const glyph = s.label(line, key, x, 0, 1.52, 248, color, 'left', segment, 'font');
          x += glyph.line.width + 1.52;
          return glyph.holder;
        });
        const limit = i ? [231, 211, 161][j]! : j ? 226 : 248;
        line.scale.x = Math.min(1, limit / Math.max(1, x - 1.52));
        if (i && j !== 1 && row.trim()) {
          const marker = s.group(-9, 0, 1, line);
          marker.rotation.z = Math.PI / 4;
          const dot = s.keep(s.quads(1, null));
          marker.add(dot.object);
          dot.rect(0, -3, -3, 6, 6); dot.color(0, j ? '#F679AA' : '#FFDD64'); dot.commit();
        }
        return (frame: number) => {
          const amount = i ? noteAt(frame, j + 1) : clamp((frame - 35 - j * 8) / (j ? 12 : 10));
          line.visible = amount > 0;
          letters.forEach((glyph, k) => {
            if (glyph) glyph.scale.setScalar(clamp((amount * (letters.length + 8) - k) / 8));
          });
        };
      });
      return (frame: number) => {
        const p = leader(frame, i === 0, reach, text);
        group.visible = Boolean(text.trim());
        const reveal = noteAt(frame, 0);
        header.forEach((glyph, k) => glyph.scale.setScalar(clamp((reveal * (header.length + 2) - k) / 2)));
        for (const draw of rows) draw(frame);
        const alpha = p.shown && (params.wires || reach !== 82) ? 1 : 0;
        wires.rect(i * 2, p.x, p.y, p.end - p.x, 1); wires.color(i * 2, '#96FFC2', alpha);
        wires.rect(i * 2 + 1, p.x - 2, p.y - 2, 5, 5); wires.color(i * 2 + 1, '#FFFFFF', alpha);
        const y = i ? 46 : -14;
        wires.rect(4 + i, p.end, Math.min(y, p.y), 1, Math.abs(y - p.y) + 1);
        wires.rect(6 + i, p.end, y, -19 - p.end, 1);
        for (const j of [4, 6]) wires.color(j + i, '#96FFC2', alpha);
      };
    });
    for (const at of [25, 48, 63, 75, 85, 100]) s.cue(at);
    s.cue(17, 'moveSound', 'moveVolume'); s.cue(296, 'moveSound', 'moveVolume');
    return {
      duration: s.duration, cutTime: null, dispose: s.dispose,
      update(t) {
        const { f: frame, frame: center, visible } = s.sample(t);
        const maskFrame = Math.round(center);
        f.value = frame;
        smokeFrame.value = maskFrame;
        s.root.visible = visible;
        const p = specimen(frame);
        edge.value = p.edge;
        const bands = smokeProfile(maskFrame);
        upper.value.set(bands[0]!, bands[1]!, bands[2]!);
        lower.value.set(bands[3]!, bands[4]!, bands[5]!);
        model.position.set(p.x, -p.y, 0); model.rotation.z = p.angle;
        model.scale.setScalar(p.scale);
        stage.position.x = p.edge;
        page.position.y = 9 - p.lift;
        for (const draw of titles) draw(frame);
        for (const draw of notes) draw(frame);
        wires.commit();
      },
    };
  },
};
export default template;
