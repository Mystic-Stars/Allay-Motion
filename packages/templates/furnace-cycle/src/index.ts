// C187 炉火一周。只演示一个炉次，投入和产出都由用户指定。
import type { TemplateModule } from '@allay/template-sdk';
import { createGui, fontOf, num, rgbOf, str } from '../../_lib/src/gui-kit';
import { recipeClock, recipeInk } from '../../_lib/src/recipe-grid';
import { loadPiece, type Piece } from '../../_lib/src/ui-piece';
import { CUES, cycleAt, FLAME, positionAt, SEG, SLOTS, TITLE } from './layout';

const template: TemplateModule = {
  async setup(ctx) {
    const { THREE, stage, params, scene } = ctx;
    const clock = recipeClock(ctx, SEG);
    const fit = num(params.scale, 1) * Math.min(stage.width / 1920, stage.height / 1080);
    const own: { dispose(): void }[] = [];
    const keep = <T extends { dispose(): void }>(v: T) => (own.push(v), v);
    const plane = keep(new THREE.PlaneGeometry(1, 1));
    const panel = new THREE.Mesh(plane, keep(new THREE.MeshBasicMaterial({ color: rgbOf(params.background, '#C5C5C5'), transparent: true, depthWrite: false })));
    panel.scale.set(stage.width, stage.height, 1);
    panel.renderOrder = -100;
    panel.position.z = -500;
    scene.add(panel);
    const gui = createGui(ctx, 1);
    gui.root.scale.setScalar(fit);
    const title = str(params.title, '').trim();
    if (title) {
      const font = fontOf(params.titleFont);
      const label = ctx.text.create({ text: title, font, align: 'left', size: TITLE.size, color: rgbOf(params.titleColor, '#3F3F3F') });
      const trailing = font.family === 'embedded:default' || font.family === 'minecraft:default' ? TITLE.size : 0;
      const scale = Math.min(1, TITLE.width / Math.max(1, label.width - trailing));
      label.object.scale.set(scale, scale * 1.05, 1);
      gui.put(label.object, TITLE.x, TITLE.y, -20);
    }

    const gray = '#8A8A8A';
    const deco = keep(gui.quads(5 * SLOTS.length + 9, null, -40));
    const { rect } = recipeInk(deco);
    for (const { key, x, y, w, h } of SLOTS) {
      const u = w / (key === 'result' ? 26 : 18);
      rect(x, y, w, h, gray);
      rect(x, y, w - u, u, '#363636');
      rect(x, y, u, h - u, '#363636');
      rect(x + u, y + h - u, w - u, u, '#FFFFFF');
      rect(x + w - u, y + u, u, h - u, '#FFFFFF');
    }
    const step = 11.4;
    rect(809.5, 577 - 1.5 * step, 14 * step, 3 * step, gray);
    for (let i = 0; i < 8; i++) {
      const h = (15 - 2 * i) * step;
      rect(809.5 + (14 + i) * step, 577 - h / 2, step, h, gray);
    }
    deco.commit();

    // 实际精灵带有不透明的灰色底，用左上角作色键。只改变裁切边界，保留图案和箭头下方的深灰投影。
    const atlas = 'minecraft:gui/container/furnace';
    const [idle, lit, filled] = await Promise.all([
      loadPiece(ctx, { sprite: null, atlas: { id: atlas, region: [56, 36, 14, 14] }, plain: gray }),
      loadPiece(ctx, { sprite: 'minecraft:gui/sprites/container/furnace/lit_progress', atlas: { id: atlas, region: [176, 0, 14, 14] }, plain: '#FF9A1F' }),
      loadPiece(ctx, { sprite: 'minecraft:gui/sprites/container/furnace/burn_progress', atlas: { id: atlas, region: [176, 14, 24, 16] }, plain: '#FFFFFF' }),
    ]);
    const layer = (piece: Piece, x: number, y: number, w: number, h: number, z: number, horizontal: boolean, tint: string) => {
      const [u, v, right, bottom] = piece.uv;
      const limit = { value: 1 };
      const opacity = { value: 1 };
      const mesh = new THREE.Mesh(plane, keep(new THREE.ShaderMaterial({
        transparent: true, depthWrite: false,
        uniforms: {
          limit, opacity, image: { value: piece.texture }, tint: { value: new THREE.Color(tint) },
          region: { value: new THREE.Vector4(u, 1 - bottom, right - u, bottom - v) },
        },
        vertexShader: `varying vec2 vUv;
          void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
        fragmentShader: `varying vec2 vUv; uniform sampler2D image; uniform vec3 tint; uniform vec4 region; uniform float limit, opacity;
          void main(){
            if (${horizontal ? 'vUv.x' : 'vUv.y'} > limit) discard;
            ${piece.texture ? `vec4 c=texture2D(image,region.xy+vUv*region.zw);
              vec4 bg=texture2D(image,region.xy+vec2(0.02,0.98)*region.zw);
              if (distance(c,bg)<0.004) discard;
              gl_FragColor=vec4(c.rgb*tint,c.a*opacity);` : 'gl_FragColor=vec4(tint,opacity);'}
            #include <colorspace_fragment>
          }`,
      })));
      mesh.scale.set(w, h, 1);
      gui.put(mesh, x + w / 2, y + h / 2, z);
      return (progress: number, alpha = 1) => {
        mesh.visible = progress > 0;
        limit.value = progress;
        opacity.value = alpha;
      };
    };
    layer(idle, 536.5, 503, 159.5, 158.5, -30, false, idle.texture ? '#FFFFFF' : gray);
    const flame = layer(lit, 537, FLAME.y, 159, FLAME.height, -25, false, lit.texture ? rgbOf(params.heat, '#FFFFFF') : lit.plain);
    const arrow = layer(filled, 798, 480.5, 274, 182, -25, true, '#FFFFFF');

    const pieces = await Promise.all(SLOTS.map(async (slot, i) => {
      const id = str(params[slot.key], '').trim();
      if (!id) return null;
      const resource = await ctx.resources.item(id, { optional: true });
      const holder = new THREE.Group();
      if (resource) {
        const item = resource.single({ view: 'gui', glint: false });
        // 金锭在炉内占 80 × 61，保留方块自身的物品栏投影。
        const height = slot.key === 'result' && id === 'minecraft:gold_ingot' && resource.kind === 'item' ? 244 : slot.size;
        item.scale.set(slot.size, height, slot.size);
        holder.add(item);
      } else {
        holder.add(ctx.text.create({ text: String(i + 1), size: 10, color: '#FFFFFF', font: { family: 'embedded:uniform' }, align: 'center' }).object);
      }
      const count = num(params[`${slot.key}Count`], slot.count);
      if (count > 0) {
        const number = ctx.text.create({ text: String(count), size: slot.digit, color: '#FFFFFF', font: fontOf(params.countFont), align: 'right' });
        number.object.position.set(slot.x + slot.w - slot.cx - slot.right, slot.cy - slot.y - slot.h + slot.bottom, slot.size / 2 + 1);
        holder.add(number.object);
      }
      gui.put(holder, slot.cx, slot.cy, 10);
      return { holder, key: slot.key };
    }));
    clock.cue(CUES.enter, 'moveSound', 'moveVolume');
    if (pieces[1]) clock.cue(CUES.fuel, 'placeSound', 'placeVolume');
    if (pieces[0]) clock.cue(CUES.feed, 'placeSound', 'placeVolume');
    clock.cue(CUES.ignite);
    if (pieces[2]) clock.cue(CUES.done, 'doneSound', 'doneVolume');
    clock.cue(CUES.exit, 'moveSound', 'moveVolume');
    return {
      duration: clock.duration, cutTime: null,
      update(t) {
        const { visible, frame, f } = clock.sample(t);
        const pos = positionAt(f);
        panel.visible = gui.root.visible = visible && pos.panel < 1080;
        panel.position.y = -pos.panel * stage.height / 1080;
        gui.root.position.set((pos.x - 960) * fit, 540 * fit - pos.y * stage.height / 1080, 0);
        const state = cycleAt(f, frame);
        flame(state.flame, state.fireAlpha);
        arrow(state.arrow / 274);
        for (const piece of pieces) {
          if (!piece) continue;
          const k = state[piece.key];
          piece.holder.visible = k > 0;
          piece.holder.scale.setScalar(Math.max(0.0001, k));
        }
      },
      dispose() { for (const resource of own) resource.dispose(); },
    };
  },
};
export default template;
