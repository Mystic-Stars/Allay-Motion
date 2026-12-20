import type { SetupContext, TemplateModule } from '@allay/template-sdk';
import { materialCopies } from '../../_lib/src/material-copies';
import { caption } from './caption';
import { createGui, fontOf, num, str } from '../../_lib/src/gui-kit';
import { refDurations, refFrameAt, timeAtRef } from '../../_lib/src/ref-track';
import { overlayWindows } from '../../_lib/src/timing';
import { dialAt, ease, jewelAt, LOCK, meterMode, NEEDLE, revealAt, SEG, slideAt, slotAt, sweepAt, wheelAt } from './layout';
import { FRAME, HUB_LIGHT, METER, REVEAL, RINGS, VERTEX, WALL } from './surface';

type Material = InstanceType<SetupContext['THREE']['Material']>;
type Object3D = InstanceType<SetupContext['THREE']['Object3D']>;

// 只给展示实例加镜头的去色和虚焦，保留资源栈原有的材质、透明处理及附魔效果。
function lens(ctx: SetupContext, object: Object3D, focus: { value: number }, blur: { value: number }) {
  return materialCopies(ctx.THREE, object, material => {
    const key = material.customProgramCacheKey();
    const before = material.onBeforeCompile.bind(material);
    material.onBeforeCompile = (...[shader, renderer]: Parameters<Material['onBeforeCompile']>) => {
      before(shader, renderer);
      shader.uniforms.compassFocus = focus;
      shader.uniforms.compassBlur = blur;
      // 以屏幕导数换算采样半径。只处理展示实例的贴图采样，保持源图与材质的透明规则。
      shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', /* glsl */ `
        #ifdef USE_MAP
          vec2 dx=dFdx(vMapUv)*compassBlur*5.4;
          vec2 dy=dFdy(vMapUv)*compassBlur*5.4;
          vec4 center=texture2D(map,vMapUv);
          vec4 sum=center*4.;
          sum+=2.*(texture2D(map,vMapUv-dx)+texture2D(map,vMapUv+dx)+texture2D(map,vMapUv-dy)+texture2D(map,vMapUv+dy));
          sum+=texture2D(map,vMapUv+dx+dy)+texture2D(map,vMapUv-dx-dy)+texture2D(map,vMapUv+dx-dy)+texture2D(map,vMapUv-dx+dy);
          diffuseColor*=mix(center,sum/16.,compassBlur);
        #endif`);
      shader.fragmentShader = `uniform float compassFocus,compassBlur;\n${shader.fragmentShader.replace(
        '#include <colorspace_fragment>', /* glsl */ `
        float grey=dot(gl_FragColor.rgb,vec3(.2126,.7152,.0722));
        gl_FragColor.rgb=mix(vec3(grey*(1.-.46*compassBlur)),gl_FragColor.rgb,compassFocus);
        #include <colorspace_fragment>`,
      )}`;
    };
    material.customProgramCacheKey = () => `${key}|compass-lens`;
  });
}

const template: TemplateModule = {
  async setup(ctx) {
    const { THREE, stage, params, scene } = ctx;
    const d = refDurations(SEG);
    const win = overlayWindows(stage.fps, num(params.inDuration, d.inDuration), num(params.hold, d.hold), num(params.outDuration, d.outDuration));
    const text = (key: string) => str(params[key], '').trim().normalize('NFC');
    const count = num(params.sectors, 4), selected = num(params.selected, 2);
    const values = Array.from({ length: 6 }, (_, i) => num(params[`value${i + 1}`], 55));
    const meter = meterMode(text('display'), count, selected, values);
    const aspect = stage.width / stage.height, wide = aspect > 1.25;
    const fit = wide ? Math.min(stage.width / 960, stage.height / 540) : Math.min(stage.width / 540, stage.height / (meter ? 540 : 780));
    const owned: { dispose(): void }[] = [];
    const keep = <T extends { dispose(): void }>(v: T) => (owned.push(v), v);
    const root = createGui(ctx, 1).root;
    root.scale.setScalar(fit);
    function plane(parent: Object3D, w: number, h: number, z: number, fragmentShader: string,
      uniforms: Record<string, { value: unknown }>, order: number, mask = false) {
      const material = keep(new THREE.ShaderMaterial({ vertexShader: VERTEX, fragmentShader, uniforms,
        colorWrite: !mask, depthWrite: order < -10, transparent: order >= -10 }));
      const mesh = new THREE.Mesh(keep(new THREE.PlaneGeometry(w, h)), material);
      mesh.renderOrder = order;
      mesh.position.z = z;
      parent.add(mesh);
      return mesh;
    }
    const slide = { value: 0 }, opening = { value: 0 }, zoom = { value: 1 };
    const focus = { value: 0 }, blur = { value: 0 }, angle = { value: 0 };
    const leading = { value: 0 };
    const surface = { leading, slide, opening, zoom, focus, aspect: { value: aspect } };
    const mask = plane(scene, stage.width, stage.height, 1600, REVEAL, surface, -200, true);
    const wall = plane(scene, stage.width, stage.height, -1800, WALL, surface, -100);
    const actions: ((f: number) => void)[] = [];
    if (meter) {
      const pointer = { value: 0 }, radii = { value: new Float32Array(6) };
      const final = dialAt(NEEDLE, count, selected, values);
      const disc = plane(root, 318, 318, 0, METER, { pointer, radii, stepAngle: { value: final.step }, selected: { value: final.index } }, -5);
      const labels = final.rows.map((row, i) => {
        const g = new THREE.Group();
        root.add(g);
        const label = ctx.text.create({ text: String(i + 1), font: fontOf(params.valueFont), align: 'left', size: 3, color: row.chosen ? '#FF80B4' : '#C5ACBF' });
        const digits = ctx.text.create({ text: String(row.value), font: fontOf(params.valueFont), align: 'right', size: 3.2, color: '#FFF8FE' });
        label.object.position.x = -45;
        digits.object.position.x = 45;
        g.add(label.object, digits.object);
        g.position.set(row.x, -row.y, 10);
        return g;
      });
      actions.push(f => {
        const state = dialAt(f, count, selected, values);
        disc.scale.setScalar(state.grow);
        disc.rotation.z = (1 - state.grow) * Math.PI / 3;
        pointer.value = state.pointer + disc.rotation.z;
        focus.value = ease(f, SEG.inEnd, NEEDLE);
        state.rows.forEach((row, i) => {
          radii.value[i] = row.radius;
          const label = labels[i]!;
          const show = ease(f, NEEDLE - 16 + i, NEEDLE - count + i + 1);
          label.visible = show > 0;
          label.scale.setScalar(show);
        });
      });
    } else {
      const wheel = new THREE.Group();
      root.add(wheel);
      plane(wheel, 372, 372, -10, RINGS, { angle, focus, blur }, -9);
      async function item(key: string) {
        const id = text(key);
        const handle = id ? await ctx.resources.item(id, { optional: true }) : null;
        const icon = handle?.single() ?? ctx.text.create({ text: '?', align: 'center', size: .09, color: '#DDCEDA' }).object;
        wheel.add(icon);
        return icon;
      }
      const center = await item('item');
      center.position.set(0, 1, 5);
      center.scale.set(78, 78, 8);
      if (text('item') === 'minecraft:gray_concrete') {
        const light = plane(wheel, 78, 78, 11, HUB_LIGHT, {}, 1);
        light.position.y = 1;
      }
      for (let i = 0; i < 8; i++) {
        const lit = { value: 0 }, soft = { value: 0 };
        const frame = plane(wheel, 82, 82, 0, FRAME, { focus: lit, blur: soft }, -5);
        const icon = await item(`slot${i + 1}`);
        const copies = keep(lens(ctx, icon, lit, soft));
        const jewel = i === 0 && text('slot1') === 'minecraft:diamond';
        const mount = new THREE.Group();
        wheel.add(mount);
        mount.add(icon);
        actions.push(f => {
          copies.syncOpacity();
          const s = slotAt(f, i);
          lit.value = s.focus;
          soft.value = s.blur;
          frame.position.set(s.x, -s.y, 0);
          frame.rotation.z = -s.tilt;
          frame.scale.setScalar(s.size / 72);
          const pose = jewel ? jewelAt(f) : null;
          mount.position.set(s.x + (pose?.x ?? 0), -s.y + (pose?.y ?? 0), 5);
          mount.scale.set(pose?.width ?? 1, pose?.height ?? 1, 1);
          icon.rotation.z = -s.icon;
          icon.scale.set(s.size * .68, s.size * .68, 6);
        });
      }
      const step = (SEG.outEnd - SEG.outStart) / ((win.out.end - win.out.start) * stage.fps);
      for (const key of ['title', 'description']) {
        const value = text(key);
        if (!value) continue;
        const line = keep(caption(ctx, value, key === 'description', wide));
        root.add(line.object);
        actions.push(f => line.draw(f, sweepAt(f, step, params.motionBlur !== false) * stage.width / (960 * fit)));
      }
      actions.push(f => {
        const p = wheelAt(f);
        angle.value = p.angle;
        focus.value = p.focus;
        blur.value = p.blur;
        zoom.value = p.radius / 71.5;
        const scale = wide ? p.radius / 72 : Math.min(1.92, p.radius / 72 * (1 - .38 * ease(f, 105, 155)));
        wheel.scale.setScalar(scale);
        wheel.position.set(wide ? p.x - 480 : 0, wide ? 270 - p.y : 78 * ease(f, 104, 151), 0);
      });
    }
    if (typeof params.sound === 'string') ctx.audio.cue(params.sound, timeAtRef(meter ? NEEDLE : LOCK, win, SEG), { gain: num(params.volume, .25) });
    return {
      duration: win.duration, cutTime: null,
      update(t) {
        const f = refFrameAt(t, win, SEG);
        const reveal = revealAt(f);
        const on = Math.min(t, win.duration - t) * stage.fps > .5 && (meter ? f < 277 : reveal.visible);
        root.visible = mask.visible = wall.visible = on;
        if (!on) return;
        slide.value = slideAt(f) / 960;
        root.position.x = -stage.width * slide.value;
        leading.value = meter ? 0 : reveal.leading;
        opening.value = meter ? 1.3 : reveal.opening;
        for (const draw of actions) draw(f);
      },
      dispose() { for (const o of owned) o.dispose(); },
    };
  },
};
export default template;
