import type { SetupContext, TemplateModule } from '@allay/template-sdk';
import { bool, num, rgbOf } from '../../_lib/src/gui-kit';
import { refDurations, refFrameAt, timeAtRef } from '../../_lib/src/ref-track';
import { linearColor, shaderQuad, shaderSeed } from '../../_lib/src/shader-kit';
import { overlayWindows } from '../../_lib/src/timing';
import {
  ADMIT, CUES, MAIN, ROW_OFFSET, SEG, SWEEP, disintegrate, frontY, glintX, gridWidth,
  mainY, placement, radius, railLength, sag, thumbBottom, tickPhase,
} from './layout';
import { headings, nameplates } from './lettering';
import { portraits } from './portraits';
import { closingShader, panelShader, sweepShader } from './stage';
import { titleShader } from './title';

// 边框和槽底各自的中间色。换色沿用该行的明度比例和色偏。
const PALETTE = [
  ['#FA111C', '#78000D'], ['#EEFC12', '#827408'], ['#40FF14', '#279808'],
  ['#14FF94', '#0F9746'], ['#199EDB', '#106D83'], ['#3912E7', '#05007F'],
  ['#C700E8', '#59007F'], ['#6B10ED', '#1E0093'], ['#E90798', '#77005D'],
  ['#E991AC', '#77495B'],
] as const;

function swatches({ params, THREE }: SetupContext) {
  function rgb(hex: string) {
    const value = Number.parseInt(hex.slice(1, 7), 16);
    return new THREE.Vector3(value >> 16, (value >> 8) & 255, value & 255);
  }
  const rims = PALETTE.map(([rim], row) => {
    const key = row === MAIN ? 'seal' : 'color' + (row + 1);
    return rgb(rgbOf(params[key], rim));
  });
  const fills = PALETTE.map(([rim, fill], row) => {
    const base = rgb(rim);
    const face = rgb(fill);
    const selected = rims[row]!;
    const ratio = Math.max(face.x, face.y, face.z) / Math.max(base.x, base.y, base.z);
    return face.add(selected.clone().sub(base).multiplyScalar(ratio));
  });
  return { rims, fills, background: rgb(rgbOf(params.backdrop, '#505050')) };
}

const template: TemplateModule = {
  async setup(ctx) {
    const { THREE, stage, params } = ctx;
    const defaults = refDurations(SEG);
    const win = overlayWindows(
      stage.fps, num(params.inDuration, defaults.inDuration),
      num(params.hold, defaults.hold), num(params.outDuration, defaults.outDuration),
    );
    const shine = bool(params.shine, true);
    for (const [event, sound, volume] of CUES) {
      if (!shine && sound === 'shineSound') continue;
      const id = params[sound];
      const gain = num(params[volume], .3);
      if (typeof id === 'string' && id && gain > 0) ctx.audio.cue(id, timeAtRef(event, win, SEG), { gain });
    }
    const place = placement(ctx);
    const { x, y, unit } = place;
    const palette = swatches(ctx);
    const tags = nameplates(ctx);
    const titles = headings(ctx);
    const shared = {
      uOrigin: { value: new THREE.Vector2(x, y) },
      uUnit: { value: unit },
      uFrame: { value: 0 },
    };
    const closing = {
      uFade: { value: 0 },
      uRadius: { value: 0 },
      uGrid: { value: new THREE.Vector2() },
    };
    const post = ctx.post(closingShader, closing);
    const track = {
      uMain: { value: 0 },
      uThumb: { value: 0 },
      uRail: { value: 0 },
      uTicks: { value: 0 },
      uFront: { value: 0 },
      uSag: { value: 0 },
      uJoined: { value: false },
    };
    const panel = shaderQuad(ctx, {
      fragment: panelShader, renderOrder: 0,
      uniforms: {
        ...shared, ...track,
        uBackground: { value: palette.background }, uSeed: { value: shaderSeed(params.seed) },
        uRims: { value: palette.rims }, uFills: { value: palette.fills },
        uOffsets: { value: ROW_OFFSET }, uNames: { value: tags.texture }, uWidths: { value: tags.widths },
      },
    });
    const members = await portraits(ctx, place, shared);
    const glint = { value: 0 };
    const sweep = shaderQuad(ctx, {
      width: 246 * unit, height: 62 * unit, renderOrder: 2, fragment: sweepShader,
      uniforms: { uGlint: glint },
    });
    const header = shaderQuad(ctx, {
      width: 264 * unit, height: 100 * unit, renderOrder: 3, fragment: titleShader,
      uniforms: {
        ...shared,
        uGlyphs: { value: titles.texture }, uLetters: { value: titles.poses },
        uGold: { value: linearColor(ctx, params.gold, '#F6CA58') },
        uWhite: { value: linearColor(ctx, params.white, '#FFFFFF') },
      },
    });
    header.mesh.position.set(x, y + 130 * unit, 3);
    return {
      duration: win.duration,
      cutTime: null,
      update(t) {
        // 消除秒与帧互换带来的末位误差，避免恰到提示帧时落在切换点左侧。
        const frame = Math.round(refFrameAt(t, win, SEG) * 1e9) / 1e9;
        const visible = t > win.in.start && t < win.out.end && frame > 2 && frame < 213;
        const center = mainY(frame);
        const fade = disintegrate(frame);
        // 圆窗是一帧一级的像素遮片，不能让快门在相邻的两套格网之间混色。
        const step = Math.round(frame);
        const columns = gridWidth(step);
        shared.uFrame.value = frame;
        post.enabled = visible && fade > 0;
        closing.uFade.value = fade;
        closing.uRadius.value = radius(step);
        const rows = Math.floor(columns * .54);
        closing.uGrid.value.set(Math.max(1, Math.round(columns * stage.width / stage.height * 9 / 16)), rows);
        track.uMain.value = center;
        track.uThumb.value = thumbBottom(frame);
        track.uRail.value = railLength(frame);
        track.uTicks.value = tickPhase(frame);
        track.uFront.value = frontY(frame);
        track.uSag.value = sag(frame);
        track.uJoined.value = frame >= ADMIT;
        panel.mesh.visible = visible;
        members.update(frame, center, visible);
        glint.value = glintX(frame);
        sweep.mesh.visible = visible && shine && frame >= SWEEP && frame < 158;
        sweep.mesh.position.set(x - 5.96 * unit, y + (180 - center) * unit, 2);
        header.mesh.visible = visible && frame > 4;
        titles.update(frame);
      },
      dispose() {
        members.dispose();
        header.dispose();
        sweep.dispose();
        panel.dispose();
        tags.texture.dispose();
        titles.texture.dispose();
      },
    };
  },
};
export default template;
