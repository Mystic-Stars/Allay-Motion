import type { TemplateModule } from '@allay/template-sdk';
import { bool, createGui, fontOf, num, str } from '../../_lib/src/gui-kit';
import { refDurations, refFrameAt, timeAtRef } from '../../_lib/src/ref-track';
import { overlayWindows } from '../../_lib/src/timing';
import { badgeAt, CONFIRM, dialAt, route, SEG, selectionAt, STEPS } from './layout';

// 八枚原创像素徽记。外圈固定为八边形，少于八项时仍按角度均分。
const COLORS = ['#FFAA11', '#16DAFF', '#FF39DD', '#FF690B', '#46FF61', '#D528F0', '#16AFFF', '#FF1919'];
const ICONS = [
  '....2..../...121.../..11211../.1222221./222232222/.1222221./..11211../...121.../....2....',
  '..2...2../.212.212./..2.2.2../.1.222.1./212232212/.1.222.1./..2.2.2../.212.212./..2...2..',
  '........./..22...../.2112..2./..22122../...232.../..21122../.2..2112./.....22../.........',
  '....3..../..2.3.2../..2.3.2../2.2.3.2.2/212131212/.1223221./..12221../...121.../....1....',
  '....2..../...232.../..21312../.2113112./211131112/.2.131.2./..21312../...232.../....2....',
  '........./..22222../.2222222./.2222222./.2112112./.2112112./..22222../..2.2.2../.........',
  '.....2.../...2.22../.2.2222../.2223322./..2333222/..233332./.223332../..2222.../....2....',
  '....2..../..2.2.2../.12.2.21./..22122../2..222..2/.2112112./..22222../...121.../....2....',
];
const fragmentShader = `varying vec2 p;uniform float count,activeIndex,strength,confirmed,angle,pointer,flash,opening;uniform vec3 tint;
  void main(){
    float r=length(p);
    if(r<70.){
      if(pointer<=0.)discard;
      vec2 q=vec2(dot(p,vec2(cos(angle),-sin(angle))),dot(p,vec2(sin(angle),cos(angle))))/pointer;
      float d=max(11.5-length(q),min(length(q)-24.5,max(17.-q.y,q.y+abs(q.x)*1.34-36.)));
      if(d>10.)discard;
      gl_FragColor=d>0.?vec4(vec3(0.),.39*exp(-d*.23)):vec4(vec3(.019),.975);
    }else{
      float theta=atan(p.x,p.y);
      float arc=6.28318530718/count;
      float sector=floor(theta/arc+0.5);
      float radius=r*cos(mod(theta+0.39269908,0.78539816)-0.39269908);
      float gap=r*sin(arc*0.5-abs(theta-sector*arc))-1.6;
      float weight=abs(mod(sector,count)-activeIndex)<0.1?strength:0.;
      float reach=weight*flash*9.;
      float edge=min(gap,min(radius-84.-reach,169.+reach-radius));
      float delay=opening*max(0.,-sin(theta))*.78;
      edge=min(edge,radius-84.-delay*95.);
      if(edge< -14.)discard;
      vec3 base=vec3(.0014);
      vec3 fill=mix(tint*.126,vec3(.148),confirmed);
      vec3 line=mix(tint,vec3(.93),confirmed);
      vec3 face=mix(base,edge<3.4?line:fill,weight);
      gl_FragColor=edge<0.?vec4(vec3(0.),.41*exp(edge*.22)):vec4(face,.968);
    }
    #include <colorspace_fragment>
  }`;

