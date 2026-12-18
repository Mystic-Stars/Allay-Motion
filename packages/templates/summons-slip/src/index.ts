import type { TemplateModule } from '@allay/template-sdk';
import { createGui, fontOf, num, str } from '../../_lib/src/gui-kit';
import { portrait } from '../../_lib/src/controls/portrait';
import { refDurations, refFrameAt, timeAtRef } from '../../_lib/src/ref-track';
import { overlayWindows } from '../../_lib/src/timing';
import { answerAt, REPLY, SEG, slipAt } from './layout';

const template: TemplateModule = {
  async setup(ctx) {
    const { THREE, params, stage } = ctx;
    const d = refDurations(SEG);
    const win = overlayWindows(stage.fps, num(params.inDuration, d.inDuration), num(params.hold, d.hold), num(params.outDuration, d.outDuration));
    const gui = createGui(ctx, 1);
    const fit = Math.min(3 * num(params.scale, 1), stage.width * 0.92 / 270);
    gui.root.scale.setScalar(fit);
    const face = await portrait(ctx, gui, 'portrait', 17, 13, 38, 0);
    const panel = gui.quads(6, null);
    for (const [i, color] of ['#0B060E', '#54004F', '#210621'].entries()) {
      const inset = i * 2;
      panel.rect(i * 2, inset + 3, inset, 264 - 2 * inset, 64 - 2 * inset);
      panel.rect(i * 2 + 1, inset, inset + 3, 270 - 2 * inset, 58 - 2 * inset);
      panel.color(i * 2, color);
      panel.color(i * 2 + 1, color);
    }
    panel.commit();
    const title = str(params.sender, '').trim();
    if (title) {
      const text = ctx.text.create({ text: title, color: '#FF37E8', size: 1.85, align: 'left', font: { ...fontOf(params.font), shadow: true, bold: true } });
      text.object.scale.setScalar(Math.min(1, 122 / Math.max(1, text.width)));
      gui.put(text.object, 68, 20, 2);
    }
    const message = str(params.destination, '').trim();
    const bitmap = ctx.text.rasterize({ text: message || ' ', size: 1.15, font: fontOf(params.destinationFont), cells: 2, maxWidth: 122 });
    const w = Math.max(1, bitmap.width), h = Math.max(1, bitmap.height);
    const ink = new THREE.DataTexture(message ? bitmap.data.map((a) => a * 255) : new Uint8Array(w * h), w, h, THREE.RedFormat);
    ink.needsUpdate = true;
    const scale = Math.min(0.6, 122 / w, 24 / h);
    const geometry = new THREE.PlaneGeometry(w * scale, h * scale);
    const reveal = { value: 0 };
    const material = new THREE.ShaderMaterial({
      uniforms: { ink: { value: ink }, reveal, rows: { value: Math.max(1, Math.round(h / 18)) } }, transparent: true, depthWrite: false,
      vertexShader: 'varying vec2 q;void main(){q=vec2(uv.x,1.-uv.y);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
      fragmentShader: `varying vec2 q;uniform sampler2D ink;uniform float reveal,rows;
        void main(){float row=floor(q.y*rows);
          float split=rows>1.?0.75:1.;
          float progress=row<1.?q.x*split:split+(row-1.+q.x)*0.25/max(1.,rows-1.);
          float a=texture2D(ink,q).r*smoothstep(progress,progress+0.035,reveal*1.035);
          gl_FragColor=vec4(1.,1.,0.1,a);
          #include <colorspace_fragment>
        }`,
    });
    gui.put(new THREE.Mesh(geometry, material), 68 + w * scale / 2, 30 + h * scale / 2, 2);
    const buttons = ['accept', 'decline'].map((state, index) => {
      const icon = gui.quads(3 + (index ? 14 : 10), null, 2);
      const x = 198 + index * 31;
      for (const [i, color] of ['#0D0B10', '#AAA9AB', '#555456'].entries()) {
        icon.rect(i, x + i, 19 + i, 27 - i * 2, 27 - i * 2);
        icon.color(i, color);
      }
      for (let j = 0; j < (index ? 14 : 10); j++) {
        const c = j % 7;
        const dx = index ? c * 2 + 6 : j * 2 + 3;
        const dy = index ? (j < 7 ? c : 6 - c) * 2 + 6 : 18 - Math.abs(j - 3) * 2;
        icon.rect(3 + j, x + dx, 19 + dy, 3, 3);
        icon.color(3 + j, '#FFFFFF');
      }
      icon.commit();
      return { state, icon };
    });
    const reply = str(params.reply, 'pending');
    if (reply !== 'pending' && typeof params.sound === 'string') ctx.audio.cue(params.sound, timeAtRef(REPLY, win, SEG), { gain: num(params.volume, 0.3) });
    if (typeof params.moveSound === 'string') for (const f of [8, 200]) ctx.audio.cue(params.moveSound, timeAtRef(f, win, SEG), { gain: num(params.moveVolume, 0.15) });
    return {
      duration: win.duration, cutTime: null,
      update(t) {
        const pose = slipAt(refFrameAt(t, win, SEG));
        const frame = refFrameAt(Math.round(t * stage.fps) / stage.fps, win, SEG);
        const state = answerAt(frame, reply);
        gui.root.visible = pose.bottom > 0 && Math.min(t, win.duration - t) * stage.fps > 0.5;
        gui.root.position.set((pose.x - 135) * fit, stage.height / 2 - (pose.bottom - 64) * fit, 0);
        reveal.value = frame < 17 - 1e-6 ? 0 : pose.reveal;
        for (const button of buttons) {
          button.icon.object.visible = state === 'pending' || button.state === state;
          button.icon.object.position.x = state === 'pending' ? 0 : state === 'accept' ? 15.5 : -15.5;
        }
      },
      dispose() { panel.dispose(); face.dispose(); for (const { icon } of buttons) icon.dispose(); material.dispose(); geometry.dispose(); ink.dispose(); },
    };
  },
};
export default template;
