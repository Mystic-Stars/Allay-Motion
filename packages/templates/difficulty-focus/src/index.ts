import type { TemplateModule } from '@allay/template-sdk';
import { bool, createGui, fontOf, num, rgbOf, str, textAtScale } from '../../_lib/src/gui-kit';
import { refDurations, refFrameAt, timeAtRef } from '../../_lib/src/ref-track';
import { shaderQuad } from '../../_lib/src/shader-kit';
import { overlayWindows } from '../../_lib/src/timing';
import { atlasHalves, createButton, loadButtonSkin } from '../../_lib/src/ui-button';
import { focusAt, focusCaption, SEG, SOUNDS, stateAt } from './layout';

// 黑框和白框共用居中的柔影。按键宽 90 时标准差约 2.48。
const shade = /* glsl */ `
varying vec2 vPos;
void main() {
  vec2 d = (abs(vPos) - vec2(45., 10.)) / 2.48;
  vec2 coverage = 1. / (1. + exp((1.5976 + .07056 * d * d) * d));
  gl_FragColor = vec4(0., 0., 0., .505 * coverage.x * coverage.y);
}`;

// 尖端为局部原点，箭头与手柄的并集只混合一次，淡出时白芯不会再叠一层黑。
const arrow = /* glsl */ `
varying vec2 vPos;
uniform float uAlpha;
float shape(vec2 p) {
  float head = min(min(p.x, (p.y - p.x) * .7071), max((33.4 - p.y - .9 * p.x) * .7433, 23.6 - p.y));
  vec2 q = mat2(.416, -.909, .909, .416) * (p - vec2(10., 23.));
  float shaft = min(3.55 - abs(q.y), min(q.x + 5., 14.6 - q.x));
  return max(head, shaft);
}
void main() {
  vec2 p = vec2(13., 19.) + vPos * vec2(1., -1.);
  float d = shape(p);
  float ink = smoothstep(1.36, 1.87, d);
  gl_FragColor = vec4(vec3(ink), uAlpha * smoothstep(-.35, .35, d));
}`;

