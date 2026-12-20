// C121。展品连续自转，读数和像素圆孔则跟随输出帧。
import type { SetupContext, TemplateModule } from '@allay/template-sdk';
import { clipGlyph } from '../../_lib/src/clip-glyph';
import { bool, createGui, fontOf, num, str } from '../../_lib/src/gui-kit';
import { refDurations, refFrameAt, timeAtRef } from '../../_lib/src/ref-track';
import { overlayWindows } from '../../_lib/src/timing';
import { FOREST, MASK, VERTEX } from './forest';
import { displayLetter } from './heading';
import { clamp, dialAt, headingAt, indexedMode, noteAt, NOTE_CUES, NOTES, poseAt, SEG, STOPS, tagAt, wipeAt } from './layout';

// 只给原版剑附加灯光，明暗由物品原有的纹素决定。物品外形、UV 和侧壁仍由资源句柄提供。
function jade(ctx: SetupContext, model: InstanceType<SetupContext['THREE']['Object3D']>) {
  model.traverse((part) => {
    if (!(part instanceof ctx.THREE.Mesh) || !(part.material instanceof ctx.THREE.MeshBasicMaterial)) return;
    const material = part.material;
    const previous = material.onBeforeCompile.bind(material);
    const key = material.customProgramCacheKey();
    material.customProgramCacheKey = () => key + '|indexed-jade';
    material.onBeforeCompile = (shader, renderer) => {
      previous(shader, renderer);
      shader.vertexShader = 'varying float itemHeight;\n' + shader.vertexShader.replace('#include <begin_vertex>', `
        #include <begin_vertex>
        itemHeight = .5-.5*(position.x+position.y);
      `);
      shader.fragmentShader = 'varying float itemHeight;\n' + shader.fragmentShader.replace('#include <color_fragment>', `
        float value = sqrt(dot(diffuseColor.rgb,vec3(.21,.72,.07)));
        vec3 jade = mix(vec3(.004,.012,.022),vec3(.006,.115,.112),value);
        vec3 lime = mix(vec3(.009,.038,.007),vec3(.42,.72,.10),smoothstep(.13,.64,value));
        vec3 metal = mix(vec3(.005,.008,.016),vec3(.009,.027,.045),value);
        vec3 tone = mix(metal,jade,1.-smoothstep(.13,.33,itemHeight));
        tone = mix(tone,jade,smoothstep(.35,.70,itemHeight));
        tone = mix(tone,lime,smoothstep(.60,.78,itemHeight));
        diffuseColor.rgb = tone;
        #include <color_fragment>
      `);
    };
  });
}

