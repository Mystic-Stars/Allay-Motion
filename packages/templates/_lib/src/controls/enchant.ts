import type { SetupContext } from '@allay/template-sdk';
import { bool, fontOf, num, rgbOf, str } from '../gui-kit';
import { lerpKeys, refDurations, refFrameAt, timeAtRef, type RefSegments } from '../ref-track';
import { overlayWindows } from '../timing';
import { glowSprite, glowTexture } from '../dungeons/glow';

interface Track {
  seg: RefSegments;
  sounds: number[];
  level: string | null;
  pose(f: number): { x: number; y: number; width: number; right: number; open: boolean; pulse: number; jitter: number };
}

// 提示框贴在物品后面，文字靠右边缘定位。展开时只显示已经露出物品的部分。
export async function enchant(ctx: SetupContext, track: Track) {
  const { THREE, stage, params } = ctx;
  const signal = track.level === null;
  const glint = bool(params.glint, true);
  const d = refDurations(track.seg);
  const win = overlayWindows(stage.fps, num(params.inDuration, d.inDuration), num(params.hold, d.hold), num(params.outDuration, d.outDuration));
  const root = new THREE.Group();
  root.scale.setScalar(Math.min(3 * num(params.scale, 1), stage.width * 0.9 / (signal ? 420 : 310)));
  ctx.scene.add(root);
  const handle = await ctx.resources.item(str(params.item, 'minecraft:enchanted_book'));
  const item = handle.single({ view: 'gui', glint });
  root.add(item);
  const glow = glint ? glowTexture(ctx) : null;
  const halo = glow ? glowSprite(ctx, glow, '#E03CFF', 280) : null;
  if (halo) root.add(halo.mesh);
  const light = glow ? glowSprite(ctx, glow, '#BE42FF', 155) : null;
  if (light) root.add(light.mesh);
  const effect = str(params.effect, '').trim();
  function mask(text: string, font: string, maxWidth: number, size: number) {
    const bitmap = ctx.text.rasterize({ text: text || ' ', size, font: fontOf(params[font]), cells: 2 });
    const w = Math.max(1, bitmap.width), h = Math.max(1, bitmap.height);
    const ink = new THREE.DataTexture(text ? bitmap.data.map((a) => a * 255) : new Uint8Array(w * h), w, h, THREE.RedFormat);
    ink.needsUpdate = true;
    const k = Math.min(size / 2, maxWidth / w);
    return { ink, size: new THREE.Vector2(w * k, h * k) };
  }
  const top = mask(signal ? effect : str(params.title, '').trim(), signal ? 'font' : 'titleFont', signal ? 226 : 146, signal ? 5.6 : 1.86);
  const sub = mask(signal ? '' : `${effect} ${track.level}`.trim(), 'font', 146, 1.77);
  const right = { value: 0 }, offset = { value: 0 }, time = { value: 0 };
  const geometry = new THREE.PlaneGeometry(416, 176);
  const material = new THREE.ShaderMaterial({
    uniforms: {
      topInk: { value: top.ink }, subInk: { value: sub.ink }, topSize: { value: top.size }, subSize: { value: sub.size },
      band: { value: new THREE.Color(rgbOf(params.band, '#A58BB6')) }, width: right, jitter: offset, frame: time,
      seedBase: { value: Array.from(effect).reduce((seed, c) => (seed * 31 + c.charCodeAt(0)) % 997, 0) },
      signal: { value: Number(signal) }, runes: { value: Number(signal && glint && effect.length > 0) },
    }, transparent: true, depthWrite: false,
    vertexShader: `varying vec2 q;void main(){q=position.xy+vec2(160.,0.);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader: `varying vec2 q;uniform sampler2D topInk,subInk;uniform vec2 topSize,subSize;
      uniform float width,jitter,frame,signal,runes,seedBase;uniform vec3 band;
      float maskAt(sampler2D ink,vec2 size,vec2 pos){
        vec2 uv=vec2(pos.x/size.x,0.5-pos.y/size.y);
        if(min(uv.x,uv.y)<0.||max(uv.x,uv.y)>=1.)return 0.;return texture2D(ink,uv).r;
      }
      float glyph(vec2 v){
        if(runes<0.5)return maskAt(topInk,topSize,v-vec2((226.-topSize.x)*0.5,0.));
        vec2 cell=floor((v+vec2(0.,22.))/5.5);
        if(cell.x<0.||cell.x>=41.||cell.y<0.||cell.y>=8.||mod(cell.x,7.)>=6.)return 0.;
        float seed=seedBase+floor((frame+0.00001)/4.)*11.+floor(cell.x/7.)*29.;
        vec2 c=vec2(mod(cell.x,7.),cell.y);
        float line=mod(seed,5.)+1.;float stem=step(abs(c.x-line),0.1)*step(1.,c.y)*step(c.y,6.);
        float crossbar=step(abs(c.y-mod(seed*3.,6.)-1.),0.1)*step(c.x,4.);
        return max(stem,max(crossbar,step(0.94,fract(sin(dot(c,vec2(19.3,78.1))+seed)*823.6))));
      }
      void main(){
        float dist=max(max(-q.x,q.x-width),abs(q.y)-mix(31.,42.,signal));
        if(dist>0.){if(signal<0.5||q.x<0.)discard;gl_FragColor=vec4(0.025,0.,0.04,0.67*exp(-dist/12.));return;}
        vec3 color=dist>-2.?vec3(0.006,0.,0.014):dist>-4.?vec3(0.075,0.003,0.18):vec3(0.005,0.,0.022);
        if(signal>0.5){
          vec2 v=q-vec2(width-242.,0.);if(q.y>6.&&q.y<14.)v.x+=jitter;if(q.y<0.&&q.y>-6.)v.x-=jitter;
          float bloom=0.;for(int i=-2;i<=2;i++)for(int j=-2;j<=2;j++)bloom+=glyph(v+vec2(float(i),float(j))*4.);
          color+=vec3(0.71,0.035,0.76)*(glyph(v)+bloom*0.05)*(1.1-0.005*frame);
        }else{
          float start=width-160.;
          if(frame<31.99999)start=width;
          color=mix(color,vec3(1.,1.,0.015),maskAt(topInk,topSize,q-vec2(start,10.)));
          color=mix(color,band,maskAt(subInk,subSize,q-vec2(start,-10.)));
        }
        gl_FragColor=vec4(color,1.);
        #include <colorspace_fragment>
      }`,
  });
  const panel = new THREE.Mesh(geometry, material);
  root.add(panel);
  for (const [i, f] of track.sounds.entries()) {
    const move = !i || i === track.sounds.length - 1;
    const key = params[move ? 'moveSound' : 'sound'];
    if (typeof key === 'string') ctx.audio.cue(key, timeAtRef(f, win, track.seg), { gain: num(params[move ? 'moveVolume' : 'volume'], 0.3) });
  }
  return {
    duration: win.duration, cutTime: null,
    update(t: number) {
      const f = refFrameAt(t, win, track.seg);
      const p = track.pose(f);
      const k = p.width / (signal ? 142 : 100);
      time.value = refFrameAt(Math.round(t * stage.fps) / stage.fps, win, track.seg);
      const state = track.pose(time.value);
      root.visible = k > 0 && state.width > 0 && Math.min(t, win.duration - t) * stage.fps > 0.5;
      const x = p.x - 320, y = 180 - p.y;
      item.position.set(x, y, 4);
      item.scale.setScalar(p.width);
      panel.visible = state.open;
      // 顶点着色器中 q.x = 0 位于平面中心左侧 160 个单位，对齐书本中心。
      panel.position.set(x + 160 * k, y, -2);
      panel.scale.setScalar(k);
      right.value = (p.right - p.x) / Math.max(0.001, k);
      offset.value = p.jitter;
      halo?.mesh.position.set(x, y, -3);
      halo?.setSize(p.width * 2.45);
      halo?.setOpacity(signal ? 0.15 + p.pulse * 0.38 : 0);
      light?.mesh.position.set(x, y, 16);
      light?.setSize(p.width * 1.48);
      light?.setOpacity(signal ? p.pulse * 0.72 : 0.36 * lerpKeys([[0, 0], [14, 0.55], [31, 1], [42, 0.7], [60, 0.1], [80, 0]], f));
    },
    dispose() { glow?.dispose(); top.ink.dispose(); sub.ink.dispose(); geometry.dispose(); material.dispose(); },
  };
}
