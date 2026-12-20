import type { SetupContext } from '@allay/template-sdk';
import { FRONT, pagePose, sheetLight } from './layout';

// 上沿固定，沿纸面反投影后再画压边、分格和装订环。正片的暗带在每一层纸下方。
const PAPER = `
  varying vec2 point;
  uniform float height, bottom, spread, widening, front, grid, light, backing;
  uniform vec3 accent;

  vec3 gray(float level) {
    return vec3(pow((level + 14.025) / 269.025, 2.4));
  }
  vec3 header(float ax, float y) {
    // 上半框向上受光，下半框的内沿向上受光。外框底部有 5px 的暗红厚度。
    if (y < -1.6 || ax > 184.8) return accent * 0.053;
    if (y >= 47.0) return accent * 0.23;
    bool upper = y < 21.5;
    if (ax > 173.0 || y < 5.6 || y > 39.5) {
      if (upper && (ax > 181.5 || y < 2.2)) return accent * 1.04;
      return accent * (upper ? 0.81 : 0.765);
    }
    if (ax > 169.8 || y < 8.5 || y >= 36.5) return accent * (upper ? 0.23 : 1.0);
    return accent * vec3(0.379, 0.4, 0.35);
  }
  vec3 sheet(float x, float y) {
    float edge = 173.1 - abs(x);
    float lower = 201.0 - y;
    float corner = edge + lower;
    // 多层纸片露出的底面比孤立前页暗，黑带跟随每一页的透视。
    if (front < 0.5 && lower < 7.0) return vec3(0.0);
    if (edge < 3.25 || lower < 3.6 || corner < 10.0) return vec3(0.0);
    if (lower < 10.4 || x > 163.0 || corner < 14.0) return gray(84.0);
    if (x < -164.2) return vec3(1.0);
    vec2 local = vec2(x + 145.0, y - 63.1);
    if (grid > 0.5 && local.x >= 0.0 && local.y >= 0.0 && local.x < 288.5 && local.y < 114.0) {
      vec2 cell = mod(local, vec2(57.7, 57.0));
      if (cell.y < 3.35 || cell.x < 3.55) return gray(72.0);
      if (cell.y > 53.9 || cell.x > 54.4) return vec3(1.0);
      return gray(158.0);
    }
    return gray(197.0);
  }
  vec4 page(float h, float b) {
    float v = point.y / max(0.01, h);
    float width = max(0.7, 1.0 + (b - 1.0) * v);
    float x = point.x / width;
    float y = v * 201.0 * b / width;
    float ax = abs(x);
    float band = max(max(ax - 186.8, ax + y - 236.5), max(-4.0 - y, y - 52.0));
    float rim = max(ax - 173.35, max(y - 201.0, ax + y - 368.5));
    if (front > 0.5 && y > -14.4 && y < 2.6 && ax < 165.0 && abs(mod(x - 0.25, 44.6) - 22.3) < 2.95) {
      return vec4(gray(y < -4.0 ? 245.0 : 228.0), 1.0);
    }
    if (band < 0.0) return vec4(header(ax, y), 1.0);
    if (rim < 0.0 && y >= 0.0) return vec4(sheet(x, y) * light, 1.0);
    // 后页的近投影只压在下沿，整体的软投影由最底下的可见页承担。
    float below = point.y - h;
    float side = max(abs(point.x) - 173.1 * clamp(width, min(b, 1.0), max(b, 1.0)), 0.0);
    float tab = length(max(vec2(abs(point.x) - 186.8, abs(point.y - h * 0.119) - h * 0.139), 0.0));
    float dist = min(tab, length(vec2(side, max(0.0, max(below, -point.y)))));
    float soft = 0.25 * exp(-dist * (0.041 + 0.0021 * dist)) * backing;
    // 初翻时纸张几乎侧立，先限制摊开前的侧向软影。
    soft *= mix(smoothstep(1.,16.,h),1.,smoothstep(0.,23.,h));
    float contact = 0.73 * exp(-max(below, 0.0) * 0.34 - side * 0.55) * step(0.0, point.y);
    return vec4(0.0, 0.0, 0.0, max(soft, contact * (1.0 - backing)));
  }
  void main() {
    vec4 sum = vec4(0.0);
    // 子帧内的快速翻页沿投影方向积分，静止段只算一次。
    if (abs(spread) < 0.12 && abs(widening) < 0.001) {
      sum = page(height, bottom);
    } else {
      for (int i = -2; i <= 2; i++) {
        float t = float(i) * 0.4;
        vec4 layer = page(height + spread * t, bottom + widening * t);
        sum += vec4(layer.rgb * layer.a, layer.a) * 0.2;
      }
      sum.rgb /= max(sum.a, 0.0001);
    }
    if (sum.a < 0.002) discard;
    gl_FragColor = sum;
    #include <colorspace_fragment>
  }`;

export function calendarPage(ctx: SetupContext, index: number, color: string, grid: boolean) {
  const { THREE } = ctx;
  const height = { value: 0 };
  const bottom = { value: 1 };
  const backing = { value: 0 };
  const spread = { value: 0 };
  const widening = { value: 0 };
  const light = sheetLight(index);
  const material = new THREE.ShaderMaterial({
    uniforms: {
      height, bottom, backing, spread, widening, grid: { value: Number(grid) },
      light: { value: light }, front: { value: Number(index === FRONT) },
      accent: { value: new THREE.Color(color) },
    },
    transparent: true,
    depthWrite: false,
    vertexShader: `varying vec2 point;
      uniform float height;
      void main() {
        point = vec2(position.x, height * 0.5 - position.y * (height + 96.0));
        gl_Position = projectionMatrix * modelViewMatrix * vec4(point.x, -point.y, 0.0, 1.0);
      }`,
    fragmentShader: PAPER,
  });
  const geometry = new THREE.PlaneGeometry(548, 1);
  const paper = new THREE.Mesh(geometry, material);
  paper.frustumCulled = false;
  paper.position.z = index * 2;
  return {
    paper,
    update(f: number, lowest: boolean) {
      const pose = pagePose(f, index);
      paper.visible = pose.visible;
      height.value = pose.height;
      bottom.value = pose.bottom;
      spread.value = pose.spread;
      widening.value = pose.widening;
      backing.value = Number(lowest);
      return pose;
    },
    dispose() {
      geometry.dispose();
      material.dispose();
    },
  };
}
