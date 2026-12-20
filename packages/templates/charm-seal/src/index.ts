import type { TemplateModule } from '@allay/template-sdk';
import { fontOf, num, str } from '../../_lib/src/gui-kit';
import { clipGlyph } from '../../_lib/src/clip-glyph';
import { showcase } from '../../_lib/src/showcase';
import { SEG, clamp, EMBERS, exposureAt, headingAt, identify, letterScale, rankFit, rowAt } from './layout';
import { lettering } from './lettering';
import { MASK, ROOM, RIM } from './surface';

const template: TemplateModule = {
  async setup(ctx) {
    const { params } = ctx;
    const s = showcase(ctx, SEG);
    const f = { value: 0 };
    const radius = { value: 0 };
    s.backdrop(MASK, { f, radius }, true);
    const viewport = { value: new ctx.THREE.Vector2(ctx.stage.width / s.fit, ctx.stage.height / s.fit) };
    const pose = { value: new ctx.THREE.Vector3() };
    const angle = { value: 0 };
    const exposure = { value: new ctx.THREE.Vector2() };
    s.backdrop(ROOM, { f, viewport, pose, angle, exposure });
    const tone = str(params.seal, '#82A5AD');
    const pivot = s.group(0, 0);
    const exhibit = async (key: 'intro' | 'item') => {
      const id = str(params[key], '').trim();
      const handle = id ? await ctx.resources.item(id, { optional: true }) : null;
      const holder = s.group(0, 0, 0, pivot);
      if (handle) {
        const model = handle.single({ view: 'model', glint: false });
        const standard = id === (key === 'intro' ? 'minecraft:iron_sword' : 'minecraft:netherite_sword');
        // 先把剑脊转到局部纵轴，再绕剑脊偏转，避免改变光带的轴线。
        const axis = s.group(0, 0, 0, holder);
        const face = s.group(0, 0, 0, axis);
        if (standard) {
          holder.rotation.z = -Math.PI / 4;
          axis.scale.set(.78, .971, 1);
          face.rotation.z = Math.PI / 4;
        }
        axis.rotation.y = -.32;
        model.scale.setScalar(205);
        face.add(model);
        const map = handle.kind === 'item' && model instanceof ctx.THREE.Mesh
          && model.material instanceof ctx.THREE.MeshBasicMaterial ? model.material.map : null;
        if (map) s.plane(face, 221, 221, 205 / 32 + .05, RIM, {
          tex: { value: map }, opening: { value: key === 'intro' }, standard: { value: standard },
        });
      } else if (id) s.label(holder, key, 0, 0, 16, 205, '#F3E9CC', 'center', '?', 'font');
      return holder;
    };
    const intro = await exhibit('intro');
    const item = await exhibit('item');
    const drawHeading = lettering(ctx, s);
    const tag = s.group(-165, -97);
    const rankAlpha = { value: 0 }, gemAlpha = { value: 0 };
    s.plane(tag, 72, 21, -2, `varying vec2 screen; uniform vec3 tint; uniform float rankAlpha;
      void main(){
        vec2 d=min(screen,1.-screen)*vec2(72.,21.);
        float rim=1.-step(1.3,min(d.x,d.y));
        gl_FragColor=vec4(tint*(1.19-.38*screen.y)+vec3(.13,.08,.12)*(rim+.26*step(.72,fract(screen.x-screen.y*.22))),rankAlpha);
        #include <colorspace_fragment>
      }`, { rankAlpha, tint: { value: new ctx.THREE.Color(tone === '#82A5AD' ? '#EF30BE' : tone) } });
    const gem = s.plane(s.root, 11, 12, 2, `varying vec2 screen; uniform float gemAlpha;
      void main(){vec2 p=screen-.5;
        if(abs(p.x)>.48-.68*max(0.,p.y+.08)||abs(p.x)-p.y>.73)discard;
        float light=step(0.,p.x)*step(0.,p.y)+step(p.x,0.)*step(p.y,0.);
        gl_FragColor=vec4(vec3(.08+.92*light),gemAlpha);
        #include <colorspace_fragment>
      }`, { gemAlpha });
    // 小号无衬线字在实拍时暗笔被背景吞没，直接用当前字体的字面覆盖率绘制。
    const rankText = str(params.rank, '').trim();
    const rankFont = fontOf(params.rankFont);
    const rank = s.keep(clipGlyph(ctx, {
      text: rankText || ' ', font: rankFont, size: 2, cells: 2,
      top: '#150422', bottom: '#10021B',
      shadow: rankFont.shadow ? { color: '#711057', offset: .55 } : null,
    }));
    rank.object.scale.setScalar(rankFit(rank.width, rank.height));
    rank.object.position.z = 2;
    rank.object.visible = !!rankText;
    tag.add(rank.object);
    const corners = s.keep(s.quads(8, null, 160));
    const rows = await Promise.all(['#DB19C4', '#717272', '#00AEEB'].map(async (color, i) => {
      const g = s.group(-273, -3 + 32.7 * i);
      s.plane(g, 26, 28, -19, `varying vec2 screen; uniform vec3 tint;
        void main(){vec2 d=abs(screen-.5);float t=max(d.x*1.17,d.x*.6+d.y);
        if(t>.5)discard;gl_FragColor=vec4(tint*(1.36-screen.y)+vec3(t>.43?.21:0.),1.);
        #include <colorspace_fragment>
        }`, { tint: { value: new ctx.THREE.Color(color) } });
      const icon = await s.item(g, `icon${i + 1}`, 15);
      if (params[`icon${i + 1}`] === ['minecraft:iron_sword', 'minecraft:iron_axe', 'minecraft:bow'][i]) {
        icon.traverse(node => {
          if (node instanceof ctx.THREE.Mesh && node.material instanceof ctx.THREE.MeshBasicMaterial) {
            node.material.color.multiplyScalar(i === 2 ? 3.2 : 5);
          }
        });
      }
      const value = num(params[`stat${i + 1}`], 35);
      const text = str(params[`label${i + 1}`], '');
      const content = value === 35 && !params.numbers ? text : `${text}  ${value}`;
      const line = s.group(i ? 24.5 : 22.5, i === 1 ? .35 : 1.4, 2, g);
      let x = 0;
      const letters = Array.from(new Intl.Segmenter('en', { granularity: 'grapheme' }).segment(content), ({ segment }) => {
        if (!segment.trim()) { x += 8; return null; }
        const glyph = s.label(line, 'font', x, 0, 2, 233, '#FFFFFF', 'center', segment, 'font');
        glyph.holder.position.x += glyph.line.width / 2;
        x += glyph.line.width + 2;
        return glyph.holder;
      });
      line.scale.x = Math.min(1, (params.numbers || value !== 35 ? 233 : 134.5) / Math.max(1, x));
      return (frame: number) => {
        const v = rowAt(frame, i);
        g.visible = v > 0;
        letters.forEach((glyph, j) => {
          if (!glyph) return;
          const scale = letterScale(v, j, letters.length);
          glyph.scale.setScalar(scale);
          // 字面从基线向上长，不能绕中线缩成一排点。
          glyph.position.y = -6.5 * (1 - scale);
        });
      };
    }));
    const wisps = s.group(0, 0, 0, pivot);
    const embers = Array.from({ length: EMBERS.count }, (_, i) => {
      const q = s.keep(s.quads(1, null, -110));
      wisps.add(q.object);
      q.rect(0, -1.5, -1, EMBERS.size, EMBERS.size * 0.67); q.color(0, EMBERS.color, 0.37 + 0.11 * (i % 6)); q.commit();
      return (frame: number) => {
        const t = (frame + i * 31) % EMBERS.life;
        const h = i * 43 % 268 - 134;
        const x = (i % 2 ? 1 : -1) * (12 + t * EMBERS.drift) + 11 * Math.sin(frame / 13 + i);
        q.object.position.set(x, h, -110);
        q.object.rotation.z = t * 0.13 + i;
        q.object.scale.setScalar(Math.sin(Math.PI * t / EMBERS.life) * (0.45 + i % 4 * 0.28));
      };
    });
    s.cue(4, 'moveSound', 'moveVolume'); s.cue(12); s.cue(32); s.cue(339, 'moveSound', 'moveVolume');
    return {
      duration: s.duration, cutTime: null, dispose: s.dispose,
      update(t) {
        const { f: frame, frame: center, visible } = s.sample(t);
        f.value = frame;
        s.root.visible = visible;
        const p = identify(frame);
        const light = exposureAt(frame);
        exposure.value.set(light.top, light.floor);
        radius.value = identify(center).radius;
        pivot.position.set(p.x, p.y, 0);
        pivot.rotation.z = p.angle;
        pivot.scale.setScalar(p.zoom);
        pose.value.set(p.x, -p.y, p.zoom);
        angle.value = p.angle + Math.PI / 4;
        wisps.rotation.z = -Math.PI / 4;
        intro.visible = center < 21 - 1e-6;
        item.visible = !intro.visible;
        drawHeading(frame);
        const score = headingAt(frame, 'score'), badge = headingAt(frame, 'rank');
        gem.position.set(-218, 102 - score.dy, 2);
        gemAlpha.value = score.opacity;
        tag.position.y = 97.5 - badge.dy;
        rankAlpha.value = badge.opacity;
        rank.setOpacity(badge.opacity);
        p.corners.forEach((v, i) => {
          const x = i === 0 || i === 3 ? 47 : 265;
          const y = i < 2 ? -142 : 137;
          corners.rect(i * 2, x, y, 12, 2); corners.rect(i * 2 + 1, x + (x > 100 ? 10 : 0), y - (y > 0 ? 10 : 0), 2, 12);
          for (const k of [0, 1]) corners.color(i * 2 + k, k ? '#FFFFFF' : tone, v * clamp((frame - 7) / 3) * clamp((31 - frame) / 14));
        });
        corners.commit();
        for (const draw of rows) draw(frame);
        for (const draw of embers) draw(frame);
      },
    };
  },
};
export default template;