const template: TemplateModule = {
  setup(ctx) {
    const { params, THREE, stage } = ctx;
    const d = refDurations(SEG);
    const win = overlayWindows(stage.fps, num(params.inDuration, d.inDuration), num(params.hold, d.hold), num(params.outDuration, d.outDuration));
    const path = route(num(params.count, 8), num(params.from, 4), num(params.to, 3));
    const fit = Math.min(3 * num(params.scale, 1), Math.min(stage.width, stage.height) / 356);
    const gui = createGui(ctx, 1);
    const activeIndex = { value: 0 }, strength = { value: 0 }, confirmed = { value: 0 }, angle = { value: 0 }, pointer = { value: 0 };
    const tint = new THREE.Color();
    const flash = { value: 0 }, opening = { value: 0 };
    const geometry = new THREE.PlaneGeometry(392, 392);
    const material = new THREE.ShaderMaterial({ fragmentShader, transparent: true, depthWrite: false,
      vertexShader: 'varying vec2 p;void main(){p=position.xy;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
      uniforms: { count: { value: path.count }, activeIndex, strength, confirmed, angle, pointer, flash, opening, tint: { value: tint } },
    });
    gui.put(new THREE.Mesh(geometry, material), 0, 0);
    const labels = bool(params.labels, false);
    const icons = Array.from({ length: path.count }, (_, i) => {
      const { x, y } = badgeAt(100, i, path.count, labels);
      const icon = gui.quads(94, null, 1);
      const color = COLORS[i]!;
      for (let row = -6; row <= 6; row++) {
        const w = (6.5 - Math.abs(row)) * 5;
        icon.rect(row + 6, -w, row * 5 - 2.5, 2 * w, 5);
        icon.color(row + 6, color, .13 + .09 * (1 - Math.abs(row) / 6));
      }
      const pixels = ICONS[i]!.split('/').join('');
      for (let j = 0; j < 81; j++) {
        const v = pixels[j];
        if (v === '.') continue;
        icon.rect(j + 13, (j % 9 - 4.5) * 5, (Math.floor(j / 9) - 4.5) * 5, 5, 5);
        icon.color(j + 13, v === '3' || (v === '2' && i !== 7 && (j + i * 3) % 7 === 0) ? '#FFFFFF' : v === '2' ? color : '#190824');
      }
      icon.commit();
      icon.object.position.set(x, -y, 1);
      const key = `name${i + 1}`;
      const name = str(params[key], '').trim();
      if (labels && name) {
        const text = ctx.text.create({ text: name, size: 1.36, align: 'center', font: { ...fontOf(params[key + 'Font'] ?? params.font), shadow: true } });
        text.object.scale.setScalar(Math.min(1, 66 / Math.max(1, text.width)));
        gui.put(text.object, x, y + 26, 2);
      }
      return icon;
    });
    const steps = STEPS.filter((f) => selectionAt(f, path).index !== selectionAt(f - 1, path).index);
    for (const f of [25, 91, ...steps, CONFIRM + 4, 294, 328]) {
      const move = f === 25 || f >= 294;
      const key = params[move ? 'moveSound' : 'sound'];
      if (typeof key === 'string') ctx.audio.cue(key, timeAtRef(f, win, SEG), { gain: num(params[move ? 'moveVolume' : 'volume'], 0.3) * (f === 328 ? 0.1 : 1) });
    }
    return {
      duration: win.duration, cutTime: null,
      update(t) {
        const f = refFrameAt(t, win, SEG);
        const pose = dialAt(f, path);
        const state = selectionAt(refFrameAt(Math.round(t * stage.fps) / stage.fps, win, SEG), path);
        gui.root.visible = pose.scale > 0 && Math.min(t, win.duration - t) * stage.fps > 0.5;
        gui.root.position.set(pose.x * fit, -pose.y * fit, 0);
        gui.root.scale.setScalar(fit * pose.scale);
        tint.set(COLORS[state.index]!);
        activeIndex.value = state.index;
        confirmed.value = Number(state.confirmed);
        strength.value = pose.strength;
        pointer.value = pose.pointer;
        angle.value = pose.angle;
        flash.value = pose.flash;
        opening.value = 1 - badgeAt(f, 6, path.count, labels).reveal;
        icons.forEach((icon, i) => {
          const badge = badgeAt(f, i, path.count, labels);
          const push = i === state.index ? pose.flash : 0;
          icon.object.position.set(badge.x * (1 + .069 * push), -badge.y * (1 + .069 * push), 1);
          icon.object.visible = badge.reveal > 0;
          icon.object.scale.setScalar((labels ? .68 : .96) * badge.reveal);
        });
      },
      dispose() { geometry.dispose(); material.dispose(); for (const icon of icons) icon.dispose(); },
    };
  },
};
export default template;
