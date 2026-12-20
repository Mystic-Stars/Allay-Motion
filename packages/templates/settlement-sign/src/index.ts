import type { TemplateModule } from '@allay/template-sdk';
import { createGui, fontOf, num, rgbOf, str } from '../../_lib/src/gui-kit';
import { refDurations, refFrameAt, timeAtRef } from '../../_lib/src/ref-track';
import { overlayWindows } from '../../_lib/src/timing';
import { signLine } from './lettering';
import { SEG, pose, mottoPose, exitScale, exitLift, letterPosition, signRows, lintel, titleVisible } from './layout';

// 投影只读本次采样的 alpha，按设计画幅换算半径。字孔和旋转中的空隙也会投影。
const shadow = `
uniform vec2 shadowUnit;
vec4 post(vec2 uv) {
  vec4 c = texture(sceneColor, uv);
  if (c.a >= .999) return c;
  float shade = 0.;
  for (int i = 0; i < 16; ++i) {
    float angle = 2.39996323 * float(i);
    float radius = sqrt((float(i) + .5) / 16.);
    vec2 offset = vec2(cos(angle), sin(angle)) * radius * 15.;
    shade += texture(sceneColor, uv + (offset + vec2(0., 1.)) * shadowUnit).a * (1. - radius * radius);
  }
  return vec4(c.rgb, c.a + (1. - c.a) * shade * .115);
}`;

const template: TemplateModule = {
  setup(ctx) {
    const { params: p, stage, THREE } = ctx;
    const d = refDurations(SEG);
    const win = overlayWindows(stage.fps, num(p.inDuration, d.inDuration), num(p.hold, d.hold), num(p.outDuration, d.outDuration));
    const root = new THREE.Group();
    ctx.scene.add(root);
    const k = Math.min(stage.width / 640, stage.height / 360);
    const shadowUnit = { value: new THREE.Vector2() };
    const post = ctx.post(shadow, { shadowUnit });
    const lines = signRows(str(p.world, '').toUpperCase());
    const two = lines.length === 2;
    const rows = lines.map((text, i) => {
      const row = signLine(ctx, text, fontOf(p.worldFont), two ? 'split' : 'main', {
        top: rgbOf(p.worldTop, '#EB0AFE'), bottom: rgbOf(p.worldBottom, '#FF47FE'), side: rgbOf(p.worldSide, '#54007B'),
      });
      row.group.position.set(0, two ? 73 - 54 * i : 36.5, -i * 5);
      root.add(row.group);
      return row;
    });
    const motto = signLine(ctx, str(p.motto, '').toUpperCase(), fontOf(p.mottoFont), 'motto', {
      top: rgbOf(p.mottoTop, '#FFFF4C'), bottom: rgbOf(p.mottoBottom, '#FFD417'), side: rgbOf(p.mottoSide, '#521C06'),
    });
    motto.group.position.z = -12;
    root.add(motto.group);

    const gui = createGui(ctx, 1);
    root.add(gui.root);
    const width = num(p.postWidth, 0);
    const { inner, outer, cap } = lintel(width);
    const posts = gui.quads(16, null, -48);
    let slot = 0;
    function plank(x: number, y: number, w: number, h: number, color: string) {
      posts.rect(slot, x, y, w, h);
      posts.color(slot++, color);
    }
    if (width > 0) {
      plank(-cap, 24, cap * 2, 8, '#350E46');
      plank(-cap, 24, cap * 2, 2, '#AC46A5');
      for (const side of [-1, 1]) {
        const x = side < 0 ? -outer : inner;
        plank(x, 34, width, 43, '#381544');
        if (width > 6) {
          plank(x + 2, 36, width - 6, 39, '#68316C');
          plank(x + 3, 36, 2, 39, '#9B538F');
        }
        plank(x - 4, 30, width + 8, 8, '#381544');
        plank(x - 3, 31, width + 5, 3, '#C37A62');
        plank(x - 2, 74, width + 4, 7, '#35143D');
        plank(x - 1, 74, width + 2, 3, '#9F5984');
      }
      posts.commit();
    }
    function cue(f: number, key: string, gain: string) {
      const id = p[key];
      const volume = num(p[gain], .32);
      if (typeof id === 'string' && id && volume > 0) ctx.audio.cue(id, timeAtRef(f, win, SEG), { gain: volume });
    }
    cue(12, 'sound', 'volume');
    cue(22, 'secondSound', 'secondVolume');
    cue(119, 'exitSound', 'exitVolume');
    return {
      duration: win.duration, cutTime: null,
      update(t) {
        const f = refFrameAt(t, win, SEG);
        const scale = exitScale(f);
        root.visible = titleVisible(t, stage.fps, win.duration) && scale > 0;
        root.scale.setScalar(k * scale);
        root.position.y = k * exitLift(scale);
        post.enabled = root.visible;
        const radius = k * scale * Math.min(1, Math.max(0, (f - .75) / 2.3));
        shadowUnit.value.set(radius / stage.width, radius / stage.height);
        for (const row of rows) row.letters.forEach(({ object, center, flare, ink }, i) => {
          const a = pose(f, i, row.letters.length);
          object.visible = ink && a.size > 0;
          object.scale.set(a.size, a.size, 1);
          object.rotation.z = a.tilt;
          object.position.set(letterPosition(f, center, a.width), -12 * (1 - a.size), i * .001);
          flare.value = a.flare;
        });
        motto.letters.forEach(({ object, center, ink }, i) => {
          const a = mottoPose(f, i, motto.letters.length);
          object.visible = ink && a.scale > 0;
          object.position.set(center * a.x, a.y, i * .001);
          object.scale.set(a.scale, a.scale, 1);
        });
        const arrival = pose(f, 0, 1);
        gui.root.visible = width > 0 && arrival.lower > 0;
        gui.root.scale.set(arrival.width, arrival.lower, 1);
        gui.root.position.y = -81 * (1 - arrival.lower);
      },
      dispose() {
        posts.dispose();
        for (const row of rows) row.dispose();
        motto.dispose();
      },
    };
  },
};
export default template;
