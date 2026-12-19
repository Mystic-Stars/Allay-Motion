import { num, str } from '../../_lib/src/gui-kit';
import { lerpKeys } from '../../_lib/src/ref-track';
import type { Drawing, Node } from './drawing';
import type { Layout } from './layout';
import { CHAT, chatOffset, clamp, funds, phase, smooth, type streamAt } from './motion';

const COLORS = ['#ef3241', '#e47739', '#f5c044', '#36fac5', '#0883eb', '#62ec77',
  '#ffffff', '#9671bb', '#63cbc2', '#869afa', '#f1a253', '#aada60'] as const;

export function chatLine(value: string, index: number) {
  const pieces = new Intl.Segmenter('en', { granularity: 'grapheme' }).segment(value);
  const message = Array.from(pieces, part => part.segment).slice(0, 72).join('');
  const split = message.search(/[:：]/u);
  const color = COLORS[index % COLORS.length]!;
  if (split < 0) return [{ text: message, color: '#ababab' }];
  return [{ text: message.slice(0, split + 1), color, bold: true },
    { text: message.slice(split + 1), color: '#ababab' }];
}

export function clockLabel(seconds: number) {
  const value = Math.max(0, Math.trunc(seconds));
  return [Math.floor(value / 3600), Math.floor(value / 60) % 60, value % 60]
    .map((v, i) => i ? String(v).padStart(2, '0') : String(v)).join(':');
}

