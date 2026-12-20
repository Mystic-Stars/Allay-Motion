import type { SetupContext } from '@allay/template-sdk';
import { fontOf } from '../../_lib/src/gui-kit';
import type { showcase } from '../../_lib/src/showcase';
import { lineAt } from './layout';

type Scene = ReturnType<typeof showcase>;

// 整行排版一次，沿字面横坐标移动亮度前沿。右边界随面板展开，字宽始终不变。
export function ledgerLine(ctx: SetupContext, s: Scene, group: Scene['root'], text: string, row: number, maxWidth: number) {
  const fontKey = row ? 'noteFont' : 'font';
  const font = fontOf(ctx.params[fontKey]);
  const size = row ? 1.88 : 2.23;
  const y = row ? -3.27 + (row - 1) * 17.43 : -25.75;
  const color = row ? '#ADA4B3' : '#F334FF';
  if (font.family !== 'embedded:default' || font.italic || font.underline || font.outline) {
    // 保留手选字体的字距、斜体和下划线。
    const line = s.label(group, fontKey, -76, y, size, maxWidth, color, 'left', text, fontKey);
    const end = Math.min(maxWidth, line.line.width);
    return (f: number, width: number) => {
      const p = lineAt(f, row, width);
      line.holder.visible = p.clip >= end;
      line.line.setOpacity(Math.max(0, Math.min(1, p.front / Math.max(1, end))));
    };
  }
  const { THREE } = ctx;
  const b = ctx.text.rasterize({ text: text || ' ', font, size, cells: 2, align: 'left' });
  if (!b.width || !b.height) return () => undefined;
  const tex = s.keep(new THREE.DataTexture(Uint8Array.from(b.data, v => v * 255), b.width, b.height, THREE.RedFormat));
  // 采样覆盖率，避免小字号等比缩放时同一笔画在一像素与两像素之间反复跳变。
  tex.magFilter = tex.minFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  // f70、182 字面宽度分别是 162、211，增加横向字距时保持字高。
  const w = Math.min(maxWidth, b.width * size / 2 * (row ? .996 : 1.06));
  const h = b.height * Math.min(size / 2, w / b.width);
  const reveal = { value: new THREE.Vector2() };
  const plane = s.plane(group, w + 3, h + 3, 2, `
    varying vec2 screen;
    uniform sampler2D ink;
    uniform vec2 dim,reveal;
    uniform vec3 face;
    uniform bool shadow;
    float sampleInk(vec2 pt){
      vec2 uv=pt/dim;
      if(min(uv.x,uv.y)<0.||max(uv.x,uv.y)>=1.)return 0.;
      return texture2D(ink,uv).r;
    }
    void main(){
      vec2 p=screen*(dim+3.);
      if(p.x>reveal.y)discard;
      float light=smoothstep(-21.,21.,reveal.x-p.x);
      float v=sampleInk(p);
      float shade=shadow?sampleInk(p-vec2(2.)):0.;
      gl_FragColor=vec4(face*mix(.055,1.,v),light*max(v,shade*.84));
      #include <colorspace_fragment>
    }`, { ink: { value: tex }, dim: { value: new THREE.Vector2(w, h) }, reveal,
      face: { value: new THREE.Color(color) }, shadow: { value: !!font.shadow } });
  plane.position.y = -y - 1.5;
  return (f: number, width: number) => {
    const p = lineAt(f, row, width);
    plane.position.x = (row ? -75.72 : -75.9) + (w + 3) / 2 + p.shift;
    reveal.value.set(p.front, p.clip - p.shift);
  };
}
