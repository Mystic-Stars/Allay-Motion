import type { TemplateModule } from '@allay/template-sdk';
import { createGui, fontOf, num, str } from '../../_lib/src/gui-kit';
import { portrait } from '../../_lib/src/controls/portrait';
import { refDurations, refFrameAt, timeAtRef } from '../../_lib/src/ref-track';
import { overlayWindows } from '../../_lib/src/timing';
import { answerAt, REPLY, SEG, faceAt } from './layout';

const template: TemplateModule = {
  async setup(ctx) {
    const { THREE, params, stage } = ctx;
    const d = refDurations(SEG);
    const win = overlayWindows(stage.fps, num(params.inDuration, d.inDuration), num(params.hold, d.hold), num(params.outDuration, d.outDuration));
    const gui = createGui(ctx, 1);
    const fit = Math.min(3 * num(params.scale, 1), stage.width * 0.92 / 270);
    gui.root.scale.setScalar(fit);
    const face = await portrait(ctx, gui, 'portrait', 16.5, 12.5, 39, 0);
    const panel = gui.quads(6, null);
    for (const [i, color] of ['#0E000F', '#52004A', '#20001D'].entries()) {
      const inset = [0, 1.65, 5.4][i]!;
      panel.rect(i * 2, inset + 3.3, inset - .55, 263.4 - 2 * inset, 65.1 - 2 * inset);
      panel.rect(i * 2 + 1, inset, inset + 3.3, 270 - 2 * inset, 57.4 - 2 * inset);
      panel.color(i * 2, color);
      panel.color(i * 2 + 1, color);
    }
    panel.commit();
    const title = str(params.sender, '').trim();
    if (title) {
      const text = ctx.text.create({ text: title, color: '#FF3AE6', size: 1.85, align: 'left', font: { ...fontOf(params.font), shadow: true, bold: true } });
      text.object.scale.setScalar(Math.min(1, 122 / Math.max(1, text.width)));
      gui.put(text.object, 68.9, 20.4, 2);
    }
    const message = str(params.destination, '').trim();
    const bitmap = ctx.text.rasterize({ text: message || ' ', size: 1.15, font: fontOf(params.destinationFont), cells: 2, maxWidth: 122 });
    const w = Math.max(1, bitmap.width), h = Math.max(1, bitmap.height);
    const ink = new THREE.DataTexture(message ? bitmap.data.map((a) => a * 255) : new Uint8Array(w * h), w, h, THREE.RedFormat);
    ink.needsUpdate = true;
    const scale = Math.min(0.6, 122 / w, 24 / h);
    const geometry = new THREE.PlaneGeometry(w * scale, h * scale * 1.055);
    const reveal = { value: 0 };
    // 第二行通常比首行短，按它自己的墨宽揭示，避免第一帧就显示整行。
    const rows = Math.max(1, Math.round(h / 18));
    let lastInk = 0;
    for (let y = Math.floor(h / rows); y < h; y++) {
      for (let x = w - 1; x >= lastInk; x--) {
        if (bitmap.data[y * w + x]) { lastInk = x + 1; break; }
      }
    }
    const material = new THREE.ShaderMaterial({
      uniforms: { ink: { value: ink }, reveal, rows: { value: rows }, tail: { value: lastInk / w || 1 } }, transparent: true, depthWrite: false,
      vertexShader: 'varying vec2 q;void main(){q=vec2(uv.x,1.-uv.y);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
      fragmentShader: `varying vec2 q;uniform sampler2D ink;uniform float reveal,rows,tail;
        void main(){if(reveal<=0.) discard;
          float row=floor(q.y*rows);
          float split=rows>1.?0.75:1.;
          float progress=row<1.?q.x*split:split+(row-1.+min(1.,q.x/tail))*0.25/max(1.,rows-1.);
          float shown=smoothstep(progress-.012,progress+.012,reveal);
          if(row>0. && reveal<=split) shown=0.;
          if(reveal>=1.) shown=1.;
          float a=texture2D(ink,q).r;
          vec2 offset=1.5/vec2(textureSize(ink,0));
          float shade=texture2D(ink,max(q-offset,vec2(0.))).r;
          gl_FragColor=vec4(mix(vec3(.025,.006,.002),vec3(1.,.84,.115),a),max(a,shade)*shown);
          #include <colorspace_fragment>
        }`,
    });
    gui.put(new THREE.Mesh(geometry, material), 69 + w * scale / 2, 30.7 + h * scale * 1.055 / 2, 2);
    const buttons = ['accept', 'decline'].map((state, index) => {
      const icon = gui.quads(3 + 2 * (index ? 14 : 10), null, 2);
      const x = 197.9 + index * 31;
      for (const [i, color] of ['#080409', '#878387', '#676368'].entries()) {
        icon.rect(i, x + i, 18.2 + i, 27 - i * 2, 27.6 - i * 2);
        icon.color(i, color);
      }
      for (let j = 0; j < (index ? 14 : 10); j++) {
        const c = j % 7;
        const dx = index ? c * 2 + 6 : j * 2 + 3;
        const dy = index ? (j < 7 ? c : 6 - c) * 1.91 + 6.5 : 17.5 - Math.abs(j - 3) * 1.87;
        const top = 3 + (index ? 14 : 10) + j;
        icon.rect(3 + j, x + dx + 1.15, 19.6 + dy, 3, 3);
        icon.color(3 + j, '#1D141E');
        icon.rect(top, x + dx, 18.25 + dy, 2.9, 2.9);
        icon.color(top, '#FFFFFF');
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
        const pose = faceAt(refFrameAt(t, win, SEG));
        const frame = refFrameAt(Math.round(t * stage.fps) / stage.fps, win, SEG);
        const state = answerAt(frame, reply);
        gui.root.visible = pose.bottom > 0 && Math.min(t, win.duration - t) * stage.fps > 0.5;
        gui.root.position.set((pose.x - 135) * fit, stage.height / 2 - (pose.bottom - 64) * fit, 0);
        reveal.value = frame < 18 - 1e-6 ? 0 : pose.reveal;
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