export async function streamPage(d: Drawing, parent: Node, l: Layout) {
  const { ctx, group, plane, label } = d;
  const { params, THREE } = ctx;
  const avatarId = str(params.avatar, '');
  const avatar = avatarId ? await ctx.resources.texture(avatarId, { optional: true, filter: 'linear' }) : null;
  const logo = { portrait: { value: avatar }, hasPortrait: { value: Boolean(avatar) } };
  const page = group(parent);
  const backing = plane(parent, l.w, l.h, 'void main(){gl_FragColor=vec4(lin(vec3(16.)),1.);}', {}, -90, -220);
  backing.position.set(l.w / 2, -l.h / 2, -220);

  const nav = group(page, l.header.x, l.header.y);
  nav.scale.setScalar(l.header.scale);
  const header = plane(nav, 640, 36, HEADER, logo, -15, -20);
  header.position.set(320, -18, -20);
  const name = str(params.channel, '');
  const address = str(params.address, '').replace('{channel}', name);
  label(nav, 'address', 50.5, 17.2, { text: address, width: 241, height: 11.9, color: '#111111', align: 'left' });
  label(nav, 'home', 384.6, 17.1, { width: 28, height: 13.5, fit: true });
  label(nav, 'following', 434.8, 17.1, { width: 44.5, height: 13.5, fit: true });
  label(nav, 'browse', 486.8, 17.1, { width: 35.8, height: 13.5, fit: true });

  const profile = group(page, l.info.x, l.info.y);
  profile.scale.setScalar(l.info.scale);
  const avatarSize = { value: 0 };
  const seal = { value: 0 };
  const liveScale = { value: 0 };
  const followSize = { value: 0 };
  const viewerSize = { value: 0 };
  const progress = funds(params);
  const bar = plane(profile, 392, 86, PROFILE, { ...logo, avatarSize, seal, liveScale, followSize, viewerSize,
    progress: { value: progress.visible ? progress.fraction : -1 } }, -10, -15);
  bar.position.set(196, -43, -15);
  const channel = label(profile, 'channel', 74.9, 25.4, { width: 62, height: 18.4, align: 'left', bold: true, reveal: true });
  const live = label(profile, 'live', 41, 64, { width: 20.2, height: 12.5, bold: true, fit: true });
  const follow = label(profile, 'follow', 364.2, 19.3, { width: 26.5, height: 11.2, fit: true });
  const title = label(profile, 'event', 75, 45.5, { width: 163, height: 16.8, align: 'left', reveal: true, fit: true });
  const sub = label(profile, 'tagline', 75, 61.7, { width: 175, height: 16.8, align: 'left', reveal: true, fit: true });
  const viewers = label(profile, 'viewers', 313.8, 45.6, { width: 28.5, height: 13, color: '#d3070a',
    align: 'left', reveal: true, fit: true });
  if (progress.visible) label(profile, 'unit', 266, 64, { text: progress.label, width: 119, height: 11,
    color: progress.reached ? '#78e698' : '#f3cf74', align: 'left' });
  // 时钟只预建触及的秒值。标题与时钟在退出推镜时按相同页面比例移动。
  const initial = num(params.startTime, 250);
  const clocks = Array.from({ length: 5 }, (_, i) => label(profile, 'startTime', 349.1, 45.6,
    { text: clockLabel(initial + i), width: 39.5, height: 13.2, align: 'left', color: '#a5a5a5', reveal: true, fit: true }));

  const chat = l.chat;
  const headerText = label(page, 'chatTitle', chat.x + chat.width * 0.48, chat.top - (l.wide ? 21 : 12),
    { width: 89 * chat.scale, height: 15.8 * chat.scale, bold: true, reveal: true, fit: true });
  const messages = str(params.chat, '').split(/\r?\n/u).filter(row => row.trim()).slice(0, CHAT.limit);
  const chatBody = group(page);
  const lines = messages.map((row, i) => label(chatBody, 'chat', chat.x, 0, {
    text: chatLine(row, i), width: chat.width, height: 16.3 * chat.scale, align: 'left',
  }));
  // 只裁聊天正文。标题和底部输入区留在同级，推镜时裁切框随页面一起移动。
  const chatClip = ctx.clip(chatBody, { x: 0, y: 0, width: 0, height: 0 });
  const upperLeft = new THREE.Vector3();
  const lowerRight = new THREE.Vector3();
  const footer = group(page, l.footer.x, l.footer.y);
  footer.scale.setScalar(l.footer.scale);
  const placeholder = label(footer, 'placeholder', 0, 0, { width: 105, height: 16.7, align: 'left',
    reveal: true, color: '#ababab', fit: true });
  const button = group(footer, 170.1, 0);
  const invert = { value: 0 };
  plane(button, 78, 27.5, DONATE, { invert }, -10, -4);
  const donate = label(button, 'donate', 10.6, 0, { width: 40.2, height: 15.2, fit: true, reveal: true, bold: true });
  const purple = new THREE.Color('#6331bb');
  const tint = new THREE.Color();

  return (f: number, placement: { x: number; y: number; scale: number }, state: ReturnType<typeof streamAt>) => {
    page.position.set(placement.x, -placement.y, 0);
    page.scale.setScalar(placement.scale);
    nav.visible = state.header > 0;
    nav.position.y = -(l.header.y + (state.header - 35.6) * l.header.scale);
    profile.visible = f >= 70;
    avatarSize.value = state.avatar;
    liveScale.value = smooth(phase(f, 105, 126));
    seal.value = smooth(phase(f, 89, 110));
    followSize.value = state.follow;
    viewerSize.value = smooth(phase(f, 96, 116));
    live.holder.visible = liveScale.value > 0;
    live.holder.scale.setScalar(liveScale.value);
    follow.holder.visible = state.follow > 0;
    follow.holder.scale.setScalar(state.follow);
    follow.holder.position.x = 358.5 + 5.7 * state.follow;
    channel.show(lerpKeys([[71, 0], [78, 0.37], [85, 0.54], [96, 0.71], [109, 0.84], [128, 0.97], [140, 1]], f));
    title.show(lerpKeys([[91, 0], [94, 0.07], [104, 0.09], [114, 0.25], [120, 0.47], [124, 0.69], [128, 1]], f));
    sub.show(lerpKeys([[126, 0], [128, 0.14], [132, 0.49], [136, 0.66], [144, 0.82], [150, 0.93], [166, 1]], f));
    viewers.show(phase(f, 87, 143));
    const elapsed = Math.min(4, Math.max(0, Math.floor((f - 69) / 60) + 1));
    clocks.forEach((line, i) => line.show(i === elapsed ? phase(f, 96, 158) : 0));
    const heading = lerpKeys([[80, 0], [88, 0.09], [95, 0.22], [102, 0.56], [109, 0.84], [116, 0.96], [125, 1]], f);
    headerText.holder.position.x = chat.x + chat.width * 0.48 + (1 - heading) * chat.scale * 74;
    headerText.show(heading);
    chatBody.localToWorld(upperLeft.set(chat.x, -chat.top, 0));
    chatBody.localToWorld(lowerRight.set(chat.x + chat.width, -chat.bottom, 0));
    chatClip.setRect((upperLeft.x + lowerRight.x) / 2, (upperLeft.y + lowerRight.y) / 2,
      lowerRight.x - upperLeft.x, upperLeft.y - lowerRight.y);
    const origin = chat.bottom + (chatOffset(f, lines.length) - CHAT.bottom) * chat.scale;
    lines.forEach((line, i) => {
      const y = origin + CHAT.step * i * chat.scale;
      const distance = Math.min(y - chat.top, chat.bottom - y);
      const alpha = clamp(distance / (19 * chat.scale)) * phase(f, 110, 121);
      line.holder.visible = alpha > 0;
      line.holder.position.y = -y;
      line.line.setOpacity(alpha);
    });
    placeholder.show(lerpKeys([[81, 0], [90, 0.09], [96, 0.27], [105, 0.74], [113, 0.93], [123, 1]], f));
    button.visible = state.donate > 0;
    button.scale.setScalar(state.donate);
    invert.value = state.invert;
    donate.show(1);
    donate.tint(tint.set('#ffffff').lerp(purple, state.invert));
  };
}

