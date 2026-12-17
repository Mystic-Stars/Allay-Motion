import type { FontStyle, SetupContext } from '@allay/template-sdk';
import { VERTEX } from './stage';

// 在字形内部按到四面笔画边缘的距离着色。宽横笔只在外沿发亮，投影沿正下方落下。
const FACE = /* glsl */ `
varying vec2 uv0;
uniform sampler2D ink;
uniform vec2 gridSize;
uniform float opacity, relief;
float alphaAt(vec2 p){
  vec2 w=max(vec2(.32),fwidth(p)*.65);
  vec2 f=smoothstep(.5-w,.5+w,fract(p-.5));
  vec2 a=(floor(p-.5)+.5)/gridSize;
  vec2 d=1./gridSize;
  return mix(mix(texture2D(ink,a).a,texture2D(ink,a+vec2(d.x,0.)).a,f.x),
             mix(texture2D(ink,a+vec2(0.,d.y)).a,texture2D(ink,a+d).a,f.x),f.y);
}
void main(){
  vec2 p=uv0*gridSize;
  float face=alphaAt(p);
  vec3 c=vec3(1.,.985,.985);
  float a=face*face;
  if(relief>.5){
    float shadow=alphaAt(p-vec2(0.,2.25));
    vec2 f=fract(p);
    vec3 edge=texture2D(ink,uv0).rgb;
    float rim=edge.r*exp(-3.6*f.y)+.5*edge.g*exp(-4.*(1.-f.y));
    rim+=.43*(mod(round(edge.b*3.),2.)*exp(-4.*f.x)+step(.6,edge.b)*exp(-4.*(1.-f.x)));
    vec3 red=mix(vec3(1.,.012,.029),vec3(.97,.017,.038),uv0.y);
    face=pow(face,1.12);
    a=face+(1.-face)*shadow;
    c=mix(vec3(.265,.005,.01),mix(red,vec3(1.),min(.55,.32*rim)),face/max(a,.001));
  }
  gl_FragColor=vec4(c,opacity*a);
  #include <colorspace_fragment>
}`;

export function letter(ctx: SetupContext, text: string, font: FontStyle, title: boolean) {
  const { THREE } = ctx;
  const size = title ? 6.18 : 3.84;
  const bitmap = ctx.text.rasterize({ text, font: { ...font, shadow: false }, size, cells: 2, align: 'left' });
  const { width, height, data } = bitmap;
  const game = font.family === 'embedded:default' || font.family === 'minecraft:default';
  // 只延伸普通游戏字体中已有的下伸笔，避免改到用户字体和相邻字素。
  const extra = !title && game && height === 16 && /^[gpqy]$/u.test(text) && !font.italic && !font.underline
    && !font.strikethrough && !font.outline && data.subarray(15 * width).some(Boolean) ? 2 : 0;
  const w = width + 2, h = height + extra + (title ? 5 : 2);
  const pixels = new Uint8Array(w * h * 4);
  const at = (x: number, y: number) => x >= 0 && x < width && y >= 0 && y < height + extra && data[Math.min(y, height - 1) * width + x];
  for (let y = 0; y < height + extra; y++) {
    for (let x = 0; x < width; x++) {
      if (!at(x, y)) continue;
      const k = ((y + 1) * w + x + 1) * 4;
      pixels[k] = at(x, y - 1) ? 0 : 255;
      pixels[k + 1] = at(x, y + 1) ? 0 : 255;
      pixels[k + 2] = (at(x - 1, y) ? 0 : 85) + (at(x + 1, y) ? 0 : 170);
      pixels[k + 3] = 255;
    }
  }
  const ink = new THREE.DataTexture(pixels, w, h, THREE.RGBAFormat);
  ink.magFilter = ink.minFilter = THREE.NearestFilter;
  ink.needsUpdate = true;
  const opacity = { value: 1 };
  const material = new THREE.ShaderMaterial({
    uniforms: { ink: { value: ink }, gridSize: { value: new THREE.Vector2(w, h) }, opacity, relief: { value: title ? 1 : 0 } },
    vertexShader: VERTEX, fragmentShader: FACE, transparent: true, depthWrite: false,
  });
  const plane = new THREE.PlaneGeometry(w * size / 2, h * size / 2);
  const mesh = new THREE.Mesh(plane, material);
  mesh.position.y = -(h - height - 2) * size / 4;
  const object = new THREE.Group();
  object.add(mesh);
  return {
    object, width: width * size / 2,
    setOpacity(value: number) { opacity.value = value; },
    dispose() { ink.dispose(); plane.dispose(); material.dispose(); },
  };
}
