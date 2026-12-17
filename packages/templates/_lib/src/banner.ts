import type { SetupContext, TemplateInstance } from '@allay/template-sdk';
import { bannerCloth } from './banner-cloth';
import { bannerAt, BANNER_SEG, scoreAt } from './banner-track';
import { BLOCK_DIGIT } from './block-digit';
import { digitSlots, frameTime } from './digit-slots';
import { fontOf, num, rgbOf, str } from './gui-kit';
import { refFrameAt, timeAtRef } from './ref-track';
import { overlayWindows } from './timing';

// 燕尾旗的粗字自绘，每位的字宽单独计算，窄 1 不占整格。
function blockScore(ctx: SetupContext) {
  const { THREE } = ctx;
  const score = { value: 0 };
  const alpha = { value: 0 };
  const geometry = new THREE.PlaneGeometry(200, 82);
  const material = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, uniforms: { score, alpha },
    vertexShader: `varying vec2 p;
      void main(){ p = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: `varying vec2 p;
      uniform float score, alpha;
      ${BLOCK_DIGIT}
      void main(){
        float count = score >= 100.0 ? 3.0 : score >= 10.0 ? 2.0 : 1.0;
        float left = 0.0;
        for(int i=0; i<3; i++) {
          float k = float(i);
          float n = mod(floor(score/pow(10.0,k)),10.0);
          if(k < count) left -= n == 1.0 ? 18.0 : 32.0;
        }
        bool on = false;
        for(int i=0; i<3; i++) {
          float k = float(i);
          if(k >= count) break;
          float n = mod(floor(score/pow(10.0,count-1.0-k)),10.0);
          float width = n == 1.0 ? 36.0 : 64.0;
          float x = (p.x-left-width/2.0) * (n == 1.0 ? 1.55 : 1.16);
          if(n == 1.0) x += 9.0;
          if(p.x >= left && p.x < left+width && digit(vec2(x,p.y*1.35),n)) on = true;
          left += width;
        }
        if(!on) discard;
        gl_FragColor=vec4(1.0,1.0,1.0,alpha);
      }`,
  });
  return {
    group: new THREE.Mesh(geometry, material),
    show(text: string, opacity: number) {
      score.value = Number(text);
      alpha.value = opacity;
    },
    dispose() {
      geometry.dispose();
      material.dispose();
    },
  };
}

export async function banner(ctx: SetupContext, hall: boolean): Promise<TemplateInstance> {
  const { THREE, params, stage, scene } = ctx;
  const start = num(params.start, hall ? 100 : 0);
  const end = num(params.end, hall ? 0 : 100);
  const win = overlayWindows(stage.fps, num(params.inDuration, 71 / 60), num(params.hold, 142 / 60), num(params.outDuration, 39 / 60));
  const root = new THREE.Group();
  const name = str(hall ? params.realm : params.title, '');
  const color = hall ? rgbOf(params.banner, '#A40095') : rgbOf(params.cloth, '#6BC941');
  const cloth = bannerCloth(ctx, hall, color, name.length > 0);
  const digits = hall && params.blockDigits !== false ? blockScore(ctx) : digitSlots(ctx, fontOf(params.digitFont), 12, String(Math.max(start, end)).length, '#FFFFFF', '#262626', 0.25);
  const label = name ? ctx.text.create({ text: name, font: fontOf(params.font), size: 2.8, align: 'center', color: '#FFFFFF' }) : null;
  const width = hall ? 182 : 234;
  if ('height' in digits) digits.group.scale.set(Math.min(hall ? 0.77 : 0.96, width / digits.width), (hall ? 78 : 84) / digits.height, 1);
  if (label) {
    label.object.scale.setScalar(Math.min(1, 118 / Math.max(1, label.width), 70 / Math.max(1, label.height)));
    root.add(label.object);
  }
  root.add(digits.group);
  root.add(cloth.object);
  const fit = Math.min(num(params.scale, 1) * 2, stage.width / 275, stage.height / 490);
  root.scale.setScalar(fit);
  root.position.x = (hall ? -6 : -4) * fit;
  scene.add(root);
  if (typeof params.sound === 'string') {
    const beats = [4, 14, 81, 85, 88, 91, 95, 98, 102, 105, 109, 112, 116, 119, 123, 126, 130, 133, 136, 140, 143, 147, 150, 154, 232];
    let last = start;
    for (const f of beats) {
      const next = scoreAt(f, start, end);
      const tick = f >= 81 && f <= 154;
      if (!tick || last !== next) ctx.audio.cue(params.sound, timeAtRef(f, win, BANNER_SEG), { gain: num(params.volume, 0.25) * (tick ? 0.45 : 1) });
      last = next;
    }
  }
  return {
    duration: win.duration,
    cutTime: null,
    update(t: number) {
      const pose = bannerAt(refFrameAt(t, win, BANNER_SEG));
      root.visible = pose.visible;
      if (!root.visible) return;
      cloth.update(pose);
      digits.group.position.set(hall ? 0 : 3, 270 - pose.rod + (hall ? 73 : 77), 0);
      const f = refFrameAt(frameTime(t, stage.fps), win, BANNER_SEG);
      digits.show(String(scoreAt(f, start, end)), pose.alpha, () => 1);
      if (label) {
        label.object.position.set(0, 270 - pose.rod - 115, 3);
        label.setOpacity(Math.max(0, Math.min(1, (pose.fold - pose.rod - 206) / 44)));
      }
    },
    dispose() {
      digits.dispose();
      cloth.dispose();
    },
  };
}
