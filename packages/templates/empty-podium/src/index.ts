import type { SetupContext, TemplateModule } from '@allay/template-sdk';
import { fontOf, num, rgbOf, str } from '../../_lib/src/gui-kit';
import { rise } from '../../_lib/src/p20-player-card';
import { lerpKeys, refDurations, refFrameAt, timeAtRef, type Keys } from '../../_lib/src/ref-track';
import { overlayWindows } from '../../_lib/src/timing';
import { background, finish, fullscreen, MOTES } from './courtyard';
import { createShot, EVENTS, SEGMENTS, type Shot } from './motion';
import { cast } from './players';

type Node = InstanceType<SetupContext['THREE']['Object3D']>;
type Rig = Awaited<ReturnType<typeof cast>>;

const skyLevel: Keys = [[16, 0], [21, .07], [28, .24], [36, .48], [45, .72], [60, .91], [76, .98], [118, 1]];
const skyLift: Keys = [[5, 115], [21, 86], [32, 55], [44, 33], [60, 15], [78, 4], [94, 0], [118, -4]];
const skyZoom: Keys = [[5, 1.41], [20, 1.24], [32, 1.15], [45, 1.09], [67, 1.03], [94, 1], [118, .984]];

function nameplate(ctx: SetupContext, root: Node, shot: Shot, rig: Rig) {
  const { THREE, params } = ctx;
  const name = str(params.name, 'Username').replace(/[\r\n]+/g, ' ').trim();
  const count = params.showCount === true;
  const font = fontOf(params.font);
  const color = rgbOf(params.nameColor, '#F6FAFF');
  const plane = new THREE.PlaneGeometry(1, 1);
  const black = new THREE.MeshBasicMaterial({ color: 0, transparent: true, depthWrite: false });
  const holder = new THREE.Group();
  root.add(holder);
  const panel = new THREE.Mesh(plane, black);
  panel.renderOrder = 20;
  holder.add(panel);
  function line(value: number) {
    const text = count ? (name + ' ' + value).trim() : name;
    if (!text) return null;
    const label = ctx.text.create({ text, font, align: 'center', size: 3, color, shadow: false });
    // 在原版字体上，墨迹起点比内容框的左上角略偏左上，补偿按字格一起缩放。
    label.object.position.set(1.8, -1.95, 0);
    label.object.scale.y = 1.085;
    label.object.renderOrder = 21;
    holder.add(label.object);
    return label;
  }
  const before = line(Math.max(1, Math.min(99, Math.round(num(params.before, 8)))));
  const after = count ? line(Math.max(0, Math.min(99, Math.round(num(params.after, 7))))) : null;
  const labels = [before, after];
  const width = Math.max(before?.width ?? 0, after?.width ?? 0, 1);
  const height = Math.max(before?.height ?? 0, after?.height ?? 0, 1);
  const plateScale = .24;
  function update() {
    const { label, frame, w, h } = shot;
    holder.visible = !!before && label.opacity > 0 && !shot.lines;
    const current = count && frame >= EVENTS.surround - .5 ? after : before;
    for (const text of labels) {
      if (!text) continue;
      text.object.visible = text === current;
      text.setOpacity(label.opacity);
    }
    // 默认八个字符的墨迹跨 47 个字体像素，背景左右各多 5.5 个；长名按左右两人的间距收紧。
    const available = w * (.78 - .42 * rise(frame, 31, 60));
    const scale = Math.min(label.width / 141, available / (width + 33));
    const cx = label.x;
    const cy = label.y + 12 * scale;
    holder.position.set(
      rig.position.x + (cx - w / 2) * plateScale,
      rig.position.y + (h / 2 - cy) * plateScale,
      rig.position.z - rig.focal * plateScale,
    );
    holder.scale.setScalar(plateScale * scale);
    panel.scale.set(width + 33, Math.max(39, height + 12), 1);
    black.opacity = .26 * Math.sqrt(label.opacity);
  }
  return {
    update,
    dispose() {
      plane.dispose();
      black.dispose();
    },
  };
}

