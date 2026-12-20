// C172 坠物压幕。心形由资源栈里的 HUD 容器和半心叠成。
import type { TemplateModule } from '@allay/template-sdk';
import { bool, createGui, num, rgbOf, str } from '../../_lib/src/gui-kit';
import { shaderQuad } from '../../_lib/src/shader-kit';
import { lerpKeys } from '../../_lib/src/ref-track';
import { transitionClock } from '../../_lib/src/transition-clock';
import { CUT, DROP_SIZE, dropY, FALL_END, FALL_START, fallTime, heroY, RAIN, SEG } from './layout';

// 由半心本身的明暗得到另一侧的灰阶，保持资源提供的轮廓和透明孔。
const palette = /* glsl */ `
varying vec2 vUv;
uniform sampler2D uBase, uFill;
void main() {
  vec4 bg = texture2D(uBase, vUv);
  vec4 fg = texture2D(uFill, vUv);
  vec4 reflected = texture2D(uFill, vec2(1. - vUv.x, vUv.y));
  if (bg.r > .01 && bg.r < .03 && abs(bg.r-bg.g)+abs(bg.g-bg.b)<.003 && reflected.a>.99)
    bg.rgb = vec3(reflected.r < .2 ? .01444 : reflected.r < .7 ? .03434 : .04971);
  if (fg.r > .1 && fg.g < .01 && fg.b < .01)
    fg.rgb = vec3(fg.r < .2 ? .178 : fg.r < .7 ? .468 : .768, 0., fg.r < .2 ? 0. : .0006);
  float a = fg.a + bg.a * (1. - fg.a);
  if (a == 0.) discard;
  gl_FragColor = vec4((fg.rgb*fg.a + bg.rgb*bg.a*(1.-fg.a))/a, a);
}`;

const template: TemplateModule = {
  async setup(ctx) {
    const { params, stage, THREE } = ctx;
    const clock = transitionClock(ctx, SEG, CUT);
    const item = bool(params.useItem, false) ? await ctx.resources.item(str(params.item, ''), { optional: true }) : null;
    const layers = await Promise.all(['container', 'half'].map(async key => {
      const id = str(params[key], '');
      return !item && id ? ctx.resources.texture(id, { optional: true }) : null;
    }));
    const standard = layers[0] && layers[1] &&
      params.container === 'minecraft:gui/sprites/hud/heart/container_hardcore' &&
      params.half === 'minecraft:gui/sprites/hud/heart/hardcore_half' &&
      !ctx.resources.animation(layers[0]) && !ctx.resources.animation(layers[1]);
    const heart = standard ? shaderQuad(ctx, {
      width: 1, height: 1, fragment: palette,
      uniforms: { uBase: { value: layers[0] }, uFill: { value: layers[1] } },
    }) : null;
    const gui = createGui(ctx, 1);
    const k = stage.height / 360;
    const width = stage.width / k;
    const small = Math.min(1, width / 640);
    gui.root.scale.setScalar(k);
    const curtain = gui.quads(1, null, -500);
    curtain.rect(0, -width / 2 - 2, -182, width + 4, 364);
    curtain.color(0, rgbOf(params.backdropColor, '#200202'));
    curtain.commit();
    curtain.object.visible = params.solidBackdrop === true;
    const makeDrop = (size: number, depth: number) => {
      const group = new THREE.Group();
      group.scale.setScalar(size);
      if (item) group.add(item.single({ view: 'gui' }));
      else if (heart) {
        const surface = depth === 0 ? heart.mesh : heart.mesh.clone();
        surface.renderOrder = depth + 1;
        group.add(surface);
      } else if (layers[0] && layers[1]) {
        for (const [index, map] of layers.entries()) {
          if (!map) continue;
          const sprite = ctx.sprite.create(map);
          sprite.setSize(1, 1);
          sprite.object.position.z = index * 0.001;
          group.add(sprite.object);
        }
      } else {
        const glyph = ctx.text.create({ text: '♥', align: 'center', color: '#DE0000', size: 0.115, outline: '#000000', font: 'embedded:default' });
        group.add(glyph.object);
      }
      gui.put(group, 0, 0, depth);
      return group;
    };
    const drops = RAIN.map((drop, i) => {
      const obj = makeDrop(DROP_SIZE * small, i);
      obj.position.x = (drop.x / 640 - 0.5) * width;
      obj.rotation.z = -drop.angle * Math.PI / 180;
      return obj;
    });
    const heroSize = Math.min(576, width * 0.9);
    const hero = makeDrop(heroSize, 100);
    hero.rotation.z = -.09 * Math.PI / 180;
    const shift = (num(params.impactLine, 0.74) - 0.74) * 360;
    const blur = bool(params.motionBlur, true);
    clock.cue(77);
    return {
      duration: clock.duration, cutTime: clock.cutTime,
      update(t) {
        const { f: phase, visible, full } = clock.sample(t);
        const { f } = clock.sample(fallTime(t, stage.fps, blur));
        gui.root.visible = visible && (full || (phase >= FALL_START && phase < FALL_END));
        if (!gui.root.visible) return;
        for (const [i, obj] of drops.entries()) {
          obj.position.y = 180 - dropY(RAIN[i]!, f);
          obj.visible = Math.abs(obj.position.y) < 180 + small * DROP_SIZE * Math.SQRT1_2;
        }
        const y = heroY(f);
        hero.position.y = 180 - y - shift * lerpKeys([[59,0],[71,1],[75,1],[87,0]], f);
        hero.visible = Math.abs(hero.position.y) < 180 + heroSize * 0.65;
        curtain.object.position.y = full ? 0 : 364 * lerpKeys([[68,1],[71,0],[75,0],[78,-1]], phase);
      },
      dispose() { heart?.dispose(); curtain.dispose(); },
    };
  },
};
export default template;
