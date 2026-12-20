import type { SetupContext, TemplateModule } from '@allay/template-sdk';
import { anchorTopLeft, type Anchor } from '../../_lib/src/gui';
import { alphaOf, bool, fontOf, num, rgbOf, str } from '../../_lib/src/gui-kit';
import { overlayWindows } from '../../_lib/src/timing';
import { boxAt, charReveal, countWindow, formatValue, frameTime, ghostAt, ghostValue, liftAt, MAX_CHARS, opacityAt, refTime, screenLayout, valueAt } from './layout';
import { GLYPHS, glyphAtlas, PANEL } from './panel';

const template: TemplateModule = {
  async setup(ctx: SetupContext) {
    const { THREE, stage, scene, params } = ctx;
    const win = overlayWindows(stage.fps, num(params.inDuration, 0.3), num(params.hold, 124 / 60), num(params.outDuration, 7 / 60));
    const count = countWindow(win);
    const from = num(params.start, 670000);
    const to = num(params.end, 1000000);
    const separators = bool(params.separators, true);
    const ease = ctx.ease.from(params.easing ?? 'linear');
    const atlas = glyphAtlas(ctx, fontOf(params.digitFont));
    const advance = (ch: string) => ch === ',' ? atlas.comma : atlas.advance;
    const layout = (text: string) => {
      let width = 0;
      for (const ch of text) width += advance(ch);
      return screenLayout((width - atlas.gap) * 25, atlas.height * 25);
    };
    const max = layout(formatValue(Math.max(from, to), separators));
    const margin = num(params.margin, 48);
    const k = Math.min(num(params.scale, 1), (stage.width - 2 * margin) / max.width, (stage.height - 2 * margin) / max.height);
    const tl = anchorTopLeft(stage, str(params.anchor, 'center') as Anchor, max.width * k, max.height * k, margin);
    const x = tl.x + (max.width * k - stage.width) / 2;
    const y = (stage.height - max.height * k) / 2 - tl.y;
    const letters = new Float32Array(MAX_CHARS * 4);
    const previous = new Float32Array(MAX_CHARS * 4);
    const halfSize = new THREE.Vector2(max.width / 2, max.height / 2);
    const fade = { value: 0 };
    const boxFade = { value: 0 };
    const ghost = { value: 0 };
    const strength = num(params.glow, 0);
    const geometry = new THREE.PlaneGeometry(max.width + (strength ? 480 : 32), max.height + (strength ? 480 : 32));
    const material = new THREE.ShaderMaterial({
      uniforms: {
        atlas: { value: atlas.texture }, cells: { value: new THREE.Vector2(atlas.w, atlas.h) },
        topRow: { value: atlas.top }, top: { value: max.top },
        letters: { value: letters }, previous: { value: previous }, halfSize: { value: halfSize },
        face: { value: new THREE.Color(rgbOf(params.digitColor, '#05FF30')) },
        shade: { value: new THREE.Color(rgbOf(params.dropColor, '#009017')) },
        drop: { value: num(params.drop, 0.55) },
        fill: { value: new THREE.Color(rgbOf(params.panelColor, '#042004')) },
        fillAlpha: { value: alphaOf(params.panelColor ?? '#042004E6') },
        border: { value: new THREE.Color(rgbOf(params.borderColor, '#12AC28')) },
        strength: { value: strength }, fade, boxFade, ghost,
      },
      vertexShader: `varying vec2 point;
        void main() { point = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: PANEL, transparent: true, depthWrite: false,
    });
    const panel = new THREE.Mesh(geometry, material);
    panel.scale.setScalar(k);
    scene.add(panel);

    function place(row: Float32Array, text: string, left: number, time?: number) {
      row.fill(0);
      for (let i = 0; i < text.length; i++) {
        const ch = text[i]!;
        const width = advance(ch) - atlas.gap;
        row[4 * i] = left + width * 12.5;
        row[4 * i + 1] = width;
        row[4 * i + 2] = time === undefined ? 1 : charReveal(time, win, i);
        row[4 * i + 3] = GLYPHS.indexOf(ch);
        left += advance(ch) * 25;
      }
    }

    if (typeof params.sound === 'string' && from !== to) ctx.audio.cue(params.sound, count.end, { gain: num(params.volume, 0.4) });
    return {
      duration: win.duration,
      cutTime: null,
      update(t: number) {
        fade.value = opacityAt(t, win);
        panel.visible = fade.value > 0;
        if (!panel.visible) return;
        const ft = frameTime(t, stage.fps);
        const text = formatValue(valueAt(ft, count, from, to, ease), separators);
        const line = layout(text);
        const box = boxAt(t, win);
        halfSize.x = line.width * box.width / 2;
        boxFade.value = box.opacity;
        panel.position.set(x + 3 * k, y - 3 * liftAt(refTime(t, win) * 60) * k, 0);
        place(letters, text, line.left, t);
        ghost.value = from === to ? 0 : ghostAt(ft, count, stage.fps);
        const old = ghost.value > 0 ? formatValue(ghostValue(ft, count, from, to, ease, stage.fps), separators) : '';
        place(previous, old, line.left);
      },
      dispose() {
        geometry.dispose();
        material.dispose();
        atlas.texture.dispose();
      },
    };
  },
};

export default template;
