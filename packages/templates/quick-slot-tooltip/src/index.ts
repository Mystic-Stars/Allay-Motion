import type { TemplateModule } from '@allay/template-sdk';
import { armorOf, armorTextureId, buildArmor } from '../../_lib/src/controls/armor';
import { bool, createGui, fontOf, num, str } from '../../_lib/src/gui-kit';
import { refDurations, refFrameAt, timeAtRef } from '../../_lib/src/ref-track';
import { overlayWindows } from '../../_lib/src/timing';
import { dock, FIT, pieceAt, SEG, trayAt } from './layout';

const fragmentShader = `varying vec2 p;
  uniform float alpha, singleMode, selected, titleX, titleWidth;
  float box(vec2 v,vec2 halfSize){vec2 d=abs(v)-halfSize;return max(max(d.x,d.y),d.x+d.y+5.);}
  void main(){
    float cell=mix(71.,40.,singleMode), h=mix(51.,31.,singleMode);
    vec2 t=p-vec2(titleX,h+6.);
    float a=box(t,vec2(titleWidth,16.)), b=box(p,vec2(mix(156.5,188.,singleMode),h));
    vec3 c=vec3(0.);
    float opacity=alpha;
    if(min(a,b)>0.)opacity*=0.54*exp(-min(a,b)/4.);
    else if(a<=0.){
      if(a<-3.)c=vec3(t.y < -10.?.16:t.y>10.?.79:.48,0.,0.);
    }else if(b<-3.){
      float bevel=min(mix(156.5,188.,singleMode)-abs(p.x),h-abs(p.y));
      float red=bevel<8.?(p.y>0.?.76:.12):.495;
      if(abs(p.x)>mix(143.,177.,singleMode)&&bevel<11.)red=p.x<0.?.64:.33;
      c=vec3(red,0.,0.);
      float cx=cell*(floor(p.x/cell+0.5*singleMode)+0.5-0.5*singleMode);
      float d=max(abs(p.x-cx),abs(p.y))-cell*0.5;
      if(d<0.&&abs(cx)<mix(130.,180.,singleMode))c=vec3(d< -4.?0.205:p.y>p.x-cx?0.032:0.95,0.,0.);
      if(singleMode>0.5&&abs(cx-selected)<1.&&abs(d+2.)<2.)c=vec3(1.,0.82,0.36);
    }
    gl_FragColor=vec4(c,opacity);
    #include <colorspace_fragment>
  }`;

const template: TemplateModule = {
  async setup(ctx) {
    const { THREE, params, stage, scene } = ctx;
    const d = refDurations(SEG);
    const win = overlayWindows(stage.fps, num(params.inDuration, d.inDuration), num(params.hold, d.hold), num(params.outDuration, d.outDuration));
    const set = bool(params.set, true);
    const slot = dock(num(params.slot, 3), params.side === 'right');
    const gui = createGui(ctx, 1);
    const fit = Math.min(3 * num(params.scale, 1), stage.width * 0.94 / (set ? 441 : 530), stage.height / 240);
    const titleX = set ? -4 : slot.captionX;
    const text = str(params.caption, '').trim();
    const caption = ctx.text.create({ text: text || ' ', font: { ...fontOf(params.font), bold: true }, color: '#380000', size: 1.85, align: 'center' });
    caption.object.scale.setScalar(Math.min(1, 164 / Math.max(1, caption.width)));
    gui.put(caption.object, titleX, set ? -57 : -37, 1);
    const geometry = new THREE.PlaneGeometry(420, 198);
    const alpha = { value: 1 };
    const material = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: {
      alpha, singleMode: { value: Number(!set) }, selected: { value: slot.x }, titleX: { value: titleX }, titleWidth: { value: text ? 92 : -1 },
    }, vertexShader: 'varying vec2 p;void main(){p=position.xy;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}', fragmentShader });
    gui.put(new THREE.Mesh(geometry, material), 0, 0, -40);
    scene.add(new THREE.AmbientLight(0xe5eaff, 1.35));
    const key = new THREE.PointLight(0xe7efff, 1.85, 0, 0);
    key.position.set(-300, 680, 850);
    scene.add(key);
    const own: { dispose(): void }[] = [];
    const inks = new Set<{ opacity: number }>();
    const keys = set ? ['head', 'chest', 'legs', 'feet'] : ['item'];
    const pieces = await Promise.all(keys.map(async (name, i) => {
      const id = str(params[name], '').trim();
      const group = new THREE.Group();
      gui.put(group, set ? (i - 1.5) * 71 : slot.x, 0, 24);
      if (!id) return group;
      const armor = armorOf(id);
      const texture = armor && await ctx.resources.texture(armorTextureId(armor.slot, armor.material), { optional: true });
      if (armor && texture) {
        const model = buildArmor(ctx, armor.slot, texture, armor.material === 'leather' ? '#A06540' : null, own);
        const unit = { head: 4.72, chest: 3.05, legs: 3.18, feet: 3.42 }[armor.slot];
        const shape = FIT[armor.slot];
        const lift = armor.slot === 'legs' ? 2.2 : armor.slot === 'feet' ? 3 : 0;
        model.scale.set(unit * shape.width, unit * shape.height, unit);
        model.position.set(shape.x, lift * unit * shape.height + shape.y, 0);
        model.rotation.set(.17, shape.yaw, 0);
        group.add(model);
      } else {
        const model = (await ctx.resources.item(id)).single({ view: 'gui' });
        model.scale.setScalar(52);
        group.add(model);
      }
      group.traverse((node) => {
        if (!(node instanceof THREE.Mesh)) return;
        for (const ink of Array.isArray(node.material) ? node.material : [node.material]) {
          ink.transparent = true;
          inks.add(ink);
        }
      });
      return group;
    }));
    if (typeof params.sound === 'string') ctx.audio.cue(params.sound, timeAtRef(18, win, SEG), { gain: num(params.volume, 0.3) });
    return {
      duration: win.duration, cutTime: null,
      update(t) {
        const f = refFrameAt(t, win, SEG);
        const pose = trayAt(f);
        gui.root.visible = f < 205.5 && pose.alpha > 0 && pose.scale > 0 && Math.min(t, win.duration - t) * stage.fps > 0.5;
        gui.root.scale.setScalar(fit * pose.scale);
        gui.root.position.y = set ? 0 : -stage.height / 2 + 60 * fit;
        alpha.value = pose.alpha;
        caption.setOpacity(pose.alpha);
        for (const ink of inks) ink.opacity = pose.alpha;
        pieces.forEach((piece, i) => {
          const k = pieceAt(f, i);
          piece.visible = k > 0;
          piece.scale.setScalar(k * (set ? 1 : 0.52));
        });
      },
      dispose() { geometry.dispose(); material.dispose(); for (const entry of own) entry.dispose(); },
    };
  },
};
export default template;
