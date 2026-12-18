import type { FontStyle, SetupContext } from '@allay/template-sdk';

// 保持像素字的直角，只在格线两侧做亚像素覆盖。纹理来自本次排版，不保存字形。
const VERTEX = /* glsl */ `
varying vec2 uv0;
void main(){
  uv0=uv;
  gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
}`;
const FRAGMENT = /* glsl */ `
uniform sampler2D ink;
uniform vec2 grid;
uniform float opacity;
uniform vec3 color;
varying vec2 uv0;
void main(){
  vec2 p=uv0*grid-.5;
  vec2 w=max(vec2(.36),fwidth(p)*.62);
  vec2 f=smoothstep(.5-w,.5+w,fract(p));
  vec2 a=(floor(p)+.5)/grid, d=1./grid;
  float mask=mix(mix(texture2D(ink,a).a,texture2D(ink,a+vec2(d.x,0.)).a,f.x),
                 mix(texture2D(ink,a+vec2(0.,d.y)).a,texture2D(ink,a+d).a,f.x),f.y);
  gl_FragColor=vec4(color,opacity*mask*mask);
  #include <colorspace_fragment>
}`;

export function notePart(ctx: SetupContext, text: string, font: FontStyle, size: number) {
  const { THREE } = ctx;
  const style = { ...font, shadow: false };
  const game = font.family === 'embedded:default' || font.family === 'minecraft:default';
  const bmp = game && /^[ -~]+$/u.test(text) && !font.italic && !font.underline && !font.strikethrough && !font.outline
    ? ctx.text.rasterize({ text, font: style, size, cells: 2, align: 'left' }) : null;
  if (!bmp || bmp.height !== 16 || !bmp.width) {
    const line = (color: string) => ctx.text.create({ text, font: style, size, align: 'left', color });
    const face = line('#FFFFFF'), shade = line('#000000');
    const object = new THREE.Group();
    shade.object.position.set(0, -4, -1);
    object.add(shade.object, face.object);
    return { object, width: face.width, setOpacity(a: number) { face.setOpacity(a); shade.setOpacity(a); }, dispose() { /* 文字资源由宿主管理 */ } };
  }
  // 标准七格字身的下伸笔在原片比游戏字多一格。仅延长基线以下已有的墨迹。
  const extra = /[gpqy]/u.test(text) && bmp.data.subarray(15 * bmp.width).some(Boolean) ? 2 : 0;
  const w = bmp.width + 2, h = bmp.height + 2 + extra;
  const data = new Uint8Array(w * h * 4);
  for (let y = 0; y < h - 2; y++) {
    const row = Math.min(y, bmp.height - 1);
    for (let x = 0; x < bmp.width; x++) {
      if (bmp.data[row * bmp.width + x]) data[((h - 2 - y) * w + x + 1) * 4 + 3] = 255;
    }
  }
  const ink = new THREE.DataTexture(data, w, h, THREE.RGBAFormat);
  ink.magFilter = ink.minFilter = THREE.NearestFilter;
  ink.needsUpdate = true;
  const unit = size / 2, width = bmp.width * unit;
  const plane = new THREE.PlaneGeometry(w * unit, h * unit);
  const object = new THREE.Group();
  const opacity = { value: 1 };
  const layers = [0x000000, 0xffffff].map((color, i) => {
    const material = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, vertexShader: VERTEX, fragmentShader: FRAGMENT,
      uniforms: { opacity, color: { value: new THREE.Color(color) }, ink: { value: ink }, grid: { value: new THREE.Vector2(w, h) } },
    });
    const layer = new THREE.Mesh(plane, material);
    layer.position.set(width / 2, -extra * unit / 2 - (i ? 0 : 4), i - 1);
    object.add(layer);
    return material;
  });
  return {
    object, width, setOpacity(a: number) { opacity.value = a; },
    dispose() { for (const mat of layers) mat.dispose(); plane.dispose(); ink.dispose(); },
  };
}
