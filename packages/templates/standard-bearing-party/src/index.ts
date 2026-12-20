import type { TemplateModule } from '@allay/template-sdk';
import { romanLine } from '../../_lib/src/capitals';
import { fontOf, num, rgbOf, skinOf, str } from '../../_lib/src/gui-kit';
import { showcase } from '../../_lib/src/showcase';
import { arrival, CUES, formation, helmetY, plumes, SEG, smoke } from './layout';
import { featherPost, mask, roster, waiting } from './scenery';

const template: TemplateModule = {
  async setup(ctx) {
    const { params, THREE, stage } = ctx;
    const s = showcase(ctx,SEG);
    CUES.forEach((at,i)=>s.cue(at,i ? `sound${i+1}` : 'sound'));
    const seats = formation(num(params.count,5),num(params.leader,1));
    const enter = {value:0}, leave = {value:0}, frame = {value:0};
    const helmets = new Float32Array(6);
    const uniforms = {
      helmets: { value: helmets }, armor: { value: params.armor === false ? 0 : 1 },
      pitch:{value:seats[0]!.width+10},count:{value:seats.length},frame,
      glow:{value:new THREE.Color(rgbOf(params.glow,'#EC9063'))},
    };
    const plume = { value: new THREE.Vector4() }, closing = { value: 0 };
    const wipe = {
      size: { value: new THREE.Vector2(stage.width / s.fit, stage.height / s.fit) }, enter, leave,
      plume, closing,
    };
    const solid = params.solidBackdrop === true;
    const base = { value: new THREE.Color(rgbOf(params.backdropColor, '#100D0F')) };
    const cut = s.backdrop(mask, { ...wipe, base, feather: { value: 0 } }, true);
    if (cut.material instanceof THREE.ShaderMaterial) cut.material.colorWrite = solid;
    // 实底在烟沿盖回底色。透明底须在所有图层合成后统一衰减，避免各层重复混合。
    const feather = solid ? null : ctx.post(featherPost, wipe);
    if (solid) {
      const soft = s.backdrop(mask, { ...wipe, base, feather: { value: 1 } });
      soft.renderOrder = 200;
      if (soft.material instanceof THREE.ShaderMaterial) soft.material.depthTest = false;
    }
    const actors = s.keep(ctx.compositions.create({ width: 640 * s.fit, height: 360 * s.fit }));
    actors.object.scale.setScalar(1 / s.fit);
    actors.object.renderOrder = 0;
    s.root.add(actors.object);
    const cast = s.group(0, 0, 0, actors.scene);
    cast.scale.setScalar(s.fit);
    // 只对盔甲层做冷调，不让底色和文字一起偏蓝。关掉盔甲时保留皮肤原色。
    if (params.armor !== false) actors.setEffects({ hue: 22, saturation: -.17, brightness: -.006 });
    s.plane(s.root,640,360,-160,roster,{...uniforms,front:{value:0}}).renderOrder=-100;
    s.plane(s.root,640,360,190,roster,{...uniforms,front:{value:1}}).renderOrder=20;
    const ink = rgbOf(params.ink,'#FFF5E8');
    function label(key: string, x: number, y: number, width: number, height: number, opacity=1) {
      const {line,holder} = s.label(s.root,key,x-320,y-180,2*Math.ceil(s.fit),width,ink,'center',str(params[key],''),'font');
      holder.position.z=210;
      line.object.traverse(o=>{o.renderOrder=30;});
      const scale=height/Math.max(1,line.height);
      line.object.scale.set(Math.min(scale*1.2,width/Math.max(1,line.width)),scale,1);
      line.setOpacity(opacity);
      return {line,holder};
    }
    const font = fontOf(params.font);
    const useSerif = font.family === 'embedded:sans' && !font.bold && !font.italic && !font.underline &&
      !font.strikethrough && !font.shadow && !font.outline;
    const heading = useSerif ? romanLine(ctx, str(params.party, ''), 19, 74, ink) : null;
    if (heading) {
      s.keep(heading);
      heading.object.position.set(0, 158, 210);
      heading.object.renderOrder = 30;
      s.root.add(heading.object);
    } else label('party', 320, 22, 76, 23);
    label('subtitle',320,39,51,5.5,.84);
    label('navLeft',93,17,145,5.5,.11);
    label('navRight',557,17,124,5.5,.045);
    label('caption',320,326,215,6,.43);
    label('caption2',320,336,185,6,.43);
    async function buildMember(seat: (typeof seats)[number]) {
      const i=seat.index, skin=params[`skin${i+1}`];
      const player=await ctx.resources.player(skinOf(skin),
        {optional:true,armor:params.armor===false ? {} : {head:'diamond',chest:'diamond',legs:'diamond',feet:'diamond'}});
      const figure=s.group(seat.x-320,0,seat.z,cast);
      const unit = seat.leader ? 7.92 : 7.8;
      // 头盔比人物本体向上多一格，俯仰还会把前角抬高约 .17 格。
      const baseY = 180 - helmetY(i) - 33.17 * unit;
      // 肩甲稍宽于本栏，越界的部分由前景裁掉，六人时也不进入邻栏。
      figure.scale.x = (seat.width+8)/144;
      if (player) {
        player.object.scale.setScalar(unit*16/.9375);
        player.setPose({bodyYaw:[12,-9,13,-18,18,-12][i]!,headPitch:-2,parts:{rightArm:{x:i===1?-16:0}}});
        figure.add(player.object);
        if (i===1 && str(params.charm,'')) {
          const handle=await ctx.resources.item(str(params.charm,''),{optional:true});
          if (handle) {
            const item=handle.single({view:'model'});
            // 五人站定时第二席手持物中心约在 (164, 213)，换队长仍随同一席升起。
            item.position.set(-54, 180 - 213 - baseY, 37);
            item.rotation.set(.17,-.89,.12);
            item.scale.setScalar(40);
            figure.add(item);
          }
        }
      }
      const name=label(`name${i+1}`,seat.x,84,seat.width-12,seat.leader?13.2:10.6);
      const role=label(`role${i+1}`,seat.x,284,seat.width-10,11.6);
      const angle={value:0},fade={value:0};
      const plus=s.plane(s.group(seat.x-320,5),50,50,200,waiting,{angle,fade});
      plus.renderOrder=25;
      return {seat,figure,name,role,angle,fade,plus,baseY};
    }
    const members: Awaited<ReturnType<typeof buildMember>>[] = [];
    for (const seat of seats) members.push(await buildMember(seat));
    return {
      duration:s.duration,cutTime:null,
      update(t) {
        const {f,visible}=s.sample(t);
        const p=smoke(f);
        const edge=plumes(f);
        plume.value.set(edge.bottom, edge.left, edge.right, edge.fill);
        closing.value = edge.closing ? 1 : 0;
        s.root.visible=visible;
        if (feather) feather.enabled = visible && (edge.closing || edge.fill < 1);
        enter.value=p.enter; leave.value=p.leave; frame.value=f;
        for (const m of members) {
          const a=arrival(f,m.seat.delay);
          helmets[m.seat.index] = a.show ? helmetY(m.seat.index) + a.dy : 500;
          m.figure.visible=a.show;
          m.figure.position.y = m.baseY - a.dy;
          m.name.holder.position.y=96-a.dy;
          m.name.line.setOpacity(.76*a.name);
          m.role.holder.position.y=-104-Math.min(10,a.dy);
          m.role.line.setOpacity(.67*a.role);
          m.angle.value=m.seat.index*.108+f*.002;
          m.fade.value=a.icon;
          m.plus.visible=a.icon>0;
        }
      },
      dispose:s.dispose,
    };
  },
};
export default template;
