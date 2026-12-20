import type { TemplateModule } from '@allay/template-sdk';
import { num } from '../../_lib/src/gui-kit';
import { PANEL_GROW } from '../../_lib/src/nine-grid';
import { recipeClock, recipePiece } from '../../_lib/src/recipe-grid';
import { events, iconSize, scaleAt, SEG } from './layout';
import { panelAt, tracingGrid } from './panel';

const template: TemplateModule = {
  async setup(ctx) {
    const grid = tracingGrid(ctx);
    const { THREE, stage } = ctx;
    // 包含 3 单位黑框，右、下沿的外扩量各有一半落在中心偏移上。
    const vertical = stage.height > stage.width;
    const dx = PANEL_GROW.right / 2, dy = PANEL_GROW.bottom / 2;
    const half = new THREE.Vector2((vertical ? 115 : 205) + dx, (vertical ? 209 : 121) + dy);
    const plane = new THREE.PlaneGeometry(2 * half.x + 48, 2 * half.y + 48);
    // 第 52、98、140 帧减去空背景后，离黑框 3、6、10 像素处约为 21%、16%、8%。
    const shadow = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: { extent: { value: half } },
      vertexShader: `varying vec2 p;
        void main(){p=position.xy;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
      fragmentShader: `varying vec2 p;uniform vec2 extent;
        void main(){
          vec2 q=abs(p)-extent+6.;
          float d=max(0.,length(max(q,0.))-6.);
          gl_FragColor=vec4(0.,0.,0.,.24*exp(-d*d/85.));
        }`,
    });
    grid.gui.put(new THREE.Mesh(plane, shadow), dx, dy, -66);
    const clock = recipeClock(ctx, SEG);
    const { inputs, result } = events(num(ctx.params.filled, 9));
    const pieces = await Promise.all([...inputs, result].map(async (start, i) => {
      const output = i === inputs.length;
      const { x, y } = grid.positions[output ? 9 : i]!;
      const key = output ? 'result' : `cell${i + 1}`;
      const size = iconSize(ctx.params[key], output);
      const item = await recipePiece(ctx, grid.gui, key, x, y, size, output ? 0 : i + 1, 47);
      if (output) {
        item.holder.position.x += 1;
        item.holder.position.y += .6;
      }
      return { item, output, start };
    }));
    clock.cue(21, 'moveSound', 'moveVolume');
    for (const { item, output, start } of pieces) {
      if (!item.present) continue;
      if (output) clock.cue(start + 5);
      else clock.cue(start + 1, 'fillSound', 'fillVolume');
    }
    clock.cue(226, 'moveSound', 'moveVolume');
    return {
      duration: clock.duration, cutTime: null,
      update(t) {
        const { f, frame, visible } = clock.sample(t);
        grid.draw(panelAt(f), visible && frame >= 3 - 1e-6 && frame < 230 - 1e-6);
        for (const { item, output, start } of pieces) {
          const scale = scaleAt(f, frame, start, output);
          // 放大数字时保留原来的右下锚点，避免下沿随字号移出格子。
          item.pose(scale, scale * (52 / 47), scale * .99);
        }
      },
      dispose() { grid.dispose(); shadow.dispose(); plane.dispose(); },
    };
  },
};
export default template;