function lighting(ctx: SetupContext, root: Node, shot: Shot, rig: Rig) {
  const { THREE, params } = ctx;
  const canvas = { value: new THREE.Vector2(shot.w, shot.h) };
  const frame = { value: 0 };
  const face = { value: new THREE.Vector4() };
  const glow = { value: num(params.bloom, 1) };
  const lineGain = { value: 0 };
  const dust = (spec: typeof MOTES.near | typeof MOTES.far) =>
    new THREE.Vector4(spec.cell, spec.drift, spec.radius, spec.density);
  const uniforms = {
    canvas, frame, face, glow,
    nearDust: { value: dust(MOTES.near) },
    farDust: { value: dust(MOTES.far) },
    seedPhase: { value: ctx.random('courtyard').range(1, 47) },
    jitter: { value: new THREE.Vector2() },
    rivals: { value: new THREE.Vector4() },
    presence: { value: new THREE.Vector3() },
    daylight: { value: 0 }, lift: { value: 0 }, dolly: { value: 1 },
  };
  const geometry = new THREE.PlaneGeometry(2, 2);
  const material = new THREE.ShaderMaterial({
    uniforms, vertexShader: fullscreen, fragmentShader: background, depthWrite: false, depthTest: false,
  });
  const sky = new THREE.Mesh(geometry, material);
  sky.frustumCulled = false;
  sky.renderOrder = -100;
  root.add(sky);

  function strength(key: string) {
    const skin = params[key];
    return skin && typeof skin === 'object' && !Array.isArray(skin) && skin.source === 'user' ? .28 : 1;
  }
  const post = ctx.post(finish, {
    canvas, frame, face, glow, lineGain, splitDepth: rig.depthSplit,
    plateDepth: { value: .94 },
    lighting: { value: num(params.lighting, 1) },
    flash: { value: num(params.flash, 1) },
    grading: { value: new THREE.Vector3(strength('skin'), strength('leftSkin'), strength('rightSkin')) },
  });

  function update() {
    const { front, left, right, frame: f, cameraOffset } = shot;
    frame.value = f;
    face.value.set(front.x, front.top, front.width, front.chin);
    uniforms.rivals.value.set(left.head.x, left.head.y, right.head.x, right.head.y);
    uniforms.jitter.value.set(cameraOffset.x, cameraOffset.y);
    uniforms.presence.value.set(
      rig.hasFront ? 1 : 0,
      rig.hasLeft && f >= EVENTS.left - .5 ? 1 : 0,
      rig.hasRight && f >= EVENTS.right - .5 ? 1 : 0,
    );
    uniforms.daylight.value = lerpKeys(skyLevel, f);
    uniforms.lift.value = lerpKeys(skyLift, f);
    uniforms.dolly.value = lerpKeys(skyZoom, f);
    lineGain.value = shot.lines && params.outline !== false ? (f < 120.5 ? .64 : 3.05) : 0;
    post.enabled = shot.visible;
  }
  return {
    update,
    dispose() {
      geometry.dispose();
      material.dispose();
    },
  };
}

const template: TemplateModule = {
  async setup(ctx) {
    const { stage, params } = ctx;
    const defaults = refDurations(SEGMENTS);
    const win = overlayWindows(stage.fps,
      num(params.inDuration, defaults.inDuration), num(params.hold, defaults.hold), num(params.outDuration, defaults.outDuration));
    const { state, sample } = createShot(stage.width, stage.height);
    const root = new ctx.THREE.Group();
    root.scale.setScalar(state.unit);
    ctx.scene.add(root);
    const rig = await cast(ctx, root, state);
    const label = nameplate(ctx, root, state, rig);
    const light = lighting(ctx, root, state, rig);

    function cue(key: string, volume: string, at: number, x: number) {
      const sound = params[key];
      const gain = num(params[volume], .3);
      if (typeof sound !== 'string' || !sound || gain <= 0) return;
      ctx.audio.cue(sound, timeAtRef(at, win, SEGMENTS), { gain, position: { x, y: 0, z: -3 } });
    }
    cue('revealSound', 'revealVolume', EVENTS.reveal, 0);
    cue('swingSound', 'swingVolume', EVENTS.lift, 4);
    cue('sound', 'volume', EVENTS.hit, -1);
    return {
      duration: win.duration,
      cutTime: null,
      update(t) {
        // 与公共 recipeClock 相同，先保护首帧最大快门覆盖的半帧，f1 才能出现半透白光。
        sample(t * stage.fps <= .5 ? 0 : refFrameAt(t, win, SEGMENTS), params.showCount === true);
        root.visible = state.visible;
        rig.update();
        label.update();
        light.update();
      },
      dispose() {
        rig.dispose();
        label.dispose();
        light.dispose();
      },
    };
  },
};
export default template;
