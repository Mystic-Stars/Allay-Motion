import type { FontStyle, SetupContext, TemplateModule } from '@allay/template-sdk';
import { fontOf, num, str } from '../../_lib/src/gui-kit';
import { enchantmentFont } from '../../_lib/src/enchantment-book';
import { showcase } from '../../_lib/src/showcase';
import { SEG, clamp, contour, inscriptionAt, plaque, shaftProjection } from './layout';
import { tridentFinish } from './finish';

type Texture = InstanceType<SetupContext['THREE']['Texture']>;

// 此卡只有一个字体参数。未选内嵌字体时引擎不会预载它，缺图集则走始终可用的默认字形链。
export async function inscriptionFont(ctx: Parameters<typeof enchantmentFont>[0], font: FontStyle) {
  const resolved = await enchantmentFont(ctx, font);
  return font.family === 'minecraft:alt' && resolved.family !== font.family
    ? { ...font, family: 'minecraft:default' }
    : resolved;
}

const template: TemplateModule = {
  async setup(ctx) {
    const { params } = ctx;
    const inscription = await inscriptionFont(ctx, fontOf(params.font));
    const s = showcase({ ...ctx, params: { ...params, font: { ...inscription } } }, SEG);

    const tilt = num(params.tilt, 14);
    const card = s.group(-6, 3);
    const id = str(params.item, '').trim();
    const handle = id ? await ctx.resources.item(id, { optional: true }) : null;
    const mesh = handle?.single({ view: 'model', glint: false });
    // 资源栈的挤出物品可能包在 Group 里，顶层没有 material。
    const maps: Texture[] = [];
    if (handle?.kind === 'item') mesh?.traverse(part => {
      if (part instanceof ctx.THREE.Mesh && part.material instanceof ctx.THREE.MeshBasicMaterial && part.material.map) {
        maps.push(part.material.map);
      }
    });
    const map = maps[0];
    const trident = id === 'minecraft:trident';
    const shaft = trident && map?.image ? shaftProjection(map.image, map.flipY, tilt) : null;
    const angle = shaft?.angle ?? (trident ? 0 : 0.907 + (tilt - 14) * 0.005);
    const bounds = shaft ?? (mesh ? contour(map?.image, angle, !!map?.flipY, tilt) : null);
    const tridentTime = tridentFinish(ctx, mesh, id);
    const glow = { value: 0 };
    s.plane(card, 402, 440, -212, `varying vec2 screen;
      void main(){vec2 p=(screen-.5)*vec2(402.,440.);
        vec2 d=max(abs(p)-vec2(43.,68.),vec2(0.));
        gl_FragColor=vec4(.011,.011,.011,.38*exp(-dot(d,d)/6100.));
      }`, {});
    s.plane(card, 144, 201, -115, `varying vec2 screen;uniform float glow;
      void main(){vec2 p=(screen-.5)*vec2(144.,201.);
        vec2 a=abs(p);float d=min(66.-a.x,96.-a.y-.056*p.x);
        // 缩到几像素时也给边线保留半个输出像素，避免入场和退场漏掉整条边。
        float edge=max(1.45,.58*fwidth(d));
        if(d<0.)discard;
        // f165 内底中心约 #0D1A18，下缘降到 #0C1313。
        vec3 c=mix(vec3(.0037,.0092,.0094),vec3(.0037,.0065,.0065),smoothstep(17.,69.,abs(p.y)));
        if(d<9.)c=mix(vec3(.001,.024,.019),vec3(.003,.047,.037),smoothstep(-61.,59.,-p.x*clamp(p.y/28.,-1.,1.)));
        if(d<edge)c=vec3(.0056,.28,.215)+vec3(.0,.44,.36)*exp(-abs(p.x+.32*p.y)*.045);
        if(abs(min(48.-a.x,75.-a.y-.057*p.x))<.4)c=vec3(.017,.147,.12);
        c+=vec3(.0,.016,.014)*exp(-abs(p.y-glow)*.14);
        gl_FragColor=vec4(c,1.);
        #include <colorspace_fragment>
      }`, { glow });
    const exhibit = s.group(0, 0, 0, card);
    const axis = s.group(shaft ? 4 : 0, shaft ? -2 : 0, 0, exhibit);
    axis.rotation.z = shaft?.lean ?? 0;
    const item = shaft ? s.group(0, 0, 0, axis) : axis;
    if (mesh && bounds) {
      // 原版模型保留真实厚度。三叉戟沿竖直轴摆放，其他物品沿参考片的斜角展示。
      item.position.set(bounds.x, bounds.y, 0);
      item.rotation.z = angle;
      item.scale.setScalar(bounds.size);
      item.add(mesh);
    } else if (id) s.label(item, 'item', 0, 0, 4, 40, '#C0FFF5', 'center', '?', 'font');
    // 平面贴图物品才需要贴图扫光，三叉戟的高光由其真实模型材质处理。
    const sweep = id !== 'minecraft:trident' && bounds && map && s.plane(item, 1, 1, 0.04, `varying vec2 screen;
      uniform sampler2D tex; uniform float glow; uniform vec3 transform;
      void main(){
        vec2 uv=vec2(screen.x,1.-screen.y);
        float y=dot(uv-.5,transform.xy)+transform.z;
        float a=texture2D(tex,uv).a*exp(-abs(y+glow)*.34);
        gl_FragColor=vec4(.34,1.,.92,.86*a);
        #include <colorspace_fragment>
      }`, { tex: { value: map }, glow, transform: { value: new ctx.THREE.Vector3(
        Math.sin(angle) * bounds.size, Math.cos(angle) * bounds.size, bounds.y) } });
    const badge = s.group(17, 86, 70, card); badge.rotation.z = Math.PI / 4;
    const stamp = s.keep(s.quads(3, null)); badge.add(stamp.object);
    for (const [i, side] of [21, 13, 5].entries()) {
      stamp.rect(i, -side / 2, -side / 2, side, side); stamp.color(i, ['#011418', '#FFFDFE', '#27EADC'][i]!);
    }
    stamp.commit();
    const captions = ['name', 'epithet'].map((key, i) => {
      const group = s.group(0, 0, 84);
      const letters = Array.from(new Intl.Segmenter('en', { granularity: 'grapheme' }).segment(str(params[key], '')), part => part.segment).slice(0, 40);
      const marks = letters.map((ch, j) => {
        const { gap, y, color, start } = inscriptionAt(i, j, letters.length);
        const glyph = s.label(group, key, 0, y, gap / 8.7, 12, color, 'center', ch, 'font');
        // 笔画宽约 10 单位，列心从上到下右移约 2 单位，单字本身不旋转。
        if (inscription.family === 'minecraft:alt') {
          glyph.holder.scale.x = 1.2;
          glyph.holder.position.x = (i ? 1.6 : 2.6) + y / 65;
        }
        return (frame: number) => glyph.line.setOpacity(clamp((frame - start) / 3) * clamp((248 - frame) / 3));
      });
      return { group, marks };
    });
    s.cue(2, 'moveSound', 'moveVolume'); s.cue(9); s.cue(21); s.cue(249, 'moveSound', 'moveVolume');
    return {
      duration: s.duration, cutTime: null, dispose: s.dispose,
      update(t) {
        const { f: frame, visible } = s.sample(t);
        const p = plaque(frame, tilt);
        s.root.visible = visible && Math.round(frame) >= 7 && Math.round(frame) < 250 && p.width > 0;
        card.scale.set(p.width / 132, p.height / 195, p.width / 132);
        card.position.set(p.cx - 320, 180 - p.cy, 0);
        card.rotation.z = p.angle;
        // 秒换回帧号时，f15 或 f249 的插值可能留下浮点尾数。
        exhibit.visible = Math.round(frame) >= 16 && Math.round(frame) < 249 && p.show > 1e-8;
        exhibit.scale.setScalar(p.show);
        badge.scale.setScalar(clamp((frame - 24) / 8) * clamp((248 - frame) / 6));
        const sweeping = Math.round(frame) >= 8 && Math.round(frame) <= 21;
        glow.value = sweeping
          ? (bounds ? -9 : 0) + (2 * p.sweep - 1) * (bounds?.halfHeight ?? 75)
          : 240;
        // 材质动画取模板时间，避免把参考帧率写死；同一 t 在不同输出 fps 下相位一致。
        tridentTime.time.value = t;
        tridentTime.active.value = sweeping ? 1 : 0;
        if (sweep) sweep.visible = sweeping;
        captions.forEach(({ group: g, marks }, i) => {
          for (const draw of marks) draw(frame);
          g.position.set(p.cx - 320 + (i ? 1 : -1) * p.textX * p.width / 132, 180 - p.cy + 3 * p.height / 195, 84);
          g.rotation.z = p.textAngle;
          g.scale.set(p.width / 132, p.height / 195, 1);
        });
      },
    };
  },
};
export default template;
