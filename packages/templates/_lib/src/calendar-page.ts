// 一张纸以顶部装订线为轴，翻下时下缘比上缘靠近镜头。逐行做投影，格线和边框一起变形。
import type { SetupContext } from '@allay/template-sdk';
import { FRONT, pagePose } from './calendar-track';

const PAPER = `
  varying vec2 pos;
  uniform float flare, light, bold, front, grid;
  uniform vec3 accent;
  void main() {
    float y = pos.y;
    float x = pos.x / mix(1.0, flare, clamp(y/594.0, 0.0, 1.0));
    float ax = abs(x);
    vec3 c = vec3(0.0);
    float alpha = 1.0;
    bool ink = bold > 0.5;
    float tab = ink ? 560.0 : 510.0;
    float header = ink ? 162.0 : 150.0;
    float edge = ink ? 520.0 : 510.0;
    if (front > 0.5 && y < 30.0 && y >= (ink ? -44.0 : -22.0) && ax < 485.0 && abs(mod(x + (ink ? 0.0 : 32.2), ink ? 134.0 : 64.4) - (ink ? 67.0 : 32.2)) < 9.0) {
      c = vec3(y < 10.0 ? 0.93 : 0.65);
    } else if (y < header && y >= (ink ? -12.0 : 0.0) && ax < tab) {
      if (ink) {
        float d = min(tab-ax, 1.5 * min(y+12.0, header-y));
        c = accent * (d < 6.0 ? 0.08 : d < 16.0 ? 1.0 : d < 42.0 ? 0.62 : d < 51.0 ? 0.92 : 0.36);
      } else {
        c = accent * (x > 490.0 ? 0.3 : y < 20.0 || x < -490.0 ? 1.35 : 1.0);
      }
    } else if (ax <= edge && y >= 0.0 && y <= 594.0) {
      float d = min(edge - ax, 594.0-y);
      c = vec3(ink && d < 10.0 ? 0.0 : d < (ink ? 30.0 : 20.0) ? (x < -480.0 && y < 570.0 ? 1.0 : 0.085) : 0.56);
      vec2 g = vec2(x+432.5, y-189.5);
      if (grid > 0.5 && g.x >= 0.0 && g.x < 865.0 && g.y >= 0.0 && g.y < 342.0) {
        vec2 cell = mod(g, vec2(173.0,171.0));
        c = vec3(min(cell.x,cell.y)<10.0 ? 0.085 : cell.x>163.0 || cell.y>161.0 ? 1.0 : 0.35);
      }
    } else {
      if (!ink) discard;
      vec2 delta = max(vec2(ax-edge,y-594.0),vec2(0.0));
      delta.y = max(delta.y, -y);
      // 翻动时多张后页相叠，只给每张留一层很淡的投影。
      alpha = (front > 0.5 ? 0.24 : 0.075) * exp(-dot(delta,delta)/3200.0);
      if (alpha < 0.004) discard;
    }
    gl_FragColor = vec4(c * light, alpha);
    #include <colorspace_fragment>
  }`;

export function calendarPage(ctx: SetupContext, index: number, bold: boolean, accent: string, grid: boolean) {
  const { THREE } = ctx;
  const flare = { value: 1 };
  const light = { value: 1 };
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    uniforms: {
      flare, light, bold: { value: Number(bold) }, front: { value: Number(index === FRONT) },
      accent: { value: new THREE.Color(accent) }, grid: { value: Number(grid) },
    },
    vertexShader: `varying vec2 pos;
      void main() { pos = vec2(position.x, 297.0-position.y); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: PAPER,
  });
  const geo = new THREE.PlaneGeometry(1680, 990);
  const paper = new THREE.Mesh(geo, mat);
  paper.position.y = -297;
  const pivot = new THREE.Group();
  pivot.add(paper);
  pivot.position.set(12, 290, index);
  return {
    pivot,
    update(f: number) {
      const pose = pagePose(f, index);
      pivot.visible = pose.visible;
      pivot.scale.y = pose.height / 594;
      flare.value = pose.bottom;
      light.value = index === FRONT ? 1 : 0.65;
      return pose;
    },
    dispose() {
      geo.dispose();
      mat.dispose();
    },
  };
}