const HEADER = /* glsl */ `
  uniform sampler2D portrait;
  uniform bool hasPortrait;
  void main() {
    vec3 c=mix(vec3(55,25,111),vec3(92,44,180),smoothstep(13.,39.,p.y));
    vec2 q=p-vec2(171.,17.75);
    c=mix(c,vec3(142,107,165),ink(abs(rect(q,vec2(131.6,10.2),10.2))-.23));
    c=mix(c,vec3(222,222,222),ink(rect(q,vec2(130.,8.8),8.8)));
    float a=bubble((p-vec2(22,16))/.87);
    q=p-vec2(524.8,18.);
    float crown=max(abs(q.x)-7.15,max(q.y-4.25,-q.y-4.8+3.5*abs(sin(q.x*.47))));
    a=max(a,ink(crown));
    q=p-vec2(554.4,17.8);
    float bell=ink(min(rect(q-vec2(-.5,0.),vec2(4.,4.55),3.6),
      min(rect(q-vec2(-.5,3.6),vec2(5.5,1.1),.7),length(q-vec2(-.5,5.2))-1.7)));
    a=max(a,max(bell*(1.-ink(length(q-vec2(3.6,-4.))-3.7)),ink(length(q-vec2(3.6,-4.))-2.65)));
    q=p-vec2(580.,17.);
    float msg=max(ink(rect(q,vec2(6.3,4.55),1.)),ink(length(q-vec2(-2.,4.6))-1.8));
    a=max(a,msg*(1.-max(stroke(q,vec2(-3.,-1.3),vec2(.4,-1.3),.4),stroke(q,vec2(-3.,1.3),vec2(3.,1.3),.4))));
    c=mix(c,vec3(255.),a);
    q=p-vec2(614.2,18.2);
    vec3 rgb=lin(c);
    rgb=mix(rgb,lin(vec3(65.,198.,245.)),ink(abs(length(q)-11.15)-.46));
    if(hasPortrait && length(q)<11.2) {
      vec2 shape=vec2(textureSize(portrait,0));
      vec4 img=texture2D(portrait,.5+q*vec2(1.,-1.)/22.4*min(shape.x,shape.y)/shape);
      rgb=mix(rgb,img.rgb,img.a);
    }
    gl_FragColor=vec4(rgb,1.);
  }
`;

