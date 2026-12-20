import type { SetupContext } from '@allay/template-sdk';
import { fontOf, rgbOf, str } from '../../_lib/src/gui-kit';
import type { showcase } from '../../_lib/src/showcase';
import type { inspect } from './layout';

// 逐字取运行时字形，保留 t 的升部及 e 的字腔。按字重扩墨，字间另留一道空隙。
function bitmap(ctx: SetupContext) {
  const font = fontOf(ctx.params.font);
  const word = str(ctx.params.title, 'text').trim();
  const glyphs = Array.from(word, ch => {
    const raster = ctx.text.rasterize({ text: ch, size: 2, cells: 2, font });
    const { width, height, data } = raster;
    let x0 = width, x1 = 0, y0 = height, y1 = 0;
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        if (!data[y * width + x]) continue;
        x0 = Math.min(x0, x);
        x1 = Math.max(x1, x + 1);
        y0 = Math.min(y0, y);
        y1 = Math.max(y1, y + 1);
      }
    }
    return { ch, raster, x0, y0, w: x1 - x0, h: y1 - y0 };
  });
  const cell = 48;
  const width = Math.max(1, glyphs.length * cell);
  const pixels = new Uint8Array(width * 64 * 4);
  glyphs.forEach(({ ch, raster, x0, y0, w, h }, i) => {
    if (w <= 0 || h <= 0) return;
    const lift = /^[acegmnopqrsuvwxyz]$/.test(ch) ? 4 : 0;
    const stem = ch === 't';
    const weight = font.bold ? 11 : 9;
    for (let y = lift; y < 64; y++) {
      const row = Math.floor((y - lift) * h / (64 - lift)) + y0;
      for (let x = 0; x < cell - 3; x++) {
        // 首枚 t 的纵笔贴近左边，横臂朝内伸展。按字格重新定位墨迹，其他字体仍读取实际栅格。
        const local = stem && i === 0 ? Math.min(cell - 4, x * .78 + 9) : x;
        const end = Math.min(w - 1, Math.floor(local * w / (cell - 3 - weight)));
        const begin = Math.max(0, Math.floor((local - weight) * w / (cell - 3 - weight)));
        for (let px = begin; px <= end; px++) {
          if (!raster.data[row * raster.width + x0 + px]) continue;
          pixels[((63 - y) * width + i * cell + x) * 4 + 3] = 255;
          break;
        }
      }
    }
  });
  const tex = new ctx.THREE.DataTexture(pixels, width, 64, ctx.THREE.RGBAFormat);
  tex.magFilter = tex.minFilter = ctx.THREE.NearestFilter;
  tex.needsUpdate = true;
  return tex;
}

export function lettering(ctx: SetupContext, s: ReturnType<typeof showcase>) {
  const group = s.group(0, 0, -195);
  const opacity = { value: 0 }, white = { value: 0 };
  s.plane(group, 1, 1, 0, `varying vec2 screen;
    uniform sampler2D glyphs;
    uniform vec3 pink;
    uniform float opacity,white;
    void main(){
      float u=(screen.x-.5)/mix(.895,1.034,screen.y)+.5;
      if(u<0. || u>=1. || texture2D(glyphs,vec2(u,1.-screen.y)).a<.5) discard;
      vec3 top=mix(pink*vec3(.57,.39,1.),pink,white);
      vec3 foot=mix(vec3(.90,.36,.88),vec3(.96,.92,.98),white);
      vec3 c=mix(top,foot,smoothstep(.07,1.,screen.y));
      gl_FragColor=vec4(c,opacity);
    }`, {
    glyphs: { value: s.keep(bitmap(ctx)) },
    pink: { value: new ctx.THREE.Color(rgbOf(ctx.params.pink, '#FE68FF')) },
    opacity, white,
  });
  return (p: ReturnType<typeof inspect>) => {
    group.visible = p.title > 0;
    group.position.set(-1, p.rise, -195);
    group.scale.set(p.width * .94, p.height * .94, 1);
    group.rotation.z = p.tilt;
    opacity.value = p.title;
    white.value = Math.min(.86, p.white);
  };
}
