// C282 委托人案页（docs/templates/keeper-briefing.md）
import type { TemplateModule } from '@allay/template-sdk';
import { recipeClock } from '../../_lib/src/recipe-grid';
import { CUES, SEG, pose, letterScale } from './layout';
import { questHeading } from './heading';
import { createGui, num, str, fontOf } from '../../_lib/src/gui-kit';
import { recipePiece } from '../../_lib/src/recipe-grid';
import { loadImage, containSize } from '../../_lib/src/channel-image';
import { shaderQuad, GLSL_NOISE } from '../../_lib/src/shader-kit';
import { inkMask } from './ink';
import { GRID, plumeTimes } from './plumes';
const fragment = `
${GLSL_NOISE}
varying vec2 vPos, vUv;
uniform float fit,hasPortrait,panelY,arcY,angle,radius;
uniform vec2 jewel;
// 柜体、天花板和栏杆均在后焦平面。圆角过渡只用于虚焦背景，面板切角保持硬边。
float slab(vec2 p,vec2 centre,vec2 halfSize,float blur){
 vec2 d=abs(p-centre)-halfSize;
 return 1.-smoothstep(-blur,blur,max(d.x,d.y));
}
uniform vec2 uStage;uniform vec3 blue;
uniform float shift;
void main(){
 vec2 p=(vPos-vec2(shift*uStage.x/640.,0.))/fit*vec2(1.,-1.)+vec2(320.,180.);
 vec2 room=p-vec2(156.,102.);
 float grain=fbm(p*.043,71u);
 float wall=slab(p+vec2(0.,-.026*room.x),vec2(132.,198.),vec2(174.,63.),7.);
 vec3 c=vec3(.005,.008,.011)*(.45+.7*grain);
 c+=vec3(.035,.058,.094)*wall;
 // 天花板的灯箱、横梁和两侧伸出的暗色机柜。
 float strip=slab(p,vec2(431.,35.),vec2(70.,58.),20.);
 c+=vec3(.022,.035,.057)*strip*(.57+.43*grain);
 vec2 rack=vec2(room.x,p.y+.31*abs(room.x));
 c+=vec3(.029,.043,.062)*slab(rack,vec2(-59.,53.),vec2(30.,16.),9.);
 c*=1.-.65*slab(rack,vec2(-55.,76.),vec2(170.,15.),8.);
 c*=1.-.76*slab(rack,vec2(62.,110.),vec2(196.,20.),10.);
 c*=1.-.68*slab(p,vec2(281.,141.),vec2(19.,42.),6.);
 c+=vec3(.011,.018,.031)*slab(p,vec2(238.,143.),vec2(21.,27.),8.);
 c*=1.-.6*slab(p,vec2(595.,199.),vec2(19.,110.),8.);
 c*=1.-.45*slab(p,vec2(627.,220.),vec2(15.,82.),6.);
 // 天花的内侧斜梁、立柱横档和机柜通风口。
 vec2 beam=vec2(p.x,p.y+.36*abs(p.x-144.));
 c+=vec3(.011,.017,.025)*slab(beam,vec2(128.,118.),vec2(167.,9.),6.);
 c+=vec3(.009,.014,.022)*slab(beam,vec2(174.,135.),vec2(144.,4.),5.);
 c+=vec3(.007,.012,.019)*slab(beam,vec2(120.,66.),vec2(127.,17.),8.);
 c*=1.-.78*slab(p,vec2(254.,155.),vec2(27.,24.),7.);
 c+=vec3(.008,.01,.016)*slab(p,vec2(248.,157.),vec2(15.,10.),5.);
 c+=vec3(.005,.009,.014)*slab(p,vec2(612.,144.),vec2(11.,90.),8.)*smoothstep(3.,10.,mod(p.y+.28*p.x,25.));
 float rail=abs(mod(p.x+4.,16.)-8.);
 c*=1.-.52*slab(p,vec2(133.,273.),vec2(165.,13.),5.);
 c+=vec3(.011,.018,.025)*slab(p,vec2(134.,271.),vec2(160.,9.),6.)*(.4+.6*smoothstep(1.,6.,rail));
 c+=vec3(.007,.012,.018)*slab(p,vec2(325.,303.),vec2(360.,15.),8.);
 c*=1.-.85*smoothstep(.36,.82,length((p-vec2(281.,192.))/vec2(566.,355.)));
 c*=1.-.73*slab(p,vec2(0.,36.),vec2(47.,48.),23.);
 // 暗角之外仍能看到上方灯箱、左柜斜面和右边窗格的反光。
 c*=1.-.52*slab(p,vec2(15.,302.),vec2(24.,65.),36.);
 c*=1.-.29*slab(p,vec2(48.,272.),vec2(32.,21.),8.);
 c+=vec3(.006,.009,.016)*slab(p,vec2(405.,7.),vec2(139.,41.),32.);
 c+=vec3(.009,.016,.029)*slab(p,vec2(431.,29.),vec2(55.,41.),38.);
 c+=vec3(.004,.006,.009)*slab(p,vec2(263.,65.),vec2(45.,64.),17.);
 vec2 lid=vec2(p.x,p.y+.23*(p.x-232.));
 c+=vec3(.012,.019,.029)*slab(lid,vec2(238.,116.),vec2(28.,28.),9.);
 c+=vec3(.018,.028,.05)*slab(lid,vec2(236.,136.),vec2(14.,19.),7.);
 c+=vec3(.005,.009,.017)*slab(p,vec2(282.,148.),vec2(9.,29.),7.);
 c*=1.-.57*slab(p,vec2(245.,170.),vec2(33.,7.),6.);
 c+=vec3(.005,.008,.014)*slab(p,vec2(230.,281.),vec2(48.,6.),6.);
 c+=vec3(.004,.006,.01)*slab(p,vec2(242.,332.),vec2(60.,11.),9.);
 c+=vec3(.008,.012,.019)*exp(-abs(p.y+.23*p.x-403.)*.082)*smoothstep(214.,365.,p.x);
 c+=vec3(.004,.006,.008)*slab(p,vec2(606.,66.),vec2(36.,77.),22.);
 c+=vec3(.006,.01,.019)*slab(p,vec2(586.,150.),vec2(10.,19.),9.);
 c+=vec3(.012,.019,.032)*slab(p,vec2(631.,179.),vec2(12.,57.),10.);
 c+=vec3(.006,.012,.021)*slab(p,vec2(629.,161.),vec2(15.,11.),7.);
 c*=1.-.64*slab(p,vec2(601.,249.),vec2(21.,31.),12.);
 if(hasPortrait>.5&&length((p-vec2(151.,322.))/vec2(52.,11.))<1.)c*=.19;
 vec2 local=p-vec2(430.5,179.5+panelY);
 vec2 q=abs(local);
 q.y=abs(local.y)/(1.+.00021*local.x);
 if(max(q.x-143.5,q.y-124.)<0.||max(q.x-129.5,q.y-139.5)<0.){
   c=mix(c,vec3(.0023,.0034,.007),.938)*(.76+.45*grain);
   c+=vec3(.001,.0014,.0038)*smoothstep(90.,149.,q.x);
   c+=vec3(.001,.0017,.0056)*smoothstep(-80.,14.,local.y);
   c+=vec3(.0014,.0015,.002)*slab(local,vec2(-106.,30.),vec2(18.,48.),19.);
   vec2 r=p-vec2(574.,319.+arcY);
   float d=abs(length(r)-111.);
   float phase=atan(-r.y,-r.x+.001)*6.3;
   float joints=smoothstep(.015,.14,abs(fract(phase)-.5));
   float inner=1.-smoothstep(1.1,3.8,d);
   float glow=.115*exp(-.154*d)+.031*exp(-.064*d);
   float rim=exp(-1.85*abs(d-5.));
   float streak=.42+.71*grain+.24*sin(phase*4.)+.13*cos(phase*7.);
   if(r.y<1.)c+=blue*(glow+(.11+.91*joints)*inner+rim*.17)*streak;
 }
 vec2 delta=p-jewel;
 vec2 m=mat2(cos(angle),sin(angle),-sin(angle),cos(angle))*delta;
 float edge=abs(m.x)+abs(m.y)-radius;
 if(edge<15.){
   vec3 metal=mix(vec3(.016,.04,.68),vec3(.002,.009,.035),smoothstep(-32.,-3.,m.y));
   metal=mix(metal,vec3(.92,.96,1.),smoothstep(8.,38.,m.y));
   vec3 glass=vec3(.002,.004,.013)+blue*.035*exp(-.07*abs(m.y-22.));
   c=mix(c,glass,1.-smoothstep(-2.,0.,edge));
   c+=metal*(.065*exp(-.29*abs(edge))+.85*(1.-smoothstep(.21,1.36,abs(edge))));
 }
 gl_FragColor=vec4(c,1.);

  #include <colorspace_fragment>
}`;
const template: TemplateModule = {
  async setup(ctx) {
    const {
      stage,
      params,
      THREE
    } = ctx;
    const clock = recipeClock(ctx, SEG);
    CUES.forEach((at, i) => clock.cue(at, i === 0 ? 'sound' : `sound${i + 1}`));
    const fit = Math.min(stage.width / 640, stage.height / 360) * num(params.scale, 1);
    const gui = createGui(ctx, 1);
    const own: {
      dispose(): void;
    }[] = [];
    gui.root.scale.setScalar(fit);
    const panelY = { value: 0 }, arcY = { value: 0 }, angle = { value: 0 };
    const jewel = { value: new THREE.Vector2() }, radius = { value: 36.5 };
    const panel = new THREE.Group();
    gui.root.add(panel);
    const tint = (k: string) => ({
      value: new THREE.Color(str(params[k], '#FFFFFF'))
    });
    function label(key: string, x: number, y: number, size: number, width: number, color: string, align: 'left' | 'center' | 'right' = 'left', face = 'font', shadow = false) {
      const t = ctx.text.create({
        text: str(params[key], ''),
        font: fontOf(params[face]),
        size,
        color,
        align: align === 'left' || align === 'right' ? align : 'center',
        shadow
      });
      t.object.scale.x = Math.min(1.55, width / Math.max(1, t.width));
      gui.put(t.object, x - 320, y - 180, 130);
      return t;
    }
    const maskGeo = new THREE.PlaneGeometry(stage.width, stage.height);
    const a = {
        value: 0
      },
      b = {
        value: 0
      };
    const tip = { value: 360 };
    const plumeData = Uint8Array.from(plumeTimes(), v => Math.round((v - 10) * 10));
    const plume = new THREE.DataTexture(plumeData, GRID, GRID, THREE.RedFormat);
    plume.magFilter = THREE.NearestFilter;
    plume.minFilter = THREE.NearestFilter;
    plume.needsUpdate = true;
    own.push(plume);
    const maskMat = new THREE.ShaderMaterial({
      colorWrite: false,
      depthWrite: true,
      uniforms: {
        a,
        b,
        tip, plume: { value: plume }
      },
      vertexShader: `varying vec2 st;
      void main(){st=vec2(uv.x,1.-uv.y);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
      fragmentShader: inkMask
    });
    const mask = new THREE.Mesh(maskGeo, maskMat);
    mask.position.z = 1800;
    mask.renderOrder = -500;
    ctx.scene.add(mask);
    own.push(maskGeo, maskMat);
    const portrait = await loadImage(ctx, params.portrait);
    // 默认粗手臂由资源栈选择，用户皮肤保留库中的手臂型号。
    const skin = params.skin;
    const player = portrait ? null : await ctx.resources.player(
      skin && typeof skin === 'object' && !Array.isArray(skin) && skin.source === 'user' && typeof skin.id === 'string'
        ? { source: 'user', id: skin.id, model: skin.model === 'slim' ? 'slim' : 'wide' }
        : skin && typeof skin === 'object' && !Array.isArray(skin) && skin.model === 'slim'
          ? { source: 'default', model: 'slim' } : null, {
      optional: true,
      pose: {
        bodyYaw: 0, headYaw: -7, headPitch: 2,
        parts: { rightArm: { z: 4 }, leftArm: { z: -4 }, rightLeg: { z: 2 }, leftLeg: { z: -2 } }
      }
    });
    const bg = shaderQuad(ctx, {
      fragment,
      renderOrder: -100,
      uniforms: {
        panelY, arcY, angle, jewel, radius,
        fit: {
          value: fit
        },
        blue: tint('blue'),
        shift: b,
        hasPortrait: { value: portrait || player ? 1 : 0 }
      }
    });
    bg.mesh.position.z = -800;
    own.push(bg);
    bg.material.depthTest = true;
    const figure = new THREE.Group();
    gui.root.add(figure);
    if (player) {
      // 脚底位于舞台 y325，姓名条下方留出头顶的外层皮肤。
      player.object.position.set(-169, -145, 4);
      player.object.scale.setScalar(132);
      figure.add(player.object);
    } else if (portrait) {
      const { width, height } = containSize(portrait.aspect, 153, 269);
      const picture = gui.quads(1, portrait.texture, 4);
      own.push(picture);
      picture.rect(0, -169 - width / 2, 11 - height / 2, width, height);
      picture.commit();
      figure.add(picture.object);
    }
    const badge = gui.quads(1, null, 12);
    own.push(badge);
    badge.rect(0, -222, -145, 111, 21);
    badge.color(0, '#000000', .74);
    badge.commit();
    const name = label('name', 153, 45, 1.44, 98, '#B9FF38', 'center');
    const face = fontOf(params.headline);
    const custom = face.family === 'embedded:default' && face.bold && face.italic &&
      !face.underline && !face.strikethrough && !face.shadow && !face.outline && params.title === 'QUEST';
    const heading = custom ? questHeading(ctx, str(params.ink, '#02D7F9')) : null;
    if (heading) {
      own.push(heading);
      for (const { object } of heading.letters) panel.add(object);
    }
    function row(key: string, index: number, x: number, y: number, width: number, color: string, size = 1.4) {
      const chars = [...str(params[key], '')];
      const glyphs = chars.map(text => {
        const t = ctx.text.create({
          text,
          font: index <= 2 ? face : fontOf(params.font),
          size,
          color,
          align: 'center',
          shadow: index <= 2
        });
        panel.add(t.object);
        if (index === 1 && custom && text.trim()) {
          const overprint = ctx.text.create({
            text,
            font: index <= 2 ? face : fontOf(params.font),
            size,
            color,
            align: 'center',
            shadow: false
          });
          overprint.object.position.set(.62, 0, .1);
          t.object.add(overprint.object);
        }
        return { t, advance: text.trim() ? t.width + (index === 1 ? .25 : 1.25) : size * 3.3 };
      });
      const length = glyphs.reduce((sum, g) => sum + g.advance, 0);
      const scale = Math.min(1.36, width / Math.max(1, length));
      let cursor = x - 320 - (index <= 2 ? length * scale / 2 : 0);
      for (const { t, advance } of glyphs) {
        const centre = cursor + advance * scale / 2;
        t.object.position.set(centre, 180 - y + (index < 5 ? .012 * (centre - 100) : 0), 130);
        cursor += advance * scale;
      }
      return (f: number) => {
        for (const [j, { t }] of glyphs.entries()) {
          const k = letterScale(f, index, j, glyphs.length);
          t.object.visible = k > 0;
          t.object.scale.set(scale * k, k, 1);
        }
      };
    }
    const animate = [
      row('kind', 1, 427.5, 78.9, 125, '#FFFFFF', 1.21),
      row('first', 3, 305, 145, 232, '#EEEEEE'),
      row('verb', 4, 305, 160, 51, '#EEEEEE'),
      row('target', 5, 360, 160, 102, '#23FFEE'),
      row('reward', 6, 305, 218, 54, '#EEEEEE'),
      row('points', 7, 318, 235, 101, '#F32142'),
      row('bonus', 8, 318, 251, 112, '#9CFC40')
    ];
    if (!heading) animate.push(row('title', 2, 423, 94, 151, str(params.ink, '#02D7F9'), 3.65));
    const icon = await recipePiece(ctx, gui, 'item', 174, 63, 56);
    const gems = [0, 1].map(i => {
      const gem = gui.quads(5, null, 20);
      own.push(gem);
      const colors = i ? ['#77AF27', '#9DF334', '#B9FF62', '#E6FFB4', '#8DCD21']
        : ['#780C2C', '#D50B32', '#FA2244', '#FFC3C1', '#A00631'];
      for (const [j, [x, y, w, h]] of ([[0, -2, 5, 5], [1, -3, 4, 5], [2, -4, 3, 5], [2, -3, 2, 2], [1, 2, 3, 2]] as const).entries()) {
        gem.rect(j, x - 2.5, y, w, h);
        gem.color(j, colors[j]!);
      }
      gem.commit();
      panel.add(gem.object);
      gem.object.position.set(-10, -55 - i * 16, 20);
      return gem;
    });
    return {
      duration: clock.duration,
      cutTime: null,
      update(t) {
        const {
          f,
          visible
        } = clock.sample(t);
        const p = pose(f);
        gui.root.visible = visible;
        panel.position.y = -p.panel;
        panelY.value = p.panel;
        arcY.value = p.arc;
        const y = p.gemY;
        radius.value = p.radius;
        tip.value = p.tip;
        jewel.value.set(p.gemX, y);
        angle.value = p.angle;
        bg.mesh.visible = visible;
        a.value = f;
        b.value = p.exit;
        gui.root.position.x = p.exit * stage.width / 640;
        figure.position.y = -p.dy;
        badge.object.position.y = -p.dy;
        name.object.position.y = 135 - p.dy;
        name.setOpacity(p.show);
        heading?.update(f);
        for (const update of animate) update(f);
        for (const [i, gem] of gems.entries()) {
          const k = Math.min(1, Math.max(0, (f - (i === 0 ? 86 : 98)) / 5));
          gem.object.visible = k > 0;
          gem.object.scale.setScalar(k);
        }
        const scale = p.radius / 36.5;
        icon.pose(scale);
        // 花朵在原版物品栏图标里偏下。只补偿默认兰花，其他物品仍以自身中心对齐。
        if (params.item === 'minecraft:blue_orchid') {
          icon.holder.scale.set(1.21 * scale, 1.32 * scale, scale);
          icon.holder.position.set(p.gemX - 323 - 6 * Math.sin(p.angle), 186 - y, 4);
        } else icon.holder.position.set(p.gemX - 320, 180 - y, 4);
        icon.holder.rotation.z = p.angle;
      },
      dispose() {
        for (const part of own) part.dispose();
      }
    };
  }
};
export default template;
