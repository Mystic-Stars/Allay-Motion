import type { TemplateModule } from '@allay/template-sdk';
import { num, rgbOf, str } from '../../_lib/src/gui-kit';
import { showcase } from '../../_lib/src/showcase';
import { arrival, CUES, formation, SEG, smoke } from './layout';
import { mask, roster, waiting } from './scenery';

const template: TemplateModule = {
  async setup(ctx) {
    const { params, THREE, stage } = ctx;
    const s = showcase(ctx,SEG);
    CUES.forEach((at,i)=>s.cue(at,i ? `sound${i+1}` : 'sound'));
    const seats = formation(num(params.count,5),num(params.leader,1));
    const enter = {value:0}, leave = {value:0}, frame = {value:0};
    const uniforms = {
      pitch:{value:seats[0]!.width+10},count:{value:seats.length},frame,
      glow:{value:new THREE.Color(rgbOf(params.glow,'#EC9063'))},
    };
    const cut = s.backdrop(mask, {
      size:{value:new THREE.Vector2(stage.width/s.fit,stage.height/s.fit)},enter,leave,
      base:{value:new THREE.Color(rgbOf(params.backdropColor,'#100D0F'))},
    },true);
    if (cut.material instanceof THREE.ShaderMaterial) cut.material.colorWrite = params.solidBackdrop===true;
    s.plane(s.root,640,360,-160,roster,{...uniforms,front:{value:0}}).renderOrder=-100;
    s.plane(s.root,640,360,190,roster,{...uniforms,front:{value:1}}).renderOrder=20;
    const ink = rgbOf(params.ink,'#FFF5E8');
    function label(key: string, x: number, y: number, width: number, height: number, opacity=1) {
      const {line,holder} = s.label(s.root,key,x-320,y-180,2,width,ink,'center',str(params[key],''),'font');
      holder.position.z=210;
      line.object.traverse(o=>{o.renderOrder=30;});
      const scale=height/Math.max(1,line.height);
      line.object.scale.set(Math.min(scale*1.2,width/Math.max(1,line.width)),scale,1);
      line.setOpacity(opacity);
      return {line,holder};
    }
    label('party',320,23,82,23);
    label('subtitle',320,39,51,5.5,.84);
    label('navLeft',102,18,166,5.5,.6);
    label('navRight',538,18,156,5.5,.31);
    label('caption',320,326,215,6,.81);
    label('caption2',320,336,185,6,.81);
    async function buildMember(seat: (typeof seats)[number]) {
      const i=seat.index, skin=params[`skin${i+1}`];
      const player=await ctx.resources.player(
        skin && typeof skin==='object' && !Array.isArray(skin) && skin.source==='user' && typeof skin.id==='string'
          ? {source:'user',id:skin.id,model:skin.model==='slim'?'slim':'wide'}
          : skin && typeof skin==='object' && !Array.isArray(skin) && skin.model==='slim'
            ? {source:'default',model:'slim'} : null,
        {optional:true,armor:params.armor===false ? {} : {head:'diamond',chest:'diamond',legs:'diamond',feet:'diamond'}});
      const figure=s.group(seat.x-320,0,seat.z);
      const unit = seat.leader ? 7.92 : 7.8;
      const baseY = 180 - 108 - 32.5 * unit;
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
      const name=label(`name${i+1}`,seat.x,84,seat.width-12,seat.leader?11.7:9.3);
      const role=label(`role${i+1}`,seat.x,284,seat.width-10,10.2);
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
        s.root.visible=visible;
        enter.value=p.enter; leave.value=p.leave; frame.value=f;
        for (const m of members) {
          const a=arrival(f,m.seat.delay);
          m.figure.visible=a.show;
          m.figure.position.y = m.baseY - a.dy;
          m.name.holder.position.y=96-a.dy;
          m.name.line.setOpacity(a.name);
          m.role.holder.position.y=-104-Math.min(10,a.dy);
          m.role.line.setOpacity(a.role);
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