const template: TemplateModule = {
  async setup(ctx) {
    const { THREE, stage, params, scene } = ctx;
    const owned: { dispose(): void }[] = [];
    const keep = <T extends { dispose(): void }>(r: T) => (owned.push(r), r);
    const d = refDurations(SEG);
    const win = overlayWindows(stage.fps, num(params.inDuration, d.inDuration), num(params.hold, d.hold), num(params.outDuration, d.outDuration));
    const text = (key: string) => str(params[key], '').normalize('NFC').trim().replace(/\s+/gu, ' ');
    const stats = STOPS.map((_, i) => text(`stat${i + 1}`));
    const step = num(params.stepAngle, 55);
    const indexed = indexedMode(str(params.display, 'auto'), step, stats);
    const wide = stage.width / stage.height > 1.25;
    const fit = wide ? Math.min(stage.width / 960, stage.height / 540) : Math.min(stage.width / 540, stage.height / 960);
    const gui = createGui(ctx, 1);
    gui.root.scale.setScalar(fit);
    gui.root.position.set(-480 * fit, 270 * fit, 0);
    const uniforms = {
      radius: { value: 0 }, leave: { value: 0 }, origin: { value: new THREE.Vector2() },
      extent: { value: new THREE.Vector2(stage.width / fit, stage.height / fit) },
    };
    const sheet = keep(new THREE.PlaneGeometry(stage.width, stage.height));
    const forest = new THREE.Mesh(sheet, keep(new THREE.ShaderMaterial({
      uniforms, vertexShader: VERTEX, fragmentShader: FOREST, transparent: true, depthWrite: false, depthTest: false,
    })));
    forest.position.z = -2000;
    forest.renderOrder = -200;
    const mask = new THREE.Mesh(sheet, keep(new THREE.ShaderMaterial({
      uniforms, vertexShader: VERTEX, fragmentShader: MASK, colorWrite: false, depthWrite: true,
    })));
    mask.position.z = 1500;
    mask.renderOrder = -100;
    scene.add(forest, mask);

    const id = str(params.item, '').trim();
    const handle = id ? await ctx.resources.item(id, { optional: true }) : null;
    const turn = new THREE.Group();
    const item = handle?.single() ?? ctx.text.create({ text: '?', size: .08, align: 'center', color: '#B7FF77' }).object;
    const sword = !!handle && id === 'minecraft:diamond_sword';
    const holder = new THREE.Group();
    holder.add(item);
    turn.add(holder);
    gui.root.add(turn);
    if (sword) {
      // 斜放的剑柄朝上，先转正再按展品长宽定标，最后绕独立的竖轴旋转。
      item.rotation.z = -3 * Math.PI / 4;
      if (bool(params.patina, true)) jade(ctx, item);
      holder.scale.set(153, 326, 280);
      turn.scale.setScalar(indexed ? .63 : wide ? 1 : .73);
    } else {
      turn.scale.setScalar(indexed ? 290 : wide ? 424 : 380);
    }
    const copy = new THREE.Group();
    gui.put(copy, wide ? 0 : -209, wide ? 0 : 235);

    // 色带和字一起滑入。标签位于标题后方，末字上冲时会盖过底边。
    const tag = new THREE.Group();
    copy.add(tag);
    const band = keep(gui.quads(99, null));
    tag.add(band.object);
    for (let i = 0; i < 99; i++) {
      band.rect(i, 2 * i, 0, 2, 43);
      const g = Math.round(200 - 57 * i / 98);
      band.color(i, `#FF${g.toString(16)}05`);
    }
    band.commit();
    const rarity = text('rarity');
    const stamp = rarity ? keep(clipGlyph(ctx, {
      text: rarity, size: 3.5, cells: 2, font: fontOf(params.rarityFont), top: '#1F2C12', bottom: '#19220F', shadow: null,
    })) : null;
    if (stamp) {
      tag.add(stamp.object);
      stamp.object.position.set(99, -23, 1);
      stamp.object.scale.set(Math.min(1.3, 162 / stamp.width), Math.min(1, 30 / stamp.height), 1);
    }

    const segmenter = new Intl.Segmenter('en', { granularity: 'grapheme' });
    const line = (i: number, heading: boolean) => {
      const key = heading ? 'title' : 'label';
      const font = fontOf(params[`${key}Font${i + 1}`]);
      const chars = Array.from(segmenter.segment(text(`${key}${i + 1}`)), v => v.segment);
      const group = new THREE.Group();
      copy.add(group);
      const size = heading ? 10.29 : 2.99;
      const color = heading ? '#45FD00' : '#FFFFFF';
      const gap = heading ? 14.4 : 3.74;
      let width = 0;
      const glyphs = chars.map((ch, j) => {
        if (ch === ' ') {
          width += size * 4.4;
          return null;
        }
        const custom = heading ? displayLetter(ctx, gui, font, ch, size) : null;
        const glyph = keep(custom ?? clipGlyph(ctx, {
          text: ch, font, size, top: color, bottom: color, cells: 2,
          shadow: { color: '#040800', offset: heading ? .64 : 1.22 },
        }));
        const w = Math.max(size, glyph.width - size);
        const cx = width + w / 2;
        width += w + gap;
        group.add(glyph.object);
        return (f: number) => {
          const p = heading ? headingAt(f, j, chars.length, i === 1) : noteAt(f, NOTES[i]!, j, chars.length);
          glyph.object.visible = p.alpha > 0;
          glyph.object.position.set(cx + size * p.scale / 2, -p.rise, 0);
          glyph.object.scale.setScalar(p.scale);
          glyph.setOpacity(p.alpha);
        };
      });
      width = Math.max(1, width - gap);
      const scale = Math.min(1, (heading ? 360 : 337) / width);
      group.scale.set(heading ? scale * .995 : scale, heading ? scale : scale * .96, 1);
      const nudge = i === 1 ? 1 : 0;
      group.position.set(heading ? 876.5 - width * scale * .995 : 539.6 + nudge, heading ? -168.75 - 91.3 * i : -355.5 - 45.6 * i + nudge, 2);
      return (f: number) => { for (const draw of glyphs) draw?.(f); };
    };
    const titles = [line(0, true), line(1, true)];
    const notes = indexed ? [] : NOTES.map((start, i) => {
      const draw = line(i, false);
      const bullet = keep(gui.quads(2, null));
      copy.add(bullet.object);
      bullet.rect(0, -8, -3, 16, 16);
      bullet.color(0, '#091400');
      bullet.rect(1, -8, -8, 16, 16);
      bullet.color(1, '#298E00');
      bullet.commit();
      bullet.object.rotation.z = Math.PI / 4;
      bullet.object.position.set(505, -354 - i * 45.5, 2);
      return (f: number) => {
        draw(f);
        const age = f - start + 9;
        bullet.object.scale.setScalar(clamp(age / 6) + .22 * clamp(1 - Math.abs(age - 6) / 5));
      };
    });

    // 三个槽合用一个旋转中心，压扁圆周得到盘面透视。读针和读数在旋转组外。
    const makeDial = () => {
      const base = new THREE.Group();
      gui.put(base, wide ? 224 : 480, wide ? 415 : 148);
      const disk = new THREE.Group();
      disk.scale.y = .24;
      base.add(disk);
      const ring = keep(gui.quads(128, null));
      disk.add(ring.object);
      for (let i = 0; i < 128; i++) {
        const a = 2 * Math.PI * i / 128;
        ring.rect(i, 159 * Math.sin(a) - 5, 159 * Math.cos(a) - 5, 10, 10);
        ring.color(i, '#426926');
      }
      ring.commit();
      const ticks = new THREE.Group();
      disk.add(ticks);
      const pointer = keep(gui.quads(4, null));
      base.add(pointer.object);
      for (let i = 0; i < 4; i++) {
        pointer.rect(i, -3 - i * 3, 46 + i * 4, 6 + i * 6, 4);
        pointer.color(i, '#FFC400');
      }
      pointer.commit();
      const slots = stats.map((s, i) => {
        const mark = keep(gui.quads(1, null));
        ticks.add(mark.object);
        mark.object.rotation.z = i * step * Math.PI / 180;
        mark.rect(0, -6, 129, 12, 48);
        const label = s ? ctx.text.create({ text: s, align: 'center', size: 5, color: '#FFFFFF', font: fontOf(params[`statFont${i + 1}`]) }) : null;
        if (label) {
          copy.add(label.object);
          label.object.position.set(690, -399, 2);
          label.object.scale.setScalar(Math.min(1, 343 / Math.max(1, label.width), 52 / Math.max(1, label.height)));
        }
        return (current: number) => {
          mark.color(0, current === i ? '#FFC400' : '#75DF40');
          mark.commit();
          if (label) label.object.visible = current === i;
        };
      });
      return (f: number, frame: number) => {
        base.visible = frame >= 20;
        ticks.rotation.z = -dialAt(f, step).angle * Math.PI / 180;
        const current = frame < 30 ? -1 : dialAt(frame, step).slot;
        for (const set of slots) set(current);
      };
    };
    const dial = indexed ? makeDial() : null;
    const sound = params.sound;
    if (!indexed && typeof params.entrySound === 'string') {
      ctx.audio.cue(params.entrySound, timeAtRef(22, win, SEG), { gain: num(params.entryVolume, .26) });
    }
    if (typeof sound === 'string') {
      for (const [i, frame] of (indexed ? STOPS : NOTE_CUES).entries()) {
        ctx.audio.cue(sound, timeAtRef(frame, win, SEG), { gain: num(params.volume, .22), rate: indexed && i === 2 ? .9 : 1 });
      }
    }
    return {
      duration: win.duration, cutTime: null,
      update(t) {
        const f = refFrameAt(t, win, SEG);
        const frame = refFrameAt(Math.round(t * stage.fps) / stage.fps, win, SEG);
        const on = Math.min(t, win.duration - t) * stage.fps > .5 && frame >= 6.999 && frame < 239.999;
        forest.visible = mask.visible = gui.root.visible = on;
        const wipe = wipeAt(frame);
        uniforms.radius.value = wipe.radius;
        uniforms.origin.value.set(wipe.x, wipe.y);
        uniforms.leave.value = wipe.out ? 1 : 0;
        const pose = poseAt(f);
        const x = indexed ? 224 - 380 * (1 - clamp((f - 15) / 18)) ** 2 : pose.x;
        const y = indexed ? 250 : pose.y;
        turn.visible = indexed ? f >= 15 : frame >= 21 - 1e-8;
        turn.position.set(wide ? x : x + 256, wide ? -y : 260 - y, 0);
        const yaw = indexed ? dialAt(f, step).angle : pose.yaw;
        turn.rotation.set(0, yaw * Math.PI / 180, indexed ? 0 : pose.roll * Math.PI / 180, 'ZYX');
        const label = tagAt(f);
        tag.visible = !!stamp && label.alpha > 0;
        tag.position.set(label.left, -67.5, 0);
        band.setOpacity(label.alpha ** 1.75);
        stamp?.setOpacity(Math.min(1, label.alpha * 1.48));
        for (const draw of titles) draw(indexed ? f * 2.6 : f);
        for (const draw of notes) draw(f);
        dial?.(f, frame);
      },
      dispose() { for (const r of owned) r.dispose(); },
    };
  },
};
export default template;
