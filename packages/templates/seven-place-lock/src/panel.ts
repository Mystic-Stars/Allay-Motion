import type { FontStyle, SetupContext } from '@allay/template-sdk';

export const GLYPHS = '0123456789,';

// 仅在 setup 中取资源栈的字形。数字共用墨迹基线，逗号保留下伸部和自己的字宽。
export function glyphAtlas(ctx: SetupContext, font: FontStyle) {
  const { THREE } = ctx;
  const masks = Array.from(GLYPHS, (text) => ctx.text.rasterize({ text, size: 25, font, align: 'left' }));
  const widths = masks.map((m) => Math.max(1, m.width));
  const w = Math.max(...widths);
  const h = Math.max(1, ...masks.map((m) => m.height));
  const data = new Uint8Array(w * h * masks.length);
  let top = h;
  let bottom = 0;
  let right = 0;
  for (const [id, mask] of masks.entries()) {
    mask.data.forEach((ink, index) => {
      if (!ink) return;
      const x = index % mask.width;
      const y = Math.floor(index / mask.width);
      data[(y * masks.length + id) * w + x] = 255;
      if (id < 10) {
        top = Math.min(top, y);
        bottom = Math.max(bottom, y + 1);
        right = Math.max(right, x + 1);
      }
    });
  }
  const texture = new THREE.DataTexture(data, w * masks.length, h, THREE.RedFormat);
  texture.minFilter = texture.magFilter = THREE.NearestFilter;
  texture.needsUpdate = true;
  const advance = Math.max(...widths.slice(0, 10));
  const gap = Math.max(0, advance - right);
  return {
    texture, w, h, top: bottom ? top : 0, height: Math.max(1, bottom - top),
    gap, advance, comma: widths[10]!,
  };
}

// 每个槽存中心横坐标、字宽、弹入比例和字形索引。先合成字、底影和框，再整体淡出。
export const PANEL = `
  varying vec2 point;
  uniform vec2 halfSize, cells;
  uniform vec4 letters[9], previous[9];
  uniform vec3 face, shade, border, fill;
  uniform sampler2D atlas;
  uniform float topRow, top, drop, fillAlpha, strength, fade, boxFade, ghost;

  float ink(vec2 p, float id) {
    if (min(p.x,p.y) < 0.0 || p.x >= cells.x || p.y >= cells.y) return 0.0;
    return texture2D(atlas, vec2((id + p.x/cells.x)/11.0, p.y/cells.y)).r;
  }

  vec4 glyph(vec4 slot, float px) {
    float k = slot.z;
    vec2 p = vec2((point.x - slot.x) / (25.0*k) + slot.y*0.5,
                  (top - point.y) / (25.0*k) + topRow);
    if (p.y < -0.5 || p.y > cells.y + drop + 0.5) return vec4(0.0);
    float id = slot.w;
    vec2 f = fract(p);
    vec2 d = sign(f-0.5);
    vec2 aa = 0.5*smoothstep(vec2(0.5-min(0.48,px/k)),vec2(0.5),abs(f-0.5));
    float body = ink(p,id);
    float base = ink(p-vec2(0.0,drop),id);
    float cover = mix(mix(body,ink(p+vec2(d.x,0.0),id),aa.x),ink(p+vec2(0.0,d.y),id),aa.y);
    float sy = fract(p.y-drop)-0.5;
    float shadow = mix(base,ink(p+vec2(0.0,sign(sy)-drop),id),0.5*smoothstep(0.5-min(0.48,px/k),0.5,abs(sy)));
    vec2 exposed = 1.0-vec2(ink(p+vec2(1,0),id),ink(p-vec2(0,1),id));
    vec2 bevel = smoothstep(vec2(0.28,0.56),vec2(1.0),vec2(f.x,1.0-f.y))*exposed;
    vec3 lit = mix(face,vec3(1.0),max(bevel.x*0.91,bevel.y*0.43));
    float a = max(cover,shadow);
    return vec4(mix(shade,lit,cover/max(0.001,a))*a,a);
  }

  void main() {
    float px = max(0.035, fwidth(point.x)/25.0);
    vec2 q = abs(point)-halfSize+10.5;
    float d = length(max(q,0.0))+min(max(q.x,q.y),0.0)-10.5;
    float aa = max(1.0, fwidth(d)*0.61);
    float outer = smoothstep(-aa,aa,d);
    float edge = smoothstep(-aa,aa,d+6.3);
    vec2 falloff = point / max(halfSize,vec2(1.0));
    float light = exp(-dot(falloff*falloff,vec2(3.3,1.7)));
    vec3 inner = fill*(1.0+1.45*light);
    float halo = strength * exp(-max(d,0.0)/30.0);
    float a = mix(mix(fillAlpha,1.0,edge),halo,outer) * boxFade;
    vec3 color = mix(inner,border,edge);
    vec4 front = vec4(0.0);
    vec4 back = vec4(0.0);
    for (int i=0; i<9; ++i) {
      vec4 slot = letters[i];
      if (slot.z > 0.001 && abs(point.x-slot.x) < 12.5*slot.y*slot.z + 4.0) front = glyph(slot,px);
      if (ghost > 0.0) {
        vec4 old = previous[i];
        if (old.z > 0.001 && abs(point.x-old.x) < 12.5*old.y*old.z + 4.0) back = glyph(old,px);
      }
    }
    vec4 text = mix(front,back,ghost);
    float total = text.a + a*(1.0-text.a);
    vec3 rgb = (text.rgb + color*a*(1.0-text.a)) / max(0.0001,total);
    gl_FragColor = vec4(rgb,total*fade);
    #include <colorspace_fragment>
  }`;
