// 烟幕使用左上角为原点的舞台坐标，树林与月盘一起随镜头拉远。
export const coverage = `
uniform float rise[9], sweep[8];
uniform float retreat, fade, frame;
float coverage(vec2 p,float mist){
  if(frame>=56.){
    float wave=40.*(cos((p.x-300.)*.0129)-1.)+.019*(p.x-300.);
    return fade*smoothstep(-105.,105.,p.y-retreat-wave+min(0.,wave*.18));
  }
  // 让枝状烟丝随烟头移动，避免露出一张静止的噪声图。
  vec2 flow=p+vec2(frame*2.1,frame*3.7);
  float curl=fbm(flow*.041,63u)-.5;
  float wisp=vnoise(flow*.119,98u)-.5;
  float x=p.x+26.*curl+8.*wisp;
  float y=p.y+36.*(mist-.5)-21.*curl+6.*wisp;
  float h=clamp(x/40.,0.,8.);
  float v=clamp(y/48.,0.,7.);
  int j=min(int(h),7),k=min(int(v),6);
  float bottom=mix(rise[j],rise[j+1],smoothstep(0.,1.,h-float(j)));
  float east=mix(sweep[k],sweep[k+1],smoothstep(0.,1.,v-float(k)));
  // 月下的两股烟在底边留出一条缝，缝顶在第 23 帧升到约 y310。
  float reach=319.+3.6*max(0.,frame-5.)+111.*smoothstep(24.,31.,frame);
  float gap=smoothstep(16.,26.,frame)*(1.-smoothstep(26.,30.,frame));
  float lift=24.*smoothstep(29.,33.,frame)*(1.-smoothstep(37.,42.,frame))*(1.-smoothstep(110.,175.,x));
  float lower=min(y-bottom+lift,reach-x-.28*max(0.,y-305.)*gap);
  // 右上先从最右侧掠入，随后才覆盖靠近月面的左叉。
  float crown=1.-smoothstep(38.,104.,y);
  float gust=smoothstep(11.,18.,frame)*(1.-smoothstep(21.,28.,frame));
  float side=x-east-62.*crown*gust;
  float mask=max(lower,side);
  float cover=smoothstep(-41.,38.,mask+17.*curl);
  float deep=smoothstep(0.,100.,mask);
  float left=1.-smoothstep(18.,163.,x);
  float right=smoothstep(387.,579.,x);
  float top=1.-smoothstep(0.,90.,y);
  float foot=smoothstep(172.,355.,y);
  float west=.19+.25*(1.-smoothstep(4.,13.,frame))+.12*smoothstep(30.,40.,frame);
  float density=.84+.17*deep-left*west-right*(.03+.125*foot);
  density-=top*(.22+.18*right)*(1.-.75*smoothstep(31.,43.,frame));
  density-=.27*right*foot*(1.-smoothstep(10.,15.,frame));
  density+=.28*top*smoothstep(550.,603.,x)*(1.-smoothstep(34.,41.,frame));
  density-=.13*(1.-smoothstep(102.,173.,x))*smoothstep(48.,170.,y)*(1.-smoothstep(34.,43.,frame));
  density-=.065*top*smoothstep(300.,470.,x)*(1.-smoothstep(534.,597.,x));
  density+=.12*(mist-.5)+.18*curl+.044*wisp;
  // 右上角是先从右向左卷入的烟尾，随后又露出棋盘。
  float pocket=exp(-pow(abs((x-577.)/68.),2.)-pow(abs(y/40.),2.));
  float reopen=smoothstep(34.,40.,frame)*(1.-smoothstep(44.,55.,frame));
  float corner=smoothstep(0.,4.,frame)*cover*clamp(density,0.,1.);
  float filled=mix(corner,1.,smoothstep(41.,56.,frame));
  return filled*(1.-min(1.,1.12*pocket*reopen));
}`;

export const forest = `
vec3 woodland(vec2 q,float mist){
  float d=length(q);
  float night=smoothstep(88.,140.,frame);
  float halo=exp(-6.7*abs(d-1.));
  // 月盘中央近白，缩小时边缘变浅。上半圈偏粉，下半圈向林间投红光。
  float lip=pow(min(1.,d),4.6);
  vec3 face=moon*vec3(.972,1.,1.005)+vec3(.004,.04,.034)*night;
  face=mix(face,rim,(.49-.07*night)*lip+.13*lip*max(0.,-q.y));
  face.r+=moon.r*lip*(.145+.045*max(0.,-q.y));
  face.b+=.027*lip;
  float cloud=fbm(q*vec2(7.,5.),25u);
  float bark=vnoise(vec2(16.*q.x-1.2*q.y,1.3*q.y),7u);
  float stems=smoothstep(.52,.78,vnoise(vec2(41.*q.x-2.4*q.y,1.8*q.y),43u));
  float foliage=fbm(floor(q*62.)*.41,159u);
  float grove=smoothstep(-.68,-.33,q.y+.53*(cloud-.5));
  // 左树冠在月面 y130 处探出，向下分别在 y232、250 形成两级树台。
  float edge=q.x<0. ? 1.03-.09*smoothstep(-.30,-.25,q.y)-.02*smoothstep(-.05,.04,q.y)
                     -.13*smoothstep(.39,.45,q.y)-.078*smoothstep(.51,.57,q.y)
                     : 1.03-.06*smoothstep(-.04,.04,q.y)-.12*smoothstep(.10,.15,q.y)-.093*smoothstep(.36,.49,q.y);
  edge+=.148*(foliage-.5)+.044*(cloud-.5);
  float branches=grove*smoothstep(edge-.012,edge+.012,abs(q.x));
  float shade=(1.-.76*stems)*(.39+.85*bark)*(.42+1.28*cloud);
  float embers=exp(-pow(abs(q.x+.10)/.62,2.))*smoothstep(.76,1.05,q.y);
  float light=halo*mix(.30+.24*night,.056*shade,grove)+.002*mist;
  light+=grove*shade*(.01+.143*foliage*foliage)*exp(-abs(d-1.)*2.1);
  light+=.57*embers*exp(-abs(q.y-1.)*4.4);
  float canopy=smoothstep(-1.,-.42,q.y)*(1.-smoothstep(-.35,.08,q.y));
  light+=.029*canopy*shade*exp(-abs(d-1.4)*2.);
  // 右林侧光集中在树冠高度，避免把最外缘夜色一起抬亮。
  light+=.073*exp(-pow(abs((q.x-1.57)/.43),2.)-pow(abs((q.y+.14)/.54),2.))*(.42+shade);
  vec3 sky=wood*(.95+.16*mist)+rim*vec3(1.,.55,.79)*light;
  sky+=night*(.005+.012*cloud)*vec3(1.9,.66,.77)*exp(-abs(q.x+.8));
  vec3 col=mix(face,sky,max(branches,smoothstep(.985,1.009,d)));
  return col+rim*.042*exp(-abs(d-1.)*26.);
}`;
