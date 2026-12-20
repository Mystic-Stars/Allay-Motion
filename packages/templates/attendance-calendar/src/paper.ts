import type { SetupContext } from '@allay/template-sdk';
import { AXIS, FRONT, HEIGHT, paperAt } from './layout';

// 灰纸、凹槽与装订件采用同一投影。这里的纵坐标从装订轴向下量，单位为 360 高的画面像素。
const PAPER = `
  varying vec2 p;
  uniform float height, flare, front;
  uniform vec3 red;
  vec3 binding(float x, float y) {
    float ax = abs(x);
    bool badge = ax < 36.85;
    float side = (badge ? 36.85 : 226.25)-ax;
    float top = y+(badge ? 10.1 : 6.2);
    float bottom = (badge ? 68.25 : 63.95)-y;
    float rim = min(top,side);
    if (rim < (badge ? 2.4 : 3.15) || bottom < 1.7) return red*vec3(.084,.09,.14);
    if (bottom < 7.5) return red*vec3(.306,.31,.36);
    float inset = min(side,top);
    float shine = badge ? 9.5 : 9.3;
    if (x < 0. && max(top,side)<shine+2. && min(top,side)<shine-.3) return vec3(1.);
    vec3 c = red;
    if (inset < shine && y<27.) c = red*vec3(1.32,1.32,1.45)*(1.+.26*exp(-max(0.,inset-3.1)/2.));
    else if (top < 15. || side < 15.) c = red*vec3(1.035,1.,1.);
    float border = badge ? 9.7 : 15.;
    float inner = min(inset-border,bottom-(badge ? 14.6 : 19.9));
    if (inner >= 0.) {
      c = red*vec3(.5,.5,.46);
      if (inner < 3.1) c = red*(y>26. ? vec3(1.36,1.3,1.52) : vec3(.35,.35,.38));
      else c *= 1.-.16*exp(-(inner-3.)*.48);
    }
    return c;
  }

  void main() {
    float ratio = p.y/max(height,.001);
    float w = mix(1.,flare,clamp(ratio,-.12,1.));
    float x = p.x/w+10.5;
    float y = ratio*flare*214./w;
    float ax = abs(x);
    vec3 c;
    float alpha = 1.;
    bool tab = ax < 226.25 && y >= -6.2 && y < 63.95;
    bool badge = ax < 36.85 && y >= -10.1 && y < 68.25;
    bool ring = ax>52. && ax<209. && abs(mod(ax+14.5-step(0.,x)*.45,29.)-14.5)<3.9;
    if (ring && y>=-20.1 && y<2.) {
      c = vec3(y < -6.45 ? .88 : .62);
    } else if (badge || tab) {
      c = binding(x,y);
    } else if (ax < 213.15 && y>=0. && y<214. && !(ax>210. && y>=210.5)) {
      c = vec3(x < -207.1 && y<209.5 ? 1. : y>=209.5 || x>206.65 ? .0865 : .558);
      float dx = x-.52;
      if (abs(dx)<200.62 && y>=80.1 && y<145.4) {
        float u = mod(dx+200.62,66.8733);
        bool dark = u<4.28 || y<83.32;
        bool light = u>62.65 || y>142.52;
        c = vec3(dark && light ? .34 : dark ? .055 : light ? 1. : .346);
      } else if (abs(dx)<115.76 && y>=156.95 && y<199.84) {
        float d = min(dx+115.76,y-156.95);
        float b = min(115.76-dx,199.84-y);
        c = vec3(min(d,b)<1.55 ? (d<b ? 0. : 1.) : .088);
      }
    } else {
      vec2 dist = max(vec2((ax-213.15)*w,p.y-height-1.3),0.);
      if (p.y<0.) discard;
      alpha = (front>.5 ? .48 : .81)*exp(-dot(dist,dist)/23.);
      if (alpha<.003) discard;
      c = vec3(0.);
    }
    gl_FragColor = vec4(c,alpha);
    #include <colorspace_fragment>
  }`;

export function makePages(ctx: SetupContext, accent: string) {
  const { THREE } = ctx;
  const geometry = new THREE.PlaneGeometry(618, HEIGHT + 62);
  const red = { value: new THREE.Color(accent) };
  const pages = Array.from({ length: FRONT + 1 }, (_, index) => {
    const height = { value: 0 };
    const flare = { value: 1 };
    const material = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: { height, flare, red, front: { value: Number(index === FRONT) } },
      vertexShader: `varying vec2 p;
        void main() {
          p=vec2(position.x,107.-position.y);
          gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
        }`,
      fragmentShader: PAPER,
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(0, 180 - AXIS - HEIGHT / 2, index);
    return { mesh, material, height, flare };
  });
  return {
    pages,
    update(f: number) {
      pages.forEach(({ mesh, height, flare }, i) => {
        const page = paperAt(f, i);
        mesh.position.y = 180 - page.axis - HEIGHT / 2;
        mesh.visible = page.visible;
        height.value = page.height;
        flare.value = page.flare;
      });
    },
    dispose() {
      for (const { material } of pages) material.dispose();
      geometry.dispose();
    },
  };
}
