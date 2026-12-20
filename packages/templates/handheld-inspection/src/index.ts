import type { TemplateModule } from '@allay/template-sdk';
import { showcase } from '../../_lib/src/showcase';
import { fontOf, num, skinOf, str } from '../../_lib/src/gui-kit';
import { clipGlyph } from '../../_lib/src/clip-glyph';
import { CUES, letterScale, pose, SEG, weaponPose } from './layout';
import { apertureGeometry, apertureStage } from './aperture';
import { leader, lighting, studio } from './studio';

const template: TemplateModule = {
  async setup(ctx) {
    const { params, stage, THREE } = ctx;
    const scene = showcase(ctx, SEG);
    const { group, root, fit } = scene;
    CUES.forEach((at, i) => scene.cue(at, i ? `sound${i+1}` : 'sound'));
    const size = { value: new THREE.Vector2(stage.width/fit, stage.height/fit) };
    const f = { value: 0 }, horizon = { value: 0 };
    const foot = { value: new THREE.Vector2() };
    const color = new THREE.Color(str(params.grid, '#FF1614'));
    const red = { value: new THREE.Vector3(color.r**.455,color.g**.455,color.b**.455) };
    const wall = scene.backdrop(studio, { size, foot, f, horizon, red });
    wall.renderOrder = -50;
    const cutout = scene.keep(new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: true }));
    const masks = [9, 13, 265, 270, 275, 280, 285, 290].map(phase => {
      const geo = scene.keep(apertureGeometry(ctx, phase, size.value.x, size.value.y));
      const mesh = new THREE.Mesh(geo, cutout);
      mesh.position.z = 1800 / fit;
      mesh.renderOrder = -500;
      root.add(mesh);
      return { phase, mesh };
    });
    const lineX = { value: 574 }, ring = { value: 0 }, offset = { value: 0 };
    const ribbon = scene.plane(group(132,29),260,104,175,leader,{lineX,ring,offset});
    const skin = skinOf(params.skin);
    const player = await ctx.resources.player(skin);
    const unit = { value: 1 };
    const finish = ctx.post(lighting, {
      size, f, foot, unit,
      warmth: { value: num(params.lighting, 1) * (typeof skin === 'object' && skin?.source === 'user' ? .24 : 1) },
      tintFork: { value: params.held === 'minecraft:trident' },
    });
    const body = group(0,0);
    body.rotation.x = .16;
    body.add(player.object);
    // 以左肩为支点，手掌和握把随手臂一起转。比例为每格 16 像素再乘人物缩放。
    const shoulder = group(5,-22,0,body);
    const grip = group(1,9,3,shoulder);
    const weapon = group(0,0,0,grip);
    const handle = await ctx.resources.item(str(params.held,'minecraft:trident'),{optional:true});
    if (handle) {
      const model = handle.single({ view: 'model' });
      model.scale.setScalar(22.9);
      model.rotation.z = -Math.PI / 4;
      weapon.add(model);
    }
    const name = str(params.name,'').trim();
    const tag = group(0,0,140);
    const label = ctx.text.create({ text: name || ' ', size: 1.65, color: '#FFF4E8', align:'center', font:fontOf(params.font) });
    tag.add(label.object);
    label.object.scale.x = Math.min(1.15,106/Math.max(1,label.width));
    const alpha = {value:0};
    scene.plane(tag,Math.min(116,label.width*1.15+11),19,-1,
      'uniform float alpha;void main(){gl_FragColor=vec4(0.,0.,0.,.31*alpha);}',{alpha});
    const gold = str(params.gold,'#FFCE30');
    const letters = ['title','subtitle'].flatMap((key,row) => {
      const chars = Array.from(str(params[key],'').trim());
      const spans = row ? [28,28,31,26] : [12,25,25,31];
      let x = 434.5;
      return chars.map((text,i) => {
        const glyph = scene.keep(clipGlyph(ctx,{ text, size:2, font:fontOf(params.titleFont), top:'#FFF37C', bottom:gold,
          thicken:4, thickenY:2, cells:2, bevel:true, wideEdge:true, edgeLight:.83, shadow:{color:'#966114',offset:1.35} }));
        const w = chars.length === 4 ? spans[i]! : 110/chars.length;
        const holder = group(x+w/2-320, row ? -21 : -55,145);
        holder.add(glyph.object);
        glyph.object.scale.set((w-2)/Math.max(1,glyph.width),34/Math.max(1,glyph.height),1);
        x+=w;
        return { holder, row, i, count: chars.length };
      });
    });
    const rad = Math.PI/180;
    const lift = num(params.liftAngle,32);
    return {
      duration:scene.duration, cutTime:null,
      update(t) {
        const s = scene.sample(t);
        const p = pose(s.f,lift);
        root.visible = s.visible && p.show;
        finish.enabled = root.visible;
        const phase = apertureStage(s.f);
        for (const { phase: step, mesh } of masks) mesh.visible = step === phase;
        f.value = p.f;
        horizon.value = p.horizon;
        foot.value.set(p.x,p.y-2);
        body.position.set(p.x-320,180-p.y,0);
        unit.value = p.height / 32;
        body.scale.setScalar(unit.value);
        player.object.scale.setScalar(16/.9375);
        body.rotation.y = -p.turn*rad;
        // 快速转身时叉尖还在身前，转向镜头时再将长柄推到画面左侧。
        const gripPose = weaponPose(p.f);
        weapon.position.set(gripPose.x, gripPose.y, 0);
        weapon.rotation.set(.04, .13, gripPose.angle + Math.PI / 4);
        weapon.scale.set(gripPose.length, gripPose.length * .76, gripPose.length);
        const sway = 1.2*Math.sin(p.f*.037);
        player.setPose({headYaw:p.head-p.turn, headPitch:-1+sway,
          parts:{head:{z:-6+3*Math.sin(p.f*.019)},rightLeg:{x:-p.stride*.72,z:3},leftLeg:{x:p.stride*1.53,z:-2},
            rightArm:{x:-23,y:6,z:12},leftArm:{x:4-p.wrist,y:0,z:10}}});
        shoulder.rotation.set((4-p.wrist)*rad,0,-10*rad,'ZYX');
        grip.rotation.set(17*rad,0,10*rad);
        tag.visible = !!name && p.name > 0;
        tag.position.set(p.x-310,180-(p.y-p.height-14+p.tagY),140);
        tag.rotation.z = .027+.037*Math.cos(p.f*.015-.4);
        alpha.value=p.name;
        label.setOpacity(p.name ** 2);
        lineX.value=p.lineX;
        ring.value=p.ring;
        offset.value=p.offset;
        ribbon.visible=p.line>0;
        for(const {holder,i,row,count} of letters){
          const scale = letterScale(p.f, i, count);
          holder.visible=scale>0;
          holder.scale.setScalar(scale);
          holder.position.y=(row?19:53)-p.offset-15*(1-scale);
        }
      },
      dispose:scene.dispose,
    };
  },
};
export default template;
