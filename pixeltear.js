/* PixelTear: reality tear -> dithered whiteout -> swap scene -> fade back.
   Usage:  PixelTear.play({ onPeak: () => swapScene() }).then(() => { ... });
   Options: onPeak, x (px, default centre), duration (s, default 1.8), width (crack size, default 1),
            hold (s white, default .3), out (s fade back, default .9), color (default '#ffffff'),
            pixel (chunk size in px, default 5), zIndex */
(function(global){
'use strict';
const BAYER=[0,8,2,10,12,4,14,6,3,11,1,9,15,7,13,5];
let cv,ctx,wc,wctx,W=0,H=0,PX=5,fx=[],raf=0,last=0,reduce=false,inited=false;
const rnd=Math.random,clamp=(v,a,b)=>v<a?a:v>b?b:v,eo=t=>1-Math.pow(1-clamp(t,0,1),3);
const hs=(x,y)=>{let h=Math.imul(x|0,374761393)+Math.imul(y|0,668265263)|0;h=Math.imul(h^(h>>>13),1274126177);return((h^(h>>>16))>>>0)/4294967295};

function init(o){
  o=o||{};
  if(inited){if(o.pixel&&o.pixel!==PX){PX=o.pixel;resize()}return}
  inited=true;PX=o.pixel||5;
  reduce=!!(window.matchMedia&&matchMedia('(prefers-reduced-motion: reduce)').matches);
  cv=document.createElement('canvas');
  cv.style.cssText='position:fixed;left:0;top:0;width:100%;height:100%;pointer-events:none;image-rendering:pixelated;image-rendering:crisp-edges;z-index:'+(o.zIndex||2147483000);
  (o.parent||document.documentElement).appendChild(cv);
  ctx=cv.getContext('2d');wc=document.createElement('canvas');wctx=wc.getContext('2d');
  addEventListener('resize',resize);resize();
}
function resize(){W=Math.ceil(innerWidth/PX);H=Math.ceil(innerHeight/PX);cv.width=wc.width=W;cv.height=wc.height=H}
function add(e){fx.push(e);if(!raf){last=performance.now();raf=requestAnimationFrame(loop)}return new Promise(r=>{e.res=r})}
function loop(now){
  const dt=Math.min(.05,(now-last)/1000);last=now;
  ctx.clearRect(0,0,W,H);
  for(const e of fx){e.update(dt);e.draw()}
  fx=fx.filter(e=>{if(e.dead){e.res&&e.res();return false}return true});
  raf=fx.length?requestAnimationFrame(loop):0;
}

/* dithered whiteout */
function whiteFx(o){
  const k=reduce?2:1,I=(o.in==null?.5:o.in)*k,Hd=(o.hold==null?.3:o.hold)*k,O=(o.out==null?.8:o.out)*k;
  const c=parseInt((o.color||'#ffffff').slice(1),16),col=((255<<24)|((c&255)<<16)|(((c>>8)&255)<<8)|((c>>16)&255))>>>0;
  const e={t:0,a:0,peaked:false,img:null};
  e.update=dt=>{
    e.t+=dt;const t=e.t;
    if(t<I)e.a=t/I;
    else if(t<I+Hd){e.a=1;if(!e.peaked){e.peaked=true;o.onPeak&&o.onPeak()}}
    else{e.a=1-(t-I-Hd)/O;if(t>=I+Hd+O)e.dead=true}
  };
  e.draw=()=>{
    const a=e.a;if(a<=0)return;
    if(a>=1){ctx.fillStyle=o.color||'#fff';ctx.fillRect(0,0,W,H);return}
    if(!e.img||e.img.width!==W||e.img.height!==H)e.img=wctx.createImageData(W,H);
    const u=new Uint32Array(e.img.data.buffer);u.fill(0);
    for(let y=0;y<H;y++)for(let x=0;x<W;x++)if(a>(BAYER[(y&3)*4+(x&3)]+.5)/16)u[y*W+x]=col;
    wctx.putImageData(e.img,0,0);ctx.drawImage(wc,0,0);
  };
  return e;
}

/* reality tear */
function tearFx(x0,o){
  const dur=o.duration||1.8,y0=H*(.35+rnd()*.3),lean=(rnd()-.5)*.5,maxW=W*.12*(o.width||1);
  const jx=[];let j=0;
  for(let y=0;y<H;y++){if(rnd()<.5)j+=rnd()<.5?-1:1;j=clamp(j,-6,6);jx[y]=j}
  const path=y=>Math.round(x0+lean*(y-H/2)+jx[clamp(y|0,0,H-1)]);
  const br=[];
  for(let i=0;i<4;i++){
    const sy=Math.floor(rnd()*H),dir=rnd()<.5?-1:1,len=10+(rnd()*30|0),pts=[];let by=sy;
    for(let k=0;k<len;k++){if(rnd()<.4)by+=rnd()<.5?-1:1;pts.push([path(sy)+dir*k,by])}
    br.push({sy,pts});
  }
  const e={t:0,wo:null,woP:null};
  e.update=dt=>{
    e.t+=dt;
    if(!e.wo&&e.t>=dur*.75){
      e.wo=whiteFx({in:.7,hold:o.hold,out:o.out,onPeak:o.onPeak,color:o.color});
      e.woP=add(e.wo);
    }
    if(e.wo&&e.wo.peaked)e.dead=true;
  };
  e.draw=()=>{
    const t=e.t,tick=(t*18)|0;
    const R=eo(t/(dur*.3))*H,w=eo((t-dur*.25)/(dur*.7));
    const ya=Math.max(0,Math.ceil(y0-R)),yb=Math.min(H-1,Math.floor(y0+R));
    for(let y=ya;y<=yb;y++){
      const cx=path(y),prof=clamp(1-Math.abs(y-y0)/(H*.75),.12,1);
      const h=Math.round(w*maxW*prof+(w>0?hs(y,tick)*w*2:0));
      for(let k=1;k<=6;k++){
        if((y+k)%2)continue;
        ctx.globalAlpha=.22*(1-k/7)*(.3+w);ctx.fillStyle='#bfefff';
        ctx.fillRect(cx-h-2-k,y,1,1);ctx.fillRect(cx+h+2+k,y,1,1);
      }
      ctx.globalAlpha=1;
      if(hs(y,tick)>.35){ctx.fillStyle='#ff2bd6';ctx.fillRect(cx-h-2,y,2,1)}
      if(hs(y+99,tick)>.35){ctx.fillStyle='#00e5ff';ctx.fillRect(cx+h+1,y,2,1)}
      ctx.fillStyle='#9be7ff';ctx.fillRect(cx-h-1,y,1,1);ctx.fillRect(cx+h+1,y,1,1);
      ctx.fillStyle=(w>.2&&y%5===0)?'#c8f6ff':'#fff';ctx.fillRect(cx-h,y,2*h+1,1);
    }
    const sh=clamp((t-.15)/(dur*.4),0,1);
    for(const b of br){
      if(Math.abs(b.sy-y0)>R)continue;
      const n=Math.floor(b.pts.length*sh);
      for(let i=0;i<n;i++){
        const p=b.pts[i];ctx.fillStyle='#fff';ctx.fillRect(p[0],p[1],1,1);
        if(hs(p[0],p[1])>.5){ctx.globalAlpha=.6;ctx.fillStyle='#00e5ff';ctx.fillRect(p[0],p[1]+1,1,1);ctx.globalAlpha=1}
      }
    }
    if(t>.3&&ya<yb){
      const cols=['#ff2bd6','#00e5ff','#fff'];
      for(let i=0;i<(reduce?1:4);i++){
        const y=ya+(rnd()*(yb-ya)|0);
        ctx.globalAlpha=.8;ctx.fillStyle=cols[rnd()*3|0];
        ctx.fillRect(path(y)+((rnd()-.5)*(maxW*3+20)|0),y,2+(rnd()*10|0),1+(rnd()*2|0));
      }
      ctx.globalAlpha=1;
    }
  };
  return e;
}

global.PixelTear={
  /* resolves after the screen has faded back to your (new) scene */
  play(o){
    o=o||{};init(o);
    const e=tearFx((o.x==null?innerWidth/2:o.x)/PX,o);
    return add(e).then(()=>e.woP);
  },
  clear(){fx.forEach(e=>e.res&&e.res());fx=[];if(ctx)ctx.clearRect(0,0,W,H)}
};
})(window);
