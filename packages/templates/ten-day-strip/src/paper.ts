import type { SetupContext } from '@allay/template-sdk';
import { AXIS, DELAYS, FRONT, HEIGHT, pagePose } from './track';

// 以纸面上的像素为单位。投影后的纸宽随屏幕纵坐标线性变化，纸面纵坐标要做透视除法。
const PAPER = `
  varying vec2 local;
  uniform vec3 red;
  uniform float flare, height, front;
  void main() {
    float ratio = local.y / max(height, .001);
    float w = mix(1., flare, clamp(ratio, -.05, 1.));
    float x = local.x / w;
    float y = ratio * flare * 198. / w;
    float ax = abs(x);
    float outer = 169.83;
    float d = min(outer-ax, min(y, 198.-y));
    vec3 c;
    float alpha = 1.;
    bool ring = front > .5 && y >= -6.67 && y < 9.67 && ax < 161.
      && abs(mod(x+10.68,21.36)-10.68) < 3.;
    if (ring) {
      c = vec3(y < 3.5 ? .89 : .63);
    } else if (d < 0. || (ax > outer-3.2 && (y < 3.2 || y > 194.8))) {
      if (front > .5 || local.y < height-.5) discard;
      vec2 shadow = max(vec2(abs(local.x)-outer*flare, local.y-height-1.4), 0.);
      alpha = .74*exp(-dot(shadow,shadow)/15.);
      if (alpha < .003) discard;
      c = vec3(0.);
    } else {
      if (y < 49.67) {
        // 亮边跨过左上角，右侧与顶部的交接处各退一级。
        float bevel = y < 6.33 ? 9.5 : 6.33;
        c = red * mix(vec3(1.),vec3(.849,1.,.892),smoothstep(29.,32.,y));
        if (x > 163.5) c = red * .165;
        else if (y < 6.33) c = red*1.12 + vec3(0.,.084,.143);
        else if (x < -outer+bevel || (x < -160.3 && y < 9.67)) c = red*1.1 + vec3(0.,.041,.078);
      } else {
        c = vec3(x < -163.5 && y < 191.33 ? 1. : x > 163.5 || y >= 191.33 ? .0865 : .552);
        vec2 grid = vec2(x+144.33,y-63.67);
        if (grid.x >= 0. && grid.y >= 0. && grid.x < 288.67 && grid.y < 114.) {
          vec2 cell = mod(grid,vec2(57.7333,57.));
          float upper = min(cell.x,cell.y);
          float lower = min(57.7333-cell.x,57.-cell.y);
          c = vec3(upper < 3.33 ? (lower < 3.33 ? .32 : .073) : lower < 3.33 ? 1. : .352);
        }
      }
      if (front < .5) c *= .60;
    }
    gl_FragColor = vec4(c,alpha);
    #include <colorspace_fragment>
  }`;

export function makePaper(ctx: SetupContext, color: string) {
  const { THREE } = ctx;
  const geometry = new THREE.PlaneGeometry(470, HEIGHT + 40);
  const red = { value: new THREE.Color(color) };
  const pages = DELAYS.map((_, index) => {
    const flare = { value: 1 };
    const height = { value: HEIGHT };
    const material = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: { red, flare, height, front: { value: Number(index === FRONT) } },
      vertexShader: `varying vec2 local;
        void main() {
          local = vec2(position.x,99.-position.y);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.);
        }`,
      fragmentShader: PAPER,
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(0, 180 - AXIS - HEIGHT / 2, index);
    return { mesh, material, flare, height };
  });
  return {
    pages,
    update(f: number) {
      for (const [index, page] of pages.entries()) {
        const pose = pagePose(f, index);
        page.mesh.visible = pose.visible;
        page.height.value = pose.height;
        page.flare.value = pose.flare;
      }
    },
    dispose() {
      geometry.dispose();
      for (const { material } of pages) material.dispose();
    },
  };
}
