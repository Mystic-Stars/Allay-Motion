import type { TemplateModule } from '@allay/template-sdk';
import { shadowIcon } from '../../_lib/src/shadow-icon';
import { clipGlyph } from '../../_lib/src/clip-glyph';
import { fontOf, num, str } from '../../_lib/src/gui-kit';
import { showcase } from '../../_lib/src/showcase';
import { SEG, clamp, poolAt, poolShadow, titleAt } from './layout';
import { MASK, ROOM } from './surface';

const template: TemplateModule = {
  async setup(ctx) {
    const { params, THREE } = ctx;
    const s = showcase(ctx, SEG);
    const edge = { value: 360 }, centerY = { value: 640 }, power = { value: 0 };
    const pool = num(params.pool, 72);
    const isolated = params.isolated === true;
    s.backdrop(MASK, { edge, centerY }, true);
    if (!isolated) s.backdrop(ROOM, { power, pool: { value: pool } });
    const item = s.keep(await shadowIcon(ctx, 'item', '?', 0, .72));
    s.root.add(item.root);
    // 按物品模型的顶点布局复制，保留索引和各贴图的绘制分组，不改资源栈的缓冲区。
    function copyItemGeometry(source: InstanceType<typeof THREE.BufferGeometry>) {
      const attribute = (name: string, size: 2 | 3 | 4) => {
        const src = source.getAttribute(name);
        if (!src || !('getX' in src) || src.itemSize !== size) return;
        const dst = new THREE.BufferAttribute(new Float32Array(src.count * size), size);
        for (let i = 0; i < src.count; i++) {
          if (size === 2) dst.setXY(i, src.getX(i), src.getY(i));
          else if (size === 4) dst.setXYZW(i, src.getX(i), src.getY(i), src.getZ(i), src.getW(i));
          else dst.setXYZ(i, src.getX(i), src.getY(i), src.getZ(i));
        }
        return dst;
      };
      const colors = attribute('color', source.getAttribute('color')?.itemSize === 4 ? 4 : 3);
      if (!colors) return;
      const position = attribute('position', 3);
      if (!position || position.count !== colors.count) return;
      const copy = new THREE.BufferGeometry();
      copy.setAttribute('position', position);
      copy.setAttribute('color', colors);
      const uv = attribute('uv', 2), normal = attribute('normal', 3);
      if (uv) copy.setAttribute('uv', uv);
      if (normal) copy.setAttribute('normal', normal);
      const index = source.getIndex();
      if (index) copy.setIndex(Array.from({ length: index.count }, (_, i) => index.getX(i)));
      copy.groups = source.groups.map(group => ({ ...group }));
      copy.computeBoundingSphere();
      return { copy, colors };
    }
    // shadowIcon 有资源时依次放置投影和原物，问号回退只有一层。
    const [shadow, face] = item.root.children;
    if (params.item === 'minecraft:blue_ice') {
      // 顶面保留原版的天空光，给受光不足的两个侧面加反射光，只改本实例的顶点色。
      face?.traverse(node => {
        if (!(node instanceof THREE.Mesh) || !(node.geometry instanceof THREE.BufferGeometry)) return;
        const model = copyItemGeometry(node.geometry);
        if (!model) return;
        const { copy, colors } = model;
        for (let i = 0; i < colors.count; i++) {
          const value = colors.getX(i);
          if (value > 0 && value < .8) {
            const gain = value < .26 ? 2.24 : 1.88;
            colors.setXYZ(i, value * gain, colors.getY(i) * gain, colors.getZ(i) * gain);
          }
        }
        node.geometry = s.keep(copy);
      });
    }
    const patch = s.plane(s.root, 2, 48, -168, `varying vec2 screen;
      uniform float strength;
      void main(){vec2 p=2.*screen-1.; float a=max(0.,1.-dot(p,p));
        gl_FragColor=vec4(.19,.57,.98,strength*a*a);
        #include <colorspace_fragment>
      }`, { strength: { value: isolated ? .33 : .05 } });
    const font = fontOf(params.titleFont);
    const name = str(params.name, '').trim();
    const chars = Array.from(new Intl.Segmenter('en', { granularity: 'grapheme' }).segment(name), part => part.segment);
    const line = s.group(0, 0, 4);
    let width = 0;
    const letters = chars.map((text, index) => {
      if (!text.trim()) { width += 16; return null; }
      const glyph = s.keep(clipGlyph(ctx, { text, font, cells: 2, size: 3.8, top: '#B2F5FF', bottom: '#69C4F3',
        edgeLight: .62, bevel: true, wideEdge: true, shadow: font.shadow ? { color: '#09101B', offset: 1.1 } : null }));
      line.add(glyph.object);
      const x = width + glyph.width / 2;
      width += glyph.width + 2;
      return (frame: number) => {
        const p = titleAt(frame, index, chars.length);
        glyph.object.visible = p.alpha > 0;
        glyph.object.position.set((x - (width - 2) / 2) * p.spread, 180 - p.y, 0);
        glyph.object.scale.setScalar(p.scale);
        glyph.setOpacity(p.alpha);
      };
    });
    line.position.y = -1;
    line.scale.x = Math.min(name === 'Item Name' && font.family === 'embedded:default' ? 1.25 : 1, 194 / Math.max(1, width - 2));
    s.cue(12); s.cue(209, 'moveSound', 'moveVolume');
    return {
      duration: s.duration, cutTime: null, dispose: s.dispose,
      update(t) {
        const { f: frame, visible } = s.sample(t);
        s.root.visible = visible;
        const p = poolAt(frame, pool);
        edge.value = p.top;
        centerY.value = p.centerY;
        if (shadow && face) {
          const offset = poolShadow(p.angle, p.size, p.shadow);
          shadow.position.set(offset.x, offset.y, -.1);
        }
        item.root.position.set(-1, 180 - p.y, p.itemZ);
        item.root.rotation.z = p.angle;
        item.root.scale.setScalar(p.size);
        item.root.visible = frame >= 6.5;
        patch.position.set(0, 180 - p.floor, p.poolZ);
        patch.scale.x = p.width;
        power.value = p.power;
        patch.scale.y = clamp((frame - 26) / 10);
        patch.visible = frame > 26;
        for (const draw of letters) draw?.(frame);
      },
    };
  },
};
export default template;
