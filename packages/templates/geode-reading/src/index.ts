import type { TemplateModule } from '@allay/template-sdk';
import { createGui, num, str } from '../../_lib/src/gui-kit';
import { lerpKeys, refDurations, refFrameAt, timeAtRef } from '../../_lib/src/ref-track';
import { overlayWindows } from '../../_lib/src/timing';
import { CAVE, GLINT, MASK, PANEL_LIGHT, VERTEX } from './cave';
import { crystalFactory, fractureAge, SATELLITES, satelliteAt } from './crystal';
import { BREAKS, clamp, copyAt, crystalAt, frameOffset, OPEN, readings, ROWS, rowAt, SEG, shellAt, smooth, wipeAt } from './layout';
import { columnNotes, lettering, notes, paragraphAt } from './lettering';

// 随外围晶体依次变色，读帧回到紫色。色值在 sRGB 中插值后交给洞窟材质。
const lightKeys = [
  [1, 52, 32, 50], [14, 59, 22, 26], [20, 67, 9, 12], [25, 74, 33, 15], [32, 76, 67, 14],
  [42, 74, 14, 45], [50, 6, 90, 74], [58, 46, 55, 28], [60, 60, 50, 16], [66, 66, 52, 8], [70, 31, 72, 8], [72, 16, 76, 8], [76, 30, 37, 38], [80, 42, 0, 60],
  [84, 43, 0, 61], [97, 55, 0, 80], [108, 61, 0, 90], [135, 64, 0, 92], [145, 60, 0, 86], [175, 60, 0, 87], [190, 68, 0, 94],
  [255, 56, 0, 82], [315, 60, 0, 86], [410, 62, 0, 92], [420, 82, 0, 119],
] as const;
const channels = ([1, 2, 3] as const).map(i => lightKeys.map(k => [k[0], k[i]] as const));

