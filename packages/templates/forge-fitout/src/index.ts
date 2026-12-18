// C186 升级装配工位。固定界面按原片 348 排版，图集、字体、物品和声音只在运行时取。
import type { TemplateModule } from '@allay/template-sdk';
import { alphaOf, bool, createGui, fontOf, num, rgbOf, str } from '../../_lib/src/gui-kit';
import { recipeClock, recipeInk } from '../../_lib/src/recipe-grid';
import { CUES, HAMMER, ITEM, offsetAt, panelVisible, scaleAt, SEATS, SEG, SLOT, TITLE, UNIT } from './layout';

const template: TemplateModule = {
  async setup(ctx) {
    const { THREE, stage, params, scene } = ctx;
    const clock = recipeClock(ctx, SEG);
    const fit = num(params.scale, 1) * Math.min(stage.width / 1280, stage.height / 720);
    const own: { dispose(): void }[] = [];
    const keep = <T extends { dispose(): void }>(x: T) => (own.push(x), x);
    const plane = keep(new THREE.PlaneGeometry(1, 1));
    const background = new THREE.Mesh(plane, keep(new THREE.MeshBasicMaterial({
      color: new THREE.Color(rgbOf(params.background, '#C5C5C5')), transparent: true,
      opacity: alphaOf(params.background), depthWrite: false,
    })));
    background.scale.set(stage.width, stage.height, 1);
    background.renderOrder = -100;
    background.position.z = -500;
    scene.add(background);
    const gui = createGui(ctx, 1);
    gui.root.scale.setScalar(fit);
    gui.root.position.x = -640 * fit;

    // 图集里的锤子有不透明的灰底。取区域空角作色键，避免换背景后出现灰方块。
    const atlas = await ctx.resources.texture('minecraft:gui/container/smithing', { optional: true });
    if (atlas) {
      const hammer = new THREE.Mesh(plane, keep(new THREE.ShaderMaterial({
        uniforms: { atlas: { value: atlas } }, transparent: true, depthWrite: false,
        vertexShader: `
          varying vec2 vUv;
          void main() {
            vUv = (vec2(7.0, 218.0) + uv * vec2(30.0, 31.0)) / 256.0;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }`,
        fragmentShader: `
          uniform sampler2D atlas;
          varying vec2 vUv;
          void main() {
            vec4 c = texture2D(atlas, vUv);
            vec4 bg = texture2D(atlas, vec2(7.5, 248.5) / 256.0);
            if (distance(c, bg) < 0.004) discard;
            gl_FragColor = c;
            #include <colorspace_fragment>
          }`,
      })));
      hammer.scale.set(HAMMER.width, HAMMER.height, 1);
      gui.put(hammer, HAMMER.x + HAMMER.width / 2, HAMMER.y + HAMMER.height / 2, -25);
    } else {
      // 无锻造界面图集时用简单的工具轮廓。
      const tool = keep(gui.quads(4, null, -25));
      const ink = recipeInk(tool);
      ink.rect(-15, -65, 30, 170, '#271A19');
      ink.rect(-7, -58, 14, 155, '#895338');
      ink.rect(-76, -72, 152, 62, '#171622');
      ink.rect(-64, -62, 128, 28, '#454657');
      tool.object.rotation.z = -Math.PI / 4;
      tool.object.position.set(285, -236, -25);
      tool.commit();
    }
    const title = str(params.title, '').trim();
    if (title) {
      const text = ctx.text.create({ text: title, font: fontOf(params.titleFont), size: TITLE.size, color: rgbOf(params.titleColor, '#3F3F3F'), align: 'left' });
      // 游戏字的测量宽度含末尾一格字距，按实际墨迹右边缘适配标题。
      const game = fontOf(params.titleFont).family;
      const trailing = game === 'embedded:default' || game === 'minecraft:default' ? TITLE.size : 0;
      text.object.scale.setScalar(Math.min(1, TITLE.width / Math.max(1, text.width - trailing)));
      gui.put(text.object, TITLE.x, TITLE.y, -20);
    }

    // 槽的两个交角露出中灰，左上深边、右下白边各一格。箭头为 14 格长的杆和 8 列阶梯。
    const deco = keep(gui.quads(3 * 5 + 2 + 9, null, -40));
    const { rect } = recipeInk(deco);
    const gray = '#8A8A8A';
    for (const seat of SEATS) {
      const x = seat.x - SLOT / 2, y = seat.y - SLOT / 2;
      rect(x, y, SLOT, SLOT, gray);
      rect(x, y, SLOT - UNIT, UNIT, '#363636');
      rect(x, y, UNIT, SLOT - UNIT, '#363636');
      rect(x + UNIT, y + SLOT - UNIT, SLOT - UNIT, UNIT, '#FFFFFF');
      rect(x + SLOT - UNIT, y + UNIT, UNIT, SLOT - UNIT, '#FFFFFF');
    }
    rect(461 - 6.5 * UNIT, 443 - 1.5 * UNIT, 13 * UNIT, 3 * UNIT, gray);
    rect(461 - 1.5 * UNIT, 443 - 6.5 * UNIT, 3 * UNIT, 13 * UNIT, gray);
    rect(728, 443 - 1.5 * UNIT, 14 * UNIT, 3 * UNIT, gray);
    for (let i = 0; i < 8; i++) {
      const height = (15 - 2 * i) * UNIT;
      rect(728 + (14 + i) * UNIT, 443 - height / 2, UNIT, height, gray);
    }
    deco.commit();

    const pieces = await Promise.all(SEATS.map(async (seat, i) => {
      const id = str(params[seat.key], '').trim();
      if (!id) return null;
      const resource = await ctx.resources.item(id, { optional: true });
      const holder = new THREE.Group();
      if (resource) {
        const icon = resource.single({ view: 'gui', glint: seat.key === 'result' && bool(params.glint, true) });
        icon.scale.setScalar(ITEM);
        holder.add(icon);
      } else {
        holder.add(ctx.text.create({ text: String(i + 1), font: { family: 'embedded:uniform' }, size: 7, align: 'center', color: '#FFFFFF' }).object);
      }
      gui.put(holder, seat.x, seat.itemY, 10);
      return { holder, seat };
    }));
    clock.cue(CUES.enter, 'moveSound', 'moveVolume');
    if (pieces[0]) clock.cue(CUES.place, 'placeSound', 'placeVolume');
    if (pieces[2]) clock.cue(CUES.upgrade);
    clock.cue(CUES.leave, 'moveSound', 'moveVolume');
    return {
      duration: clock.duration, cutTime: null,
      update(t) {
        const { f, frame, visible } = clock.sample(t);
        const offset = offsetAt(f);
        background.visible = gui.root.visible = panelVisible(visible, frame, offset);
        background.position.y = -offset * stage.height / 720;
        gui.root.position.y = background.position.y + 360 * fit;
        for (const piece of pieces) {
          if (!piece) continue;
          const k = scaleAt(f, frame, piece.seat);
          piece.holder.visible = k > 0;
          piece.holder.scale.setScalar(Math.max(k, 0.0001));
        }
      },
      dispose() { for (const resource of own) resource.dispose(); },
    };
  },
};
export default template;
