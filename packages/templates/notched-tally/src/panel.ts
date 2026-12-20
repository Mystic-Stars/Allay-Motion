import type { SetupContext } from '@allay/template-sdk';
import { BLOCK_DIGIT } from '../../_lib/src/block-digit';
import { alphaOf, rgbOf } from '../../_lib/src/gui-kit';
import type { poseAt, tallyAt } from './layout';

// 签条和读数一起向右推。用同一坐标裁掉左端，展开时不会把末位挤扁。
const FRAGMENT = `
  varying vec2 p;
  uniform vec3 paper, ink;
  uniform float number, remaining, alpha, fill, span, marks, inset;
  ${BLOCK_DIGIT}
  void main() {
    if (p.x > span) discard;
    float x = p.x - 55.0 + inset;
    float y = marks > 0.5 ? (p.y - 11.0) * 1.18 : p.y;
    float places = number >= 100.0 ? 3.0 : number >= 10.0 ? 2.0 : 1.0;
    bool face = false;
    for (int i = 0; i < 3; i++) {
      float k = float(i);
      if (k >= places) break;
      float n = mod(floor(number / pow(10.0, k)), 10.0);
      vec2 q = vec2(k * 74.0 - x, y * 1.018);
      // 原片的 8 在腰线以上有一对短缺口，内孔仍以读数中线对称。
      if (n == 8.0) {
        vec2 a = abs(q);
        bool waist = a.x > 26.0 && abs(q.y - 5.5) < 3.5;
        bool hole = a.x < 3.35 && abs(a.y - 20.0) < 8.3;
        face = face || (a.x < 34.7 && a.y < 53.0 && !waist && !hole);
      } else {
        face = face || digit(q, n);
      }
    }
    vec2 d = abs(vec2(x - places * 74.0 + 27.0, y));
    face = face || (max(d.x,d.y) < 31.0 && min(d.x,d.y) < 11.0);
    vec3 color = face ? ink : paper;
    float opacity = face ? 1.0 : fill;
    if (marks > 0.5 && abs(p.y + 55.0) < 7.0 && p.x >= 21.0 && p.x < 211.0) {
      float cell = (211.0 - p.x) / 38.0;
      if (fract(cell) < 0.8) {
        color = mix(paper, ink, cell < remaining ? 1.0 : 0.16);
        opacity = 1.0;
      }
    }
    // 退场时字面下方仍有渐隐的深色底，先合成这两层，再交给引擎叠到底片。
    if (face) {
      float combined = alpha + (1.0 - alpha) * fill * alpha;
      color = mix(paper, ink, pow(alpha / max(combined, 0.0001), 2.2));
      opacity = 1.0 + (1.0 - alpha) * fill;
    }
    gl_FragColor = vec4(color, opacity * alpha);
    #include <colorspace_fragment>
  }`;

export function numberPanel(ctx: SetupContext) {
  const { THREE, params } = ctx;
  const span = { value: 0 };
  const inset = { value: 0 };
  const alpha = { value: 0 };
  const number = { value: 0 };
  const remaining = { value: 0 };
  const geometry = new THREE.PlaneGeometry(480, 148);
  const material = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    uniforms: {
      span, inset, alpha, number, remaining, marks: { value: params.showNotches ? 1 : 0 },
      ink: { value: new THREE.Color(rgbOf(params.digitColor, '#FFFFFF')) },
      paper: { value: new THREE.Color(rgbOf(params.panelColor, '#000000')) },
      fill: { value: alphaOf(params.panelColor ?? '#000000CC') },
    },
    vertexShader: `varying vec2 p;
      void main() { p = vec2(240.0-position.x, position.y); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: FRAGMENT,
  });
  const object = new THREE.Mesh(geometry, material);
  return {
    object,
    update(pose: ReturnType<typeof poseAt>, count: ReturnType<typeof tallyAt>, shift: number) {
      inset.value = shift;
      const k = pose.half / 74;
      object.visible = pose.panelAlpha > 0;
      object.position.set(pose.right - 240 * k, 0, -260);
      object.scale.setScalar(k);
      span.value = (pose.right - pose.left) / k;
      alpha.value = pose.panelAlpha;
      number.value = count.value;
      remaining.value = count.rest;
    },
    dispose() {
      geometry.dispose();
      material.dispose();
    },
  };
}