const template: TemplateModule = {
  setup(ctx) {
    const { THREE, stage, params, scene } = ctx;
    const owned: { dispose(): void }[] = [];
    const keep = <T extends { dispose(): void }>(v: T) => (owned.push(v), v);
    const d = refDurations(SEG);
    const win = overlayWindows(stage.fps, num(params.inDuration, d.inDuration), num(params.hold, d.hold), num(params.outDuration, d.outDuration));
    const text = (key: string) => str(params[key], '').normalize('NFC').trim().replace(/\r\n?/gu, '\n');
    const labels = ROWS.map((_, i) => text(`label${i + 1}`));
    const values = ROWS.map((_, i) => num(params[`value${i + 1}`], 40));
    const split = num(params.split, 32);
    const metrics = readings(text('display'), split, labels, values);
    const wide = stage.width / stage.height > 1.25;
    const fit = wide ? Math.min(stage.width / 1280, stage.height / 720) : Math.min(stage.width / 880, stage.height / 1260);
    const gui = createGui(ctx, 1);
    const root = gui.root;
    root.scale.setScalar(fit);
    const group = (x: number, y: number, z: number) => {
      const g = new THREE.Group();
      root.add(g);
      g.position.set(x, -y, z);
      return g;
    };
    const frame = { value: 0 }, radius = { value: 0 }, aperture = { value: 0 }, tint = { value: new THREE.Vector3() };
    const plane = keep(new THREE.PlaneGeometry(stage.width, stage.height));
    const layer = (fragmentShader: string, z: number, mask = false, overlay = false) => {
      const mesh = new THREE.Mesh(plane, keep(new THREE.ShaderMaterial({
        vertexShader: VERTEX, fragmentShader, uniforms: { frame, radius, aperture, tint },
        colorWrite: !mask, transparent: overlay, depthWrite: !overlay,
      })));
      mesh.position.z = z;
      mesh.renderOrder = mask ? -200 : overlay ? 50 : -100;
      scene.add(mesh);
      return mesh;
    };
    const mask = layer(MASK, 1600, true), cave = layer(CAVE, -1800), glint = layer(GLINT, 1200, false, true);
    const make = crystalFactory(ctx, keep);
    const line = lettering(ctx, keep);
    const actions: ((f: number) => void)[] = [];
    // 远处的符号是固定种子的原创建模短笔，旋转和漂移与取帧顺序无关。
    const rng = ctx.random(`motes-${params.seed}`);
    const motes = Array.from({ length: 42 }, (_, i) => {
      const piece = keep(gui.quads(12, null));
      const x = (rng.next() - .5) * stage.width / fit, y = rng.next();
      const phase = rng.next() * 6.28, size = .8 + rng.next() * 4.8;
      const strokes = [
        [[-3, -1, 6, 1], [2, -3, 1, 3], [-1, 1, 1, 1]],
        [[-3, -1, 6, 1], [-2, 1, 1, 1], [1, 1, 1, 1]],
        [[-2, -3, 1, 5], [-1, 1, 4, 1], [2, -2, 1, 3]],
        [[-1, -1, 1, 1]],
        [[-2, -3, 1, 6], [-1, -1, 3, 1], [1, -1, 1, 4]],
      ][i % 5]!;
      let k = 0;
      for (const blur of [1.2, .64, .28, 0]) {
        for (const [sx, sy, w, h] of strokes) {
          piece.rect(k, sx! - blur, sy! - blur, w! + 2 * blur, h! + 2 * blur);
          piece.color(k++, '#D018FE', blur ? .052 : size > 4 ? .37 : .68);
        }
      }
      piece.object.scale.setScalar(size);
      piece.object.renderOrder = i % 5 ? -30 : 6;
      piece.commit();
      return { piece, x, y, phase, size };
    });
    if (!metrics) {
      const main = make('#4600EF', '#F500FF', 0, 'main');
      root.add(main.group);
      const sparks = SATELLITES.map(({ dark, bright }) => {
        const gem = make(dark, bright, 0, 'satellite');
        root.add(gem.group);
        return gem;
      });
      const board = group(0, 0, 150);
      const ink = keep(gui.quads(6, null));
      board.add(ink.object);
      ink.object.renderOrder = -5;
      const lower = new THREE.Group();
      board.add(lower);
      for (let i = 2; i < 6; i++) ink.color(i, '#7800B9');
      const border = { value: 0 }, reveal = { value: 0 }, icons = { value: 0 };
      const light = new THREE.Mesh(keep(new THREE.PlaneGeometry(858, 320)), keep(new THREE.ShaderMaterial({
        uniforms: { border, reveal, icons }, vertexShader: VERTEX, fragmentShader: PANEL_LIGHT,
        transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
      })));
      light.position.set(360, -45, 1);
      light.renderOrder = -3;
      const upper = new THREE.Group();
      board.add(upper);
      upper.add(light);
      const title = line(board, 'title', text('title'), 0, -1, 9.25, 432, '#D00FF7', true);
      const runes = line(board, 'runes', text('runes'), 3, -41, 2.55, 344, '#D812E1');
      const desc = notes(text('description'), 40, 2).map((s, i) => line(board, 'description', s, 2, 94 + 22 * i, 2.17, 487, '#FFF9FF'));
      const columns = ['left', 'right'].map((key, i) => {
        const x = i ? 424 : 15;
        const heading = line(lower, `${key}Title`, text(`${key}Title`), x, 221, 3.78, i ? 301 : 358, i ? '#1DFFF3' : '#FFE625', true);
        const body = columnNotes(text(`${key}Text`), i === 1).map((s, j) =>
          line(lower, `${key}Text`, s, x + (i ? 0 : 1.5), 270.5 + j * 18 - i * 4, i ? 1.71 : 1.92, i ? 303 : 365, '#FFF9FF'));
        return { heading, body };
      });
      // 四枚徽记分别用菱形、折角和亮心排列，保留十字形间距。
      const badges = [[635, -15], [574, 43], [686, 43], [635, 103]].map(([x, y], i) => {
        const badge = keep(gui.quads(128, null, 2));
        upper.add(badge.object);
        badge.object.position.set(x!, -y!, 2);
        let k = 0;
        const mark = (cx: number, cy: number, w: number, h: number, color: string, alpha = 1) => {
          badge.rect(k, cx - w / 2, cy - h / 2, w, h);
          badge.color(k++, color, alpha);
        };
        if (i === 3) {
          // 内外两层错开的回纹，整体旋转成菱形。
          badge.object.rotation.z = Math.PI / 4;
          for (const pad of [5, 2, 0]) {
            const color = pad ? '#9D009D' : '#EF27ED', alpha = pad ? .32 : 1;
            for (const [cx, cy, w, h] of [[-19, -3, 6, 37], [-7, -19, 30, 6], [19, 5, 6, 32], [4, 19, 36, 6], [2, -4, 6, 24], [-4, 7, 15, 6], [18, -20, 5, 5]]) {
              mark(cx!, cy!, w! + pad, h! + pad, color, alpha);
            }
          }
        } else {
          for (const side of [-1, 1]) {
            for (let j = -5; j <= 5; j++) {
              const u = side * (35 - Math.abs(j) * 4);
              mark(u, 5 * j, 7, 6, '#7D008E', .5);
              if (j % 2 === 0) mark(u, 5 * j, 3, 3, j ? '#FFF4FF' : '#FF6DFB');
              if (Math.abs(j) <= 2) mark(u * .68, 5 * j, 5, 5, j % 2 ? '#D80EEE' : '#8E009C');
            }
          }
          const sign = i === 2 ? -1 : 1;
          for (const pad of [9, 4, 0]) {
            const color = pad ? '#BD09C8' : '#FFFAFF', alpha = pad === 9 ? .32 : 1;
            mark(0, -sign * 6, 12 + pad, 41 + pad, color, alpha);
            mark(0, -sign * 27, 5 + pad, 6 + pad, color, alpha);
            mark(0, sign * 15, 29 + pad, 4 + pad, color, alpha);
            mark(0, sign * 24, 6 + pad, 14 + pad, color, alpha);
            mark(0, sign * 30, 12 + pad, 4 + pad, color, alpha);
          }
          if (i < 2) mark(0, -6, 5, 37, '#780689');
          else for (let j = 0; j < 4; j++) mark(0, -26 + j * 4, 5 + j * 5, 5, '#FFFAFF');
        }
        badge.commit();
        return badge;
      });
      actions.push(f => {
        const p = crystalAt(f), b = copyAt(f);
        const move = smooth(f, 70, 165);
        main.group.position.set(wide ? p.x - 640 : 0, wide ? 360 - p.y : -25 + 383 * move + (425 - p.y) * .4, 0);
        main.group.scale.setScalar(p.size);
        main.group.rotation.z = p.tilt;
        sparks.forEach((g, i) => {
          const hit = BREAKS[i]!;
          const a = satelliteAt(f, i, hit);
          g.fracture(fractureAge(f, i, hit));
          g.group.visible = g.group.visible && a.size > 0;
          g.group.position.set((a.x - 640) * (wide ? 1 : .62), 360 - a.y + (wide ? 0 : 350 * move), -765 + i * 80);
          g.group.scale.setScalar(a.size * (wide ? 1 : .8));
          g.group.rotation.set(.19, -.34, a.angle);
        });
        board.visible = f > 68;
        board.position.set(wide ? b.x - 640 : -360 + 810 * (1 - smooth(f, 68, 121)), wide ? 360 - b.y : 38 + 160 * (1 - move), 150);
        board.rotation.z = b.tilt;
        board.scale.setScalar(wide ? b.scale : Math.min(1.025, b.scale));
        title(smooth(f, 58, 77));
        runes(smooth(f, 186, 211));
        desc.forEach((write, i) => write(smooth(f, 102 + i * 6, 130 + i * 7)));
        const dy = frameOffset(f);
        ink.rect(0, -35, dy - 78, 790, 245);
        upper.position.y = -dy;
        ink.color(0, '#0B0013', b.panel * .29);
        const raise = 14 * (1 - smooth(f, 171, 202)) + 20 * smooth(f, 411, 422);
        lower.position.y = raise;
        ink.rect(1, -35, 185 - raise, 790, 300);
        ink.color(1, '#08000F', b.panel * .69);
        reveal.value = smooth(f, 70, 95);
        border.value = smooth(f, 187, 210);
        icons.value = smooth(f, 177, 204);
        const u = clamp(2 * b.border), v = clamp(2 * b.border - 1);
        ink.rect(2, 753, dy + 167 - 245 * Math.min(1, 2 * u), 2.4, 245 * Math.min(1, 2 * u));
        ink.rect(3, 755 - 790 * u * u, dy + 165, 790 * u * u, 2.4);
        ink.rect(4, -35, dy + 167 - 245 * v, 2.4, 245 * v);
        ink.rect(5, 755 - 790 * v, dy - 78, 790 * v, 2.4);
        ink.commit();
        columns.forEach(({ heading, body }, i) => {
          heading(smooth(f, 165, 183));
          body.forEach((write, j) => write(paragraphAt(f, i ? 258 : 206, j, body.length)));
        });
        badges.forEach((a, i) => {
          const amount = smooth(f, 165 + (3 - i) * 7, 181 + (3 - i) * 7);
          a.object.visible = amount > 0;
          a.object.scale.setScalar(amount);
        });
      });
    } else {
      const origin = group(0, wide ? 0 : -180, 0);
      const halves = [-1, 1].map(side => {
        const gem = make('#4600EF', '#F500FF', side);
        origin.add(gem.group);
        gem.group.scale.setScalar(288);
        return gem;
      });
      const core = make('#B804EF', '#FFEBFF');
      origin.add(core.group);
      const rows = ROWS.map((_, i) => {
        const { x, y, right } = rowAt(0, i, 0, wide);
        const panel = keep(gui.quads(6, null, 28));
        origin.add(panel.object);
        panel.rect(0, x, y - 42, right - x, 84); panel.color(0, '#10031B', .88);
        panel.rect(1, x + 16, y + 17, right - x - 32, 5); panel.color(1, '#442255');
        panel.color(2, '#DB66FF');
        for (let k = 3; k < 6; k++) panel.color(k, '#DC81FF');
        panel.object.renderOrder = -5;
        const label = line(origin, `label${i + 1}`, labels[i]!, x + 16, y - 23, 3, right - x - 110, '#FFF5FF');
        const digits = line(origin, 'value', String(values[i]), right - 16, y - 25, 3.5, 72, '#FBC7FF', false, true);
        return { panel, label, digits };
      });
      actions.push(f => {
        const state = shellAt(f, split);
        halves.forEach((g, i) => {
          const sign = i ? 1 : -1;
          g.group.position.x = sign * state.offset;
          g.group.rotation.y = sign * state.phase * .045;
          g.seam.value = state.phase;
          g.power.value = .25;
        });
        core.group.visible = state.radius > 0;
        core.group.scale.setScalar(2 * state.radius);
        core.group.rotation.set(.1, -.2, -.045);
        rows.forEach(({ panel, label, digits }, i) => {
          const { x, y, right, length, amount } = rowAt(f, i, values[i]!, wide);
          panel.object.visible = amount > 0;
          panel.setOpacity(amount);
          panel.rect(2, x + 16, y + 17, length, 5);
          const side = i === 1 ? -1 : 1;
          // 右下引线穿过内核阶梯切角，起点收进轮廓，避开旋转产生的空隙。
          const start = state.radius * side * (i === 2 ? .49 : .78);
          const edge = side > 0 ? x : right;
          const end = wide ? edge - 12 * side : side * (292 + 15 * i);
          const target = wide ? edge : side * 258;
          const from = (i - 1) * 12;
          panel.rect(3, Math.min(start, end), from - 1, Math.abs(end - start), 2);
          panel.rect(4, end - 1, Math.min(from, y) - 1, 2, Math.abs(y - from) + 2);
          panel.rect(5, Math.min(end, target), y - 1, Math.abs(target - end), 2);
          panel.commit();
          label(amount); digits(amount);
        });
      });
    }
    if (typeof params.sound === 'string') {
      for (const event of metrics ? [OPEN] : BREAKS) ctx.audio.cue(params.sound, timeAtRef(event, win, SEG), { gain: num(params.volume, .22) });
    }
    return {
      duration: win.duration, cutTime: null,
      update(t) {
        const f = refFrameAt(t, win, SEG);
        const sample = refFrameAt(Math.round(t * stage.fps) / stage.fps, win, SEG);
        const on = Math.min(t, win.duration - t) * stage.fps > .5;
        root.visible = cave.visible = mask.visible = on;
        glint.visible = on && f > 5 && f < 19;
        if (!on) return;
        const wipe = wipeAt(sample);
        radius.value = wipe.radius; aperture.value = wipe.aperture;
        frame.value = f;
        const lightFrame = metrics ? 315 : f;
        tint.value.set(lerpKeys(channels[0]!, lightFrame), lerpKeys(channels[1]!, lightFrame), lerpKeys(channels[2]!, lightFrame));
        for (const { piece, x, y, phase, size } of motes) {
          piece.object.position.set(x + 24 * Math.sin(f / 48 + phase), ((y + f * size * .00043) % 1 - .5) * stage.height / fit, size > 3.5 ? 185 : -160);
          piece.object.rotation.z = phase + f * .018;
          piece.setOpacity(smooth(f, 55, 95) * (.52 + .34 * Math.sin(f / 21 + phase)));
        }
        for (const draw of actions) draw(f);
      },
      dispose() { for (const v of owned) v.dispose(); },
    };
  },
};
export default template;
