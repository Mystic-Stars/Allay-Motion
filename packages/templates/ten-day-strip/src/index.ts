import type { SetupContext, TemplateModule, TextObject } from '@allay/template-sdk';
import { fontOf, num, rgbOf, str, textAtScale } from '../../_lib/src/gui-kit';
import { refFrameAt, timeAtRef } from '../../_lib/src/ref-track';
import { overlayWindows } from '../../_lib/src/timing';
import { makePaper } from './paper';
import { slotModels } from './models';
import { AXIS, dayCell, DAYS, FRONT, pagePose, project, SEG, stampScale, stripScale } from './track';

function heading(ctx: SetupContext, scale: number) {
  const { params, THREE } = ctx;
  const text = str(params.label, '');
  const font = fontOf(params.font);
  const group = new THREE.Group();
  const size = 7 / 3;
  let x = 0;
  // 标题的拉丁字距比游戏内紧，词间留足两格；复杂文字交给整行排版。
  const spaced = /^[A-Za-z0-9 ]+$/.test(text) && (font.family === 'minecraft:default' || font.family === 'embedded:default');
  for (const part of spaced ? Array.from(text) : [text]) {
    if (!part) continue;
    if (part === ' ') {
      x += 10.5;
      continue;
    }
    const options = { text: part, font: { ...font, shadow: false }, size };
    if (font.shadow) {
      const shadow = textAtScale(ctx, { ...options, color: '#670718' }, scale);
      shadow.object.position.set(x + size, -size, 0);
      group.add(shadow.object);
    }
    const glyph = textAtScale(ctx, { ...options, color: '#FFFFFF' }, scale);
    glyph.object.position.set(x, 0, 1);
    group.add(glyph.object);
    x += glyph.width - (spaced ? 0.835 : 0);
  }
  group.scale.setScalar(Math.min(1, 300 / Math.max(1, x)));
  return group;
}

const template: TemplateModule = {
  async setup(ctx) {
    const { params, THREE, stage } = ctx;
    const win = overlayWindows(stage.fps, num(params.inDuration, 43 / 60), num(params.hold, 85 / 60), num(params.outDuration, 47 / 60));
    const fit = Math.min(num(params.scale, 1) * 3, stage.width * 0.96 / 436, stage.height * 0.94 / 216);
    const root = new THREE.Group();
    ctx.scene.add(root);
    const paper = makePaper(ctx, rgbOf(params.headerColor, '#E41233'));
    root.add(...paper.pages.map((p) => p.mesh));
    const front = new THREE.Group();
    front.position.y = 180 - AXIS;
    root.add(front);
    const title = new THREE.Group();
    title.add(heading(ctx, fit));
    front.add(title);
    const limit = num(params.day, 10);
    const models = slotModels(ctx);
    const cells: { icon: InstanceType<typeof THREE.Group>; number: TextObject; x: number; y: number }[] = [];
    for (let i = 0; i < DAYS.length; i++) {
      const number = textAtScale(ctx, {
        text: String(i + 1), size: 5 / 3, font: fontOf(params.font), color: '#FFFFFF', align: 'right',
      }, fit);
      front.add(number.object);
      const icon = new THREE.Group();
      if (i < limit) icon.add(await models.create(str(params[`slot${i + 1}`], 'minecraft:diamond')));
      front.add(icon);
      cells.push({ icon, number, ...dayCell(i) });
    }
    if (typeof params.sound === 'string') {
      for (const f of [13, 24, 34]) ctx.audio.cue(params.sound, timeAtRef(f, win, SEG), { gain: num(params.volume, 0.35) });
    }
    if (typeof params.tick === 'string') {
      for (const f of DAYS.slice(0, limit)) ctx.audio.cue(params.tick, timeAtRef(f, win, SEG), { gain: num(params.tickVolume, 0.25) });
    }

    // 同一投影下，字和物品还要沿纸页斜边错切，特别是翻页刚露出格号时。
    function place(object: InstanceType<SetupContext['THREE']['Object3D']>, pose: ReturnType<typeof pagePose>, x: number, y: number, z: number, scale = 1) {
      const spot = project(pose, x, y);
      const skew = -x * (pose.flare - 1) * spot.sy / pose.height;
      object.matrixAutoUpdate = false;
      object.matrix.makeScale(spot.sx * scale, spot.sy * scale, scale);
      object.matrix.elements[4] = skew * scale;
      object.matrix.setPosition(spot.x, -spot.y, z);
    }

    return {
      duration: win.duration, cutTime: null,
      update(t) {
        const f = refFrameAt(t, win, SEG);
        const scale = stripScale(f) * fit;
        root.visible = t * stage.fps > 0.5 && f > 0 && scale > 0;
        if (!root.visible) return;
        root.scale.setScalar(scale);
        root.position.x = 3.5 * scale;
        paper.update(f);
        const pose = pagePose(f, FRONT);
        front.visible = pose.visible;
        if (!front.visible) return;
        place(title, pose, -149.7, 30.4, 9);
        cells.forEach(({ x, y, icon, number }, i) => {
          place(number.object, pose, (i % 5 - 2) * 57.73 + 25.3, i < 5 ? 111 : 167.67, 90);
          const k = stampScale(f, i, limit);
          icon.visible = k > 0;
          if (icon.visible) place(icon, pose, x, y, 48, k);
        });
      },
      dispose() {
        paper.dispose();
        models.dispose();
      },
    };
  },
};

export default template;