const template: TemplateModule = {
  async setup(ctx) {
    const { THREE, params, stage } = ctx;
    const defaults = refDurations(SEG);
    const win = overlayWindows(stage.fps, num(params.inDuration, defaults.inDuration),
      num(params.hold, defaults.hold), num(params.outDuration, defaults.outDuration));
    const root = new THREE.Group();
    ctx.scene.add(root);
    const fit = Math.min(num(params.scale, 1) * 3, stage.width * .88 / 446.3);
    root.scale.setScalar(fit);
    const gui = createGui(ctx, 1);
    root.add(gui.root);
    const shadow = shaderQuad(ctx, { width: 110, height: 40, fragment: shade });
    gui.put(shadow.mesh, 0, 0, -1);
    const skin = await loadButtonSkin(ctx);
    const button = createButton(ctx, gui, skin, {
      x: -45, y: -10, w: 90, label: '', font: fontOf(params.font),
    });
    // 普通态实拍底色约 111，原片为 116。在线性空间提亮内沿，保留原版纹理与黑边。
    const light = gui.quads(1, null, .1);
    light.rect(0, -44, -9, 88, 18);
    light.color(0, '#FFFFFF', .018);
    light.commit();

    // 只裁掉悬停精灵自身的一格边，另画可调白框。小于默认线宽也能生效。
    const hoverFace = gui.quads(2, skin.sprites?.hover ?? skin.atlas);
    if (skin.kind === 'plain') {
      hoverFace.rect(0, -44, -9, 88, 18);
      hoverFace.color(0, '#747474');
    } else {
      const atlas = skin.kind === 'atlas';
      for (const [i, { region: [x, y] }] of atlasHalves(90, 'hover').entries()) {
        const left = x + (i ? 0 : 1);
        const top = (atlas ? y : 0) + 1;
        const w = atlas ? 256 : 200, h = atlas ? 256 : 20;
        hoverFace.rect(i, i ? 0 : -44, -9, 44, 18);
        hoverFace.uv(i, left / w, top / h, (left + 44) / w, (top + 18) / h);
      }
    }
    hoverFace.commit();
    const stroke = num(params.lineWidth, 3) / 3;
    const border = gui.quads(4, null, .2);
    for (let i = 0; i < 2; ++i) {
      border.rect(i, -44 - stroke, i ? 9 : -9 - stroke, 88 + stroke * 2, stroke);
      border.rect(i + 2, i ? 44 : -44 - stroke, -9, stroke, 18);
    }
    border.commit();

    function caption(index: number) {
      const group = new THREE.Group();
      gui.put(group, 0, -.42, 1);
      const option = `option${index}`;
      const text = (key: string, fontKey: string, color: string) => {
        const value = str(params[key], '').trim();
        if (!value) return null;
        // manifest 显式给出投影默认值，用户关闭后仍按清洗后的 false 绘制。
        return textAtScale(ctx, { text: value, size: 1, font: fontOf(params[fontKey]),
          align: 'left', color }, fit * 446.3 / 90);
      };
      const a = text('label', 'font', '#FFFFFF');
      const b = text(option, option + 'Font', rgbOf(params[option + 'Color'], '#FFFFFF'));
      const metrics = focusCaption(a?.width ?? 0, b?.width ?? 0, Math.max(a?.height ?? 0, b?.height ?? 0));
      if (a) { a.object.position.x = metrics.left; group.add(a.object); }
      if (b) { b.object.position.x = metrics.option; group.add(b.object); }
      return (visible: boolean, size: number, stretch: number) => {
        group.visible = visible && size > 0;
        group.scale.set(size * metrics.fit, size * metrics.fit * stretch, 1);
      };
    }
    const before = caption(num(params.focus, 2));
    const after = caption(num(params.toIndex, 3));
    const alpha = { value: 0 };
    const mouse = bool(params.showCursor, true)
      ? shaderQuad(ctx, { width: 30, height: 42, fragment: arrow, uniforms: { uAlpha: alpha } }) : null;
    if (mouse) root.add(mouse.mesh);
    for (const [i, frame] of SOUNDS.entries()) {
      const sound = params[i === 1 ? 'sound' : 'moveSound'];
      if (typeof sound === 'string') ctx.audio.cue(sound, timeAtRef(frame, win, SEG),
        { gain: num(params[i === 1 ? 'volume' : 'moveVolume'], .3) });
    }
    return {
      duration: win.duration, cutTime: null,
      update(t) {
        const center = refFrameAt(Math.round(t * stage.fps) / stage.fps, win, SEG);
        const { changed, hover } = stateAt(center);
        const p = focusAt(refFrameAt(t, win, SEG), center);
        root.visible = Math.min(t, win.duration - t) * stage.fps > .5;
        gui.root.visible = p.width > 0;
        gui.root.scale.setScalar(p.width / 90);
        gui.root.rotation.z = p.angle;
        button.setVisible(!hover);
        light.object.visible = !hover;
        border.object.visible = hover;
        hoverFace.object.visible = hover;
        // 75、99 是两行默认英文的前进宽度（字体像素），自定义文字沿用同一字号。
        const ink = p.width > 0 ? p.label * 90 / p.width : 0;
        before(!changed, ink / 75, 1.076);
        after(changed, ink / 99, 1.076);
        if (mouse) {
          const { x, y, scale } = p.pointer;
          alpha.value = p.pointer.alpha;
          mouse.mesh.visible = alpha.value > 0;
          mouse.mesh.scale.setScalar(scale);
          mouse.mesh.position.set(x - 320 + 13 * scale, 180 - y - 19 * scale, 7);
        }
      },
      dispose() {
        for (const layer of [button, light, hoverFace, border, shadow, mouse]) layer?.dispose();
      },
    };
  },
};
export default template;
