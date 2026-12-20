import type { TemplateModule } from '@allay/template-sdk';
import { fontOf, num, str } from '../../_lib/src/gui-kit';
import { enchantmentFont } from '../../_lib/src/enchantment-book';
import { materialCopies } from '../../_lib/src/material-copies';
import { showcase } from '../../_lib/src/showcase';
import { aperture, clamp, exitCenter, panelAt, rodAt, SEG, staffAt } from './layout';
import { defaultInk, lettering } from './heading';
import { crystal, SIGIL } from './crystal';
import { MASK, PANEL, WALL } from './surface';

const template: TemplateModule = {
  async setup(ctx) {
    const { params, stage } = ctx;
    const tall = stage.aspect < 1.15;
    const runesFont = await enchantmentFont(ctx, fontOf(params.runesFont));
    const s = showcase({ ...ctx, params: { ...params, runesFont: { ...runesFont } } }, SEG, tall ? 386 : 640, tall ? 596 : 360);
    const frame = { value: 0 }, radius = { value: 0 };
    const center = new ctx.THREE.Vector2(exitCenter.x / 640, exitCenter.y / 360);
    const closing = { value: false };
    s.backdrop(MASK, { radius, exitCenter: { value: center }, closing }, true);
    s.backdrop(WALL, { frame });
    const left = s.group(tall ? 0 : -192, tall ? -155 : 0);
    const right = s.group(tall ? 0 : 116, tall ? 108 : 0);
    const ink = s.keep(s.quads(8, null, -110));
    left.add(ink.object);
    const staff = s.group(0, 0, 0, left);
    const original = params.crystalArt === true && params.item === 'minecraft:blaze_rod';
    const rod = !original && params.item === 'minecraft:blaze_rod'
      ? await ctx.resources.item('minecraft:blaze_rod', { optional: true }) : null;
    const model = original ? crystal(ctx, s, frame) : rod ? s.group(0, 0, 0, staff) : await s.item(staff, 'item', 224, true);
    if (original) staff.add(model);
    const flash = { value: 0 };
    if (rod) {
      const item = rod.single({ view: 'model' });
      item.scale.setScalar(224);
      item.rotation.z = Math.PI / 4;
      model.add(item);
      // 只调本次展品实例。保留原物品的 UV、厚度、透明度以及资源包明暗。
      s.keep(materialCopies(ctx.THREE, item, material => {
        const before = material.onBeforeCompile.bind(material);
        const key = material.customProgramCacheKey();
        material.onBeforeCompile = (shader, renderer) => {
          before(shader, renderer);
          shader.uniforms.rodFlash = flash;
          shader.fragmentShader = 'uniform float rodFlash;\n' + shader.fragmentShader.replace('#include <colorspace_fragment>', `
            #ifdef USE_MAP
              float t=clamp(.5*(vMapUv.x+vMapUv.y),0.,1.);
              vec3 hue=mix(vec3(.57,.36,.35),vec3(1.,.84,.39),smoothstep(.19,.56,t));
              hue=mix(hue,vec3(.72,.14,.88),smoothstep(.69,.83,t));
              float light=dot(gl_FragColor.rgb,vec3(.24,.68,.08));
              gl_FragColor.rgb=mix(gl_FragColor.rgb,hue*(.17+.94*light),.84);
              gl_FragColor.rgb=mix(gl_FragColor.rgb,vec3(.98,.94,1.),rodFlash*.88);
            #endif
            #include <colorspace_fragment>`);
        };
        material.customProgramCacheKey = () => `${key}|tether-rod`;
      }));
    }
    const text = str(params.title, '').trim();
    const title = Array.from(new Intl.Segmenter('en', { granularity: 'grapheme' }).segment(text), part => part.segment);
    const pitch = Math.min(17.25, 320 / Math.max(1, title.length));
    const gold = defaultInk(text, fontOf(params.titleFont));
    const letters = title.map((ch, i) => gold ? lettering(ctx, s, right, ch, i)
      : s.label(right, 'title', (i - (title.length - 1) / 2) * pitch - 3, -103, 2.85, pitch, '#FFDB72', 'center', ch));
    const runes = defaultInk(str(params.runes, '').trim(), fontOf(params.runesFont), true)
      ? lettering(ctx, s, right) : s.label(right, 'runes', -15, -78, 1.68, 146, '#7356E0');
    const line = s.plane(right, 380, 1.25, 1, `varying vec2 screen;
      void main(){
        float a=1.-smoothstep(.17,.52,abs(screen.x-.5));
        gl_FragColor=vec4(1.,.96,1.,.91*a);
        #include <colorspace_fragment>
      }`, {});
    line.position.y = 57;
    const jewel = s.group(0, -57, 4, right);
    jewel.rotation.z = Math.PI / 4;
    const diamond = s.keep(s.quads(2, null));
    jewel.add(diamond.object);
    diamond.rect(0, -8.5, -8.5, 17, 17); diamond.color(0, '#FFFFFF');
    diamond.rect(1, -7, -7, 14, 14); diamond.color(1, '#D912C6'); diamond.commit();
    const cards = await Promise.all([false, true].map(async second => {
      const suffix = second ? '2' : '';
      const group = s.group(second ? 91 : -91, 48, 0, right);
      const halfHeight = { value: 0 }, r = { value: 0 };
      s.plane(group, 150, 188, -80, PANEL, { side: { value: Number(second) }, radius: r, halfHeight });
      const spark = s.keep(s.quads(1, null, 6));
      right.add(spark.object);
      const body = str(params['detail' + suffix], '');
      const label = s.label(group, 'ability' + suffix, -64.5, -79.5, 1.19, 128, '#FFFFFF', 'left');
      const detail = s.label(group, 'detail' + suffix, -64, -58, 1.05, 128, '#FEECCB', 'left');
      const emblem = params.crystalArt === true && params['icon' + suffix] === (second ? 'minecraft:soul_lantern' : 'minecraft:amethyst_shard');
      const icon = emblem ? s.plane(group, 75, 75, 0, SIGIL, { side: { value: Number(second) } })
        : await s.item(group, 'icon' + suffix, 77);
      icon.position.y = -24;
      return (f: number) => {
        const p = panelAt(f, second, body);
        spark.rect(0, (second ? 1 : -1) * p.distance - 2, -59, 4, 4);
        spark.color(0, '#FFF7FE', p.distance > 0 && !p.arrived ? 1 : 0);
        spark.commit();
        group.visible = p.half > 0;
        halfHeight.value = p.half; r.value = p.radius;
        label.holder.scale.set(p.caption, 1, 1);
        label.holder.visible = p.caption > 0;
        detail.line.setOpacity(p.body);
        icon.visible = p.icon > 0;
        icon.scale.setScalar(p.icon);
      };
    }));
    s.cue(11, 'moveSound', 'moveVolume'); s.cue(24); s.cue(59); s.cue(74); s.cue(273); s.cue(287, 'moveSound', 'moveVolume');
    return {
      duration: s.duration, cutTime: null, dispose: s.dispose,
      update(t) {
        const { f, visible } = s.sample(t);
        s.root.visible = visible && f > 9.5 && f < 318.5;
        frame.value = f; radius.value = aperture(f); closing.value = f >= 274;
        const pose = staffAt(f);
        staff.visible = pose.scale > 0;
        // 原片展品先于背景揭幕，从圆弧上方飞入，退场时仍受圆孔裁切。
        staff.position.z = f < 41 ? 1940 / s.fit : 0;
        staff.position.x = pose.x - 128;
        staff.position.y = 180 - pose.y;
        staff.scale.setScalar(pose.scale);
        staff.rotation.z = (pose.angle - 90) * Math.PI / 180;
        model.rotation.set(0, pose.spin * Math.PI / 180, original || rod ? 0 : Math.PI / 4);
        if (rod) {
          const look = rodAt(f);
          model.scale.set(look.width, look.height, look.depth);
          flash.value = look.flash;
        }
        const bar = (i: number, x: number, y: number, w: number, h: number, p: number) => {
          ink.rect(i, x, y, w > 3 ? w * p : w, h > 3 ? h * p : h);
          ink.color(i, i < 4 ? '#D7912B' : '#EB5CCE', p > 0 ? 1 : 0);
        };
        bar(0, -90, -81, 180, 3, clamp((f - 24) / 12));
        bar(1, -90, -81, 3, 181, clamp((f - 34) / 14));
        bar(2, -90, 97, 180, 3, clamp((f - 44) / 17));
        bar(3, 87, 100 - 181 * clamp((f - 57) / 17), 3, 181, clamp((f - 57) / 17));
        const p = clamp((f - 62) / 12);
        bar(4, -100, -91, 22, 2, p); bar(5, -100, -91, 2, 22, p);
        bar(6, 79, 108, 22, 2, p); bar(7, 99, 88, 2, 22, p); ink.commit();
        line.scale.x = clamp((f - 24) / 18);
        jewel.scale.setScalar(clamp((f - 25) / 10) * (1 + 0.22 * Math.exp(-(((f - 42) / num(params.pulse, 12)) ** 2))));
        runes.line.setOpacity(clamp((f - 33) / 18));
        letters.forEach(({ holder, line: glyph }, i) => {
          const age = f - 27 - 25 * i / Math.max(1, letters.length - 1);
          glyph.setOpacity(clamp(age / 6));
          holder.position.y = 103 - 32 * (1 - clamp(age / 10)) + 11 * Math.sin(Math.PI * clamp((age - 7) / 26));
          holder.rotation.z = -0.85 * (1 - clamp(age / 11)) + 0.2 * Math.sin(Math.PI * clamp((age - 7) / 25));
        });
        for (const poseCard of cards) poseCard(f);
      },
    };
  },
};
export default template;