const PROFILE = /* glsl */ `
  uniform sampler2D portrait;
  uniform bool hasPortrait;
  uniform float avatarSize,seal,liveScale,followSize,viewerSize,progress;
  void main() {
    vec2 q=p-vec2(41.,45.+9.*(1.-avatarSize));
    float d=length(q)-24.45*avatarSize;
    float a=ink(abs(d)-.72*avatarSize);
    vec3 c=lin(vec3(79,43,201));
    if(hasPortrait && d<0.) {
      vec2 size=vec2(textureSize(portrait,0));
      vec4 imageColor=texture2D(portrait,.5+q*vec2(1.,-1.)/max(1.,48.*avatarSize)*min(size.x,size.y)/size);
      a=imageColor.a;
      c=imageColor.rgb;
    }
    if(liveScale>0.) {
      q=(p-vec2(41.,64.))/liveScale;
      float badge=ink(rect(q,vec2(12.9,5.95),1.4));
      c=mix(c,lin(vec3(236,2,4)),badge); a=max(a,badge);
    }
    if(seal>0.) {
      q=(p-vec2(148.6,26.))/seal;
      float check=ink(length(q)-7.5-.38*cos(8.*atan(q.y,q.x)));
      vec3 sealColor=mix(lin(vec3(89,48,155)),vec3(1.),max(stroke(q,vec2(-3.,.7),vec2(-1.,2.4),.95),
        stroke(q,vec2(-1.,2.4),vec2(3.,-2.),.95)));
      c=mix(c,sealColor,check);a=max(a,check);
    }
    if(followSize>0.) {
      q=(p-vec2(358.5,19.3))/followSize;
      float button=ink(rect(q,vec2(26.5,9.6),3.));
      vec2 t=q-vec2(-16.3,0.);
      t.x=abs(t.x);
      float heart=min(abs(length(t-vec2(1.6,-1.2))-1.7)+max(0.,t.y+.1),
        length(t-vec2(2.95,.05)-vec2(-2.95,3.15)*clamp(dot(t-vec2(2.95,.05),vec2(-2.95,3.15))/18.625,0.,1.)));
      c=mix(c,mix(lin(vec3(97,48,194)),vec3(1.),ink(heart-.34)),button);a=max(a,button);
    }
    if(viewerSize>0.) {
      q=(p-vec2(304.,45.6))/viewerSize;
      float user=ink(min(length(q-vec2(0.,-2.4))-2.95,max(length(q-vec2(0.,5.))-5.,q.y-5.)));
      c=mix(c,lin(vec3(225,0,4)),user);a=max(a,user);
    }
    if(progress>=0.) {
      float track=ink(rect(p-vec2(325.5,73.),vec2(59.5,1.45),1.45));
      vec3 filled=progress>=1.?vec3(88,208,120):vec3(236,169,42);
      c=mix(c,lin(p.x<266.+119.*progress?filled:vec3(63.)),track);a=max(a,track);
    }
    gl_FragColor=vec4(c,a);
  }
`;

const DONATE = /* glsl */ `
  uniform float invert;
  void main() {
    vec2 q=p-extent*.5;
    float a=ink(rect(q,vec2(38.5,13.15),4.15));
    vec2 g=q+vec2(22.75,0.);
    float palm=max(ink(rect(g-vec2(-5.,2.4),vec2(1.6,3.),.25)),
      max(stroke(g,vec2(-3.,3.6),vec2(1.5,5.),.7),stroke(g,vec2(1.5,5.),vec2(6.8,.8),.7)));
    float bag=ink(min(length(g-vec2(2.,-1.))-3.55,rect(g-vec2(2.,-5.55),vec2(1.9,1.15),.35)));
    float coin=ink(abs(length(g-vec2(2.,-1.))-1.08)-.4);
    vec3 purple=vec3(98.,47.,196.);
    float motif=max(palm,bag*(1.-coin));
    gl_FragColor=vec4(lin(mix(purple,vec3(253.),mix(invert,1.-invert,motif))),a);
  }
`;
