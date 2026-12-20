import type { TemplateModule } from '@allay/template-sdk';
import { fontOf, num, str } from '../../_lib/src/gui-kit';
import { clipGlyph } from '../../_lib/src/clip-glyph';
import { enchantmentFont } from '../../_lib/src/enchantment-book';
import { showcase } from '../../_lib/src/showcase';
import { exhibit, holes, letterAt, rowAt, SEG } from './layout';
import { BORDER, GRID, MASK } from './surface';

const template: TemplateModule = {
  async setup(ctx) {
    const { stage, params } = ctx;
    const narrow = stage.aspect < 1.2;
    const runesFont = await enchantmentFont(ctx, fontOf(params.runesFont));
    const s = showcase({ ...ctx, params: { ...params, runesFont: { ...runesFont } } }, SEG, narrow ? 338 : 640, narrow ? 606 : 360);
    const frame = { value: 0 }, pitch = { value: 32 }, reach = { value: 0 };
    const hole = { value: new ctx.THREE.Vector3() };
    const lattice = { value: new ctx.THREE.Vector3() };
    s.backdrop(MASK, { holes: hole, lattice }, true);
    s.backdrop(GRID, { pitch });
    const box = s.group(0, narrow ? -131 : 0);
    const copy = s.group(narrow ? -114 : 14, narrow ? 164 : 0);
    s.plane(box, 240, 240, -90, BORDER, { f: frame, reach });
    const sword = params.item === 'minecraft:iron_sword';
    const item = await s.item(box, 'item', sword ? 185 : 164, !sword);
    if (sword) {
      item.rotation.z = .34;
      item.scale.x = .79;
      // 保留资源模型的几何、轮廓、贴图透明度和面明暗，只给铁剑加蓝白冷光。
      item.traverse(node => {
        if (!(node instanceof ctx.THREE.Mesh) || !(node.material instanceof ctx.THREE.MeshBasicMaterial) || !node.material.map) return;
        const material: InstanceType<typeof ctx.THREE.MeshBasicMaterial> = node.material;
        const key = material.customProgramCacheKey();
        const before = material.onBeforeCompile.bind(material);
        material.onBeforeCompile = (shader, renderer) => {
          before(shader, renderer);
          shader.fragmentShader = shader.fragmentShader.replace('#include <color_fragment>', `
            #include <color_fragment>
            float steel = dot(diffuseColor.rgb, vec3(.213,.715,.072));
            float wood = smoothstep(.025,.18,diffuseColor.r-diffuseColor.b);
            vec3 silver = mix(vec3(.055,.09,.24),vec3(.99,1.,1.),smoothstep(.006,.92,steel));
            silver += vec3(.01,.07,.21)*smoothstep(.04,.6,steel);
            diffuseColor.rgb = mix(silver, vec3(.008,.068,.084)+steel*vec3(.14,.43,.54), wood);
          `);
        };
        material.customProgramCacheKey = () => key + '|audit-steel';
      });
    }
    const runes = s.label(box, 'runes', -91, -38, 1.39, 115, '#93C9FF');
    runes.holder.rotation.z = -Math.PI / 2;
    runes.holder.scale.x = 115 / Math.max(1, Math.min(115, runes.line.width));
    const footer = s.label(box, 'runes', 47, 92, 1.4, 105, '#EAF6FF');
    footer.holder.scale.x = 105 / Math.max(1, Math.min(105, footer.line.width));
    const rows = num(params.rows, 3);
    const values = Array.from({ length: rows }, (_, i) => num(params[`value${i + 1}`], 30));
    const metrics = rows !== 3 || values.some(v => v !== 30) || params.meters === true;
    const ink = s.keep(s.quads(rows * 2, null, 0));
    copy.add(ink.object);
    const lines = Array.from({ length: rows + 1 }, (_, j) => {
      const i = j - 1, title = i < 0;
      const key = title ? 'title' : `label${j}`;
      const value = values[i] ?? 0;
      const group = s.group(title ? 0 : 26, 0, 3, copy);
      const chars = Array.from(str(params[key], '').trim());
      let width = 0;
      const size = title ? 3.61 : 2.16;
      const letters = chars.map((text, index) => {
        const face = s.keep(clipGlyph(ctx, { text, font: fontOf(params[title ? 'titleFont' : 'font']), size,
          top: title ? '#BBFFFF' : '#FFFFFF', bottom: title ? '#44C5F3' : '#ECF3FF', edgeLight: title ? 0.34 : 0,
          bevel: title, shadow: { offset: 0.9, color: '#041124' } }));
        group.add(face.object);
        face.object.position.x = width + face.width / 2;
        width += text === ' ' ? size * (title ? 4.98 : 5.1) :
          face.width + size * (title ? .43 : .32);
        return (age: number) => {
          const motion = letterAt(age, (title ? .66 : .86) * index / Math.max(1, chars.length - 1));
          face.object.position.y = -motion.y;
          face.object.scale.setScalar(motion.size);
          face.setOpacity(motion.alpha);
        };
      });
      const fit = Math.min(1, (title ? 213 : metrics ? 153 : 203) / Math.max(1, width));
      group.scale.set(fit, fit * (title ? 1 : 1.1), 1);
      const digit = metrics && !title ? s.label(copy, 'font', 218, 0, 1.86, 36, '#FFFFFF', 'right', String(value), 'font') : null;
      const marker = title ? null : s.group(7, 0, 3, copy);
      if (marker) {
        const diamond = s.keep(s.quads(2, null));
        marker.add(diamond.object);
        marker.rotation.z = Math.PI / 4;
        const color = ['#FB1CC9', '#BB25ED', '#7129F5'][i % 3]!;
        diamond.rect(0, -9, -9, 18, 18); diamond.color(0, color, 0.2);
        diamond.rect(1, -4.4, -4.4, 8.8, 8.8); diamond.color(1, color); diamond.commit();
      }
      return (f: number) => {
        const row = rowAt(f, i, rows, value);
        const age = title ? f - 11.4 : row.age - (i === 1 ? 5 : 4);
        group.position.y = title ? 47 + Math.max(0, 1 - Math.abs(f - 24) / 13) * 9 : -row.y - 1.7;
        for (const animate of letters) animate(age);
        if (marker) { marker.position.y = -row.y; marker.scale.setScalar(row.bullet); }
        if (digit) {
          digit.holder.visible = age >= 14;
          digit.holder.position.y = -row.y;
          ink.rect(i * 2, 26, row.y + 10, 156, 2); ink.color(i * 2, '#264677', age >= 14 ? 1 : 0);
          ink.rect(i * 2 + 1, 26, row.y + 10, row.width, 2); ink.color(i * 2 + 1, '#74DCFF');
        }
      };
    });
    s.cue(12, 'moveSound', 'moveVolume'); s.cue(203, 'moveSound', 'moveVolume');
    values.forEach((_, i) => s.cue(24 + i * (rows <= 3 ? 23 : 15)));
    return {
      duration: s.duration, cutTime: null, dispose: s.dispose,
      update(t) {
        const { f, frame: center, visible } = s.sample(t);
        s.root.visible = visible && center < 201;
        frame.value = f;
        // 退场逐帧切换清晰的菱格，避免快门跨帧混出半透明缝。
        const mask = holes(center > 180 ? center : f);
        hole.value.set(mask.base, mask.slope, mask.origin);
        lattice.value.set(mask.x, mask.y, mask.pitch);
        const p = exhibit(f);
        pitch.value = p.pitch;
        reach.value = p.reach;
        box.position.y = (narrow ? 131 : 0) + 180 - p.y;
        copy.position.x = narrow ? -114 : 15 + .045 * (p.side - 209);
        copy.position.y = (narrow ? -164 : 0) + 181 - p.y;
        box.position.x = narrow ? 0 : p.x - 320;
        box.scale.setScalar(p.side / 209);
        item.position.y = -p.lift;
        runes.line.setOpacity(Math.min(1, Math.max(0, (f - 7) / 15)));
        footer.line.setOpacity(Math.min(1, Math.max(0, (f - 46) / 47)));
        copy.scale.setScalar(p.side / 209);
        for (const line of lines) line(f);
        ink.commit();
      },
    };
  },
};
export default template;
