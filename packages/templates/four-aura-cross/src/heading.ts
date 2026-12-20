import type { SetupContext } from '@allay/template-sdk';
import { blurAlpha } from '../../_lib/src/soft-silhouette';

// 六个字各占 42–43 像素，竖笔 15–16，横笔 8。给下沿的反射和失焦留出透明边。
const starts = [0, 47, 93, 140, 187, 234];
export function headingAlpha() {
  const mask = new Uint8Array(276 * 42);
  for (const [i, start] of starts.entries()) {
    const w = i === 1 || i === 5 ? 42 : 43;
    for (let y = 0; y < 42; y++) for (let x = 0; x < w; x++) {
      const left = x < 16, right = x >= w - 16;
      const end = x < 7 || x >= w - 7;
      let on = false;
      switch (i) {
        case 0: on = left || right || y >= 27 || (y >= 22 && x >= 19 && x < 24); break;
        case 1: on = left || y < 8 || (x < 29 && y >= 14 && y < 23) || y >= 34; break;
        case 2: on = (y >= 5 || !end) && (left || right || y < 8 || (y >= 14 && y < 23)); break;
        case 3: on = left || ((x < 36 || (y >= 6 && y < 15)) && (y < 8 || (y >= 14 && y < 23) || (right && y < 15))); break;
        case 4: on = (y >= 5 && y < 37 || !end) && (left || right || y < 8 || y >= 34); break;
        case 5: on = left || right || (x < 22 ? y >= 7 && y < 22 : y >= 14 && y < 29); break;
      }
      if (on) mask[(41 - y) * 276 + start + x] = 255;
    }
  }
  return mask;
}

export function heading(ctx: SetupContext, ink: InstanceType<SetupContext['THREE']['Color']>) {
  const { THREE } = ctx;
  const data = headingAlpha();
  const soft = blurAlpha(data, 276, 42, 20, 7);
  const diffuse = blurAlpha(data, 276, 42, 20, 16);
  const pixels = new Uint8Array(316 * 82 * 4);
  for (let i = 0; i < soft.length; i++) {
    const x = i % 316 - 20, y = Math.floor(i / 316) - 20;
    pixels[4 * i] = x >= 0 && x < 276 && y >= 0 && y < 42 ? data[276 * y + x]! : 0;
    pixels[4 * i + 1] = Math.round(255 * soft[i]!);
    pixels[4 * i + 2] = Math.round(255 * diffuse[i]!);
    pixels[4 * i + 3] = 255;
  }
  const map = new THREE.DataTexture(pixels, 316, 82, THREE.RGBAFormat);
  map.magFilter = map.minFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  const focus = { value: 0 }, alpha = { value: 0 };
  const geometry = new THREE.PlaneGeometry(316, 82);
  const material = new THREE.ShaderMaterial({
    transparent: true, depthTest: false, depthWrite: false,
    uniforms: { map: { value: map }, ink: { value: ink }, alpha, focus },
    vertexShader: `varying vec2 st;
    void main(){st=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader: `varying vec2 st;
    uniform sampler2D map;
    uniform vec3 ink;
    uniform float alpha,focus;
    void main(){
      vec3 weights=texture2D(map,st).rgb;
      float a=mix(mix(weights.b,weights.g,smoothstep(.02,.48,focus)),weights.r,smoothstep(.48,.99,focus));
      vec2 p=(st-.5)*vec2(316.,-82.);
      float red=exp(-pow(abs(p.x+33.)/84.,2.));
      float blue=exp(-pow(abs(p.x-35.)/85.,2.));
      float beam=exp(-pow(abs(p.y+.09*p.x+6.)/12.,2.));
      float rim=1.-smoothstep(92.,146.,abs(p.x));
      vec3 c=ink*vec3(.43+1.41*red+.031*beam,.91-.42*red,.24+.71*blue+.61*beam);
      c*=1.-.91*smoothstep(-3.,22.,p.y);
      c=mix(c,ink*vec3(.37,.72,.31),.84*(1.-rim)*(1.-beam));
      c=mix(c,vec3(dot(c,vec3(.3,.51,.19))),.7*(1.-focus));
      gl_FragColor=vec4(c,alpha*a*(1.-smoothstep(9.,24.,p.y)));
      #include <colorspace_fragment>
    }`
  });
  const object = new THREE.Mesh(geometry, material);
  object.renderOrder = -4;
  return {
    object, width: 276,
    setOpacity(value: number) { alpha.value = value; },
    setFocus(value: number) { focus.value = value; },
    dispose() { geometry.dispose(); material.dispose(); map.dispose(); }
  };
}
