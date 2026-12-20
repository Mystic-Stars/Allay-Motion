import type { TemplateModule } from '@allay/template-sdk';
import { fontOf, num, rgbOf, str } from '../../_lib/src/gui-kit';
import { refDurations, refFrameAt, timeAtRef } from '../../_lib/src/ref-track';
import { overlayWindows } from '../../_lib/src/timing';
import { makeLabel } from './label';
import { BOARD, hangingAt, SEG, suspension } from './layout';

const vertexShader = `
  varying vec2 p;
  void main() {
    p = position.xy;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
  }`;

// 立边是直角台阶，窄紫边向板内漫射。板外投影的横、纵覆盖率在角上相乘。
const fragmentShader = `
  varying vec2 p;
  uniform vec2 halfSize, labelCenter, glowSize;
  uniform vec3 paper;
  uniform sampler2D glow;
  void main() {
    vec2 q = abs(p) - halfSize;
    float edge = max(q.x, q.y);
    vec3 rgb;
    float opacity = 1.;
    if (edge > 0. || min(q.x,q.y) > -2.9) {
      vec2 w = 1. / (1. + exp((q - 1.05) / 7.3));
      opacity = w.x * w.y;
      rgb = vec3(23., 19., 57.);
    } else if (edge > -6.25) {
      float stripe = smoothstep(-6.25, -4.65, edge) * (1. - smoothstep(-3.25, -1.65, edge));
      rgb = mix(vec3(22., 5., 39.), vec3(46., 0., 144.), stripe);
      rgb += vec3(8., 4., 11.) * (1. - smoothstep(-6.25, -5., edge));
    } else {
      vec2 uv = (p - labelCenter) / glowSize * vec2(1., -1.) + .5;
      float light = texture2D(glow, uv).r;
      float rim = exp((edge + 5.55) / 12.);
      rgb = paper + vec3(0., 1., 20.) * rim + light * vec3(193., 172., 158.);
    }
    gl_FragColor = sRGBTransferEOTF(vec4(min(rgb / 255., vec3(1.)), opacity));
    #include <colorspace_fragment>
  }`;

// 交替的正面环、侧面环及后方淡蓝投影。相位从板顶算起，卷起时链节随板穿过画边。
const chainShader = `
  varying vec2 p;
  uniform float lengthPx, pitch;
  void main() {
    float cell = pitch / 6.;
    float x = p.x / cell;
    float y = mod((p.y + .5) * lengthPx / cell + 2., 6.);
    float ax = abs(x);
    float a = 1.;
    vec3 rgb;
    // 沿板顶往上依次是空心环的上半段、侧环、下一枚空心环。
    if (ax < .5 && y >= 3. && y < 6.) {
      rgb = y < 5. ? vec3(48., 59., 101.) : vec3(72., 86., 124.);
    } else if (ax < 1.5 && y < 4. && (ax >= .5 || y < 1.)) {
      rgb = ax < .5 ? vec3(82., 96., 138.) :
        (y >= 3. ? vec3(68., 80., 119.) : vec3(47., 59., 100.));
    } else {
      a = .29 * exp(-.092 * x * x);
      rgb = vec3(28., 51., 126.);
    }
    gl_FragColor = sRGBTransferEOTF(vec4(rgb / 255., a));
    #include <colorspace_fragment>
  }`;

const template: TemplateModule = {
  setup(ctx) {
    const { THREE, params, stage, scene } = ctx;
    const d = refDurations(SEG);
    const win = overlayWindows(stage.fps, num(params.inDuration, d.inDuration), num(params.hold, d.hold), num(params.outDuration, d.outDuration));
    const label = makeLabel(ctx, str(params.line, '').trim().replace(/[\r\n]/g, ' '), fontOf(params.font));
    const width = Math.max(160, 102.4 + label.width);
    const fit = Math.min(3 * num(params.scale, 1), stage.width * 0.8 / width);
    const root = new THREE.Group();
    const plate = new THREE.Group();
    root.scale.setScalar(fit);
    root.position.y = stage.height / 2;
    scene.add(root);
    root.add(plate);
    // 着色器在 sRGB 字节值上混色，最后统一转到线性空间。
    const back = Number.parseInt(rgbOf(params.back, '#1C0820').slice(1), 16);
    const color = new THREE.Vector3(back >> 16, (back >> 8) & 255, back & 255);
    const geometry = new THREE.PlaneGeometry(width + 96, BOARD.height + 96);
    const material = new THREE.ShaderMaterial({
      vertexShader, fragmentShader, transparent: true, depthWrite: false,
      uniforms: {
        halfSize: { value: new THREE.Vector2(width / 2, BOARD.height / 2) },
        paper: { value: color },
        glow: { value: label.glow },
        glowSize: { value: label.glowSize },
        labelCenter: { value: label.center },
      },
    });
    plate.add(new THREE.Mesh(geometry, material), label.group);
    const link = new THREE.PlaneGeometry(72, 1);
    const chains = [-1, 1].map((side) => {
      const lengthPx = { value: 1 };
      const ink = new THREE.ShaderMaterial({
        vertexShader, fragmentShader: chainShader, transparent: true, depthWrite: false,
        uniforms: { lengthPx, pitch: { value: BOARD.pitch } },
      });
      const chain = new THREE.Mesh(link, ink);
      chain.renderOrder = -1;
      root.add(chain);
      return { chain, ink, side, lengthPx };
    });
    if (typeof params.sound === 'string') {
      for (const f of [27, 612]) ctx.audio.cue(params.sound, timeAtRef(f, win, SEG), { gain: num(params.volume, 0.3) });
    }
    return {
      duration: win.duration, cutTime: null,
      update(t) {
        const f = refFrameAt(t, win, SEG);
        const pose = hangingAt(f, num(params.rope, 56), num(params.swing, 0));
        root.visible = pose.visible && Math.min(t, win.duration - t) * stage.fps > 0.5;
        plate.position.set(pose.x, -pose.top - BOARD.height / 2 * pose.scale, 0);
        plate.scale.setScalar(pose.scale);
        label.center.y = -0.56 - pose.labelOffset;
        label.group.position.set(label.center.x, label.center.y, 2);
        for (const { chain, side, lengthPx } of chains) {
          const { dx, dy, x, y } = suspension(pose, width, side);
          chain.visible = dy > 0;
          const span = Math.hypot(dx, dy);
          lengthPx.value = span / pose.scale;
          chain.position.set(x, y, -1);
          chain.scale.set(pose.scale, span, 1);
          chain.rotation.z = Math.atan2(dx, dy);
        }
      },
      dispose() {
        label.dispose();
        geometry.dispose();
        material.dispose();
        link.dispose();
        for (const { ink } of chains) ink.dispose();
      },
    };
  },
};
export default template;
