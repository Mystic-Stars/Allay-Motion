import type { TemplateModule } from '@allay/template-sdk';
import { bool, createGui, fontOf, num, str } from '../../_lib/src/gui-kit';
import { recipeClock, recipeInk, recipePiece } from '../../_lib/src/recipe-grid';
import { drawerAt, faceLight, SEG } from './layout';

const template: TemplateModule = {
  async setup(ctx) {
    const { params, stage, THREE } = ctx;
    const clock = recipeClock(ctx, SEG);
    const gui = createGui(ctx, 1);
    const drawer = bool(params.drawer, false);
    const right = params.handleSide === 'right';
    const travel = num(params.travel, 68);
    const fit = Math.min(3 * num(params.scale, 1), stage.width / (drawer ? 358 : 240), stage.height / 246);
    const ink = gui.quads(60, null, -40);
    const { rect } = recipeInk(ink);
    // 先按舞台设计密度绘制，再在合成外做摆动，避免把小字号和方块贴图先缩成低分辨率。
    const density = Math.ceil(fit * 1.1);
    const panel = ctx.compositions.create({ width: 242 * density, height: 242 * density });
    gui.root.scale.setScalar(density);
    panel.scene.add(gui.root);
    panel.setEffects({ blur: .65 * density, shadow: .47, shadowRadius: 10 * density, shadowX: 3.3 * density, shadowY: -3.6 * density });
    ctx.scene.add(panel.object);
    const geometry: { dispose(): void }[] = [];
    if (drawer) {
      const x = drawerAt(17, 17, drawer, right, travel).handle;
      rect(x - 8, -24, 16, 48, '#171717');
      rect(x - 6, -21, 12, 42, '#888888');
      rect(x - 4, -19, 8, 36, '#D6D6D6');
    }
    rect(-86, -88.5, 172, 177, '#040404');
    rect(-83.7, -90.8, 167.4, 181.6, '#040404');
    rect(-81.4, -93, 162.8, 186, '#040404');
    rect(-83.8, -88.5, 167.6, 177, '#FFFFFF');
    rect(-81.4, -90.8, 162.8, 181.6, '#FFFFFF');
    rect(-79, -86, 162.8, 174.5, '#545454');
    rect(-79, -86, 160.5, 176.8, '#545454');
    rect(-79, -86, 158, 172, '#C5C5C5');
    const heading = str(params.heading, '').trim();
    if (heading) {
      const text = ctx.text.create({ text: heading, font: fontOf(params.headingFont), align: 'left', size: 2.31, color: '#404040' });
      text.object.scale.setScalar(Math.min(1, 125 / Math.max(1, text.width)));
      gui.put(text.object, -62, -64.4, 1);
    }
    // 按物品模型的顶点布局复制，保留索引和各贴图的绘制分组，不改资源栈的缓冲区。
    function copyItemGeometry(source: InstanceType<typeof THREE.BufferGeometry>) {
      const attribute = (name: string, size: 2 | 3) => {
        const src = source.getAttribute(name);
        if (!src || !('getX' in src) || src.itemSize !== size) return;
        const dst = new THREE.BufferAttribute(new Float32Array(src.count * size), size);
        for (let i = 0; i < src.count; i++) {
          if (size === 2) dst.setXY(i, src.getX(i), src.getY(i));
          else dst.setXYZ(i, src.getX(i), src.getY(i), src.getZ(i));
        }
        return dst;
      };
      const colors = attribute('color', 3);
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
    const cells = await Promise.all(Array.from({ length: 9 }, async (_, i) => {
      const x = (i % 3 - 1) * 41.5 + .45, y = (Math.floor(i / 3) - 1) * 41.5 + 11.2;
      const l = x - 20.75, t = y - 20.75;
      rect(l, t, 41.5, 41.5, '#8A8A8A');
      rect(l, t, 39.2, 2.3, '#303030');
      rect(l, t, 2.3, 39.2, '#303030');
      rect(l + 2.3, t + 39.2, 39.2, 2.3, '#FFFFFF');
      rect(l + 39.2, t + 2.3, 2.3, 39.2, '#FFFFFF');
      const piece = await recipePiece(ctx, gui, i === 8 ? 'result' : `part${i + 1}`, x, y, 36.2);
      piece.holder.traverse((node) => {
        if (!(node instanceof THREE.Mesh) || !(node.geometry instanceof THREE.BufferGeometry)) return;
        const item = copyItemGeometry(node.geometry);
        if (!item) return;
        const { copy, colors: light } = item;
        for (let j = 0; j < light.count; j++) {
          const base = light.getX(j);
          if (light.getY(j) !== base || light.getZ(j) !== base) continue;
          const v = faceLight(base);
          light.setXYZ(j, v, v, v);
        }
        node.geometry = copy;
        geometry.push(copy);
      });
      return piece;
    }));
    ink.commit();
    for (const f of [8, 190]) clock.cue(f, 'moveSound', 'moveVolume');
    for (const f of [17, 26]) clock.cue(f + (drawer ? 10 : 0), 'fillSound', 'fillVolume');
    clock.cue(drawer ? 42 : 32);
    return {
      duration: clock.duration, cutTime: null,
      update(t) {
        const { f, frame, visible } = clock.sample(t);
        const p = drawerAt(f, frame, drawer, right, travel);
        panel.object.visible = visible && p.visible;
        panel.object.scale.setScalar(p.scale * fit / density);
        panel.object.position.set(p.x * fit, -p.y * fit, 0);
        panel.object.rotation.z = p.angle;
        cells.forEach((cell, i) => cell.pose(i < p.count ? 1 : 0));
      },
      dispose() { ink.dispose(); panel.dispose(); for (const g of geometry) g.dispose(); },
    };
  },
};
export default template;
