from lib import *
from death import pt,lp,hull,M
import json
KD=dict(coat=C('#4b3f33'),coatd=C('#2e261e'),coath=C('#6a5a48'),hat=C('#1b1814'),tr=C('#14161a'),sw=C('#212830'),swd=C('#171c21'),swh=C('#38434d'),
 mask=C('#171b1f'),maskh=C('#2a3036'),glove=C('#08090a'),gun=C('#2a2f33'),glow=C('#e8a64a'),metal=C('#8a959b'))
def item(d,it,h,fa):
    r=math.radians(fa);dx,dy=math.sin(r),math.cos(r);x,y=h
    if it=='gun': d.line([h,(x+dx*5,y+dy*5)],fill=KD['gun'],width=2);d.line([(x,y),(x,y+3)],fill=KD['gun'],width=2)
    elif it=='lamp': d.line([(x,y),(x,y+3)],fill=KD['metal']);d.rectangle([x-3,y+3,x+3,y+10],fill=KD['coatd']);d.rectangle([x-2,y+4,x+2,y+9],fill=KD['glow'])
    elif it=='wrench': d.line([h,(x+dx*7,y+dy*7)],fill=KD['metal'],width=2);d.point((round(x+dx*8),round(y+dy*8)),fill=KD['metal'])
def head(d,kind,hd,ha):
    r=math.radians(ha);u=(math.sin(r),-math.cos(r));f=(math.cos(r),math.sin(r));lying=abs(abs(ha)-90)<30
    def el(c,rx,ry,col):
        if lying: rx,ry=ry,rx
        d.ellipse([c[0]-rx,c[1]-ry,c[0]+rx,c[1]+ry],fill=col)
    def pxl(c,col): d.point((round(c[0]),round(c[1])),fill=col)
    if kind=='thief':
        el(hd,5.6,6,KD['mask']);el((hd[0]+u[0]*3,hd[1]+u[1]*3),4.8,3,KD['mask'])
        sl=(hd[0]+f[0]*3.4+u[0]*.5,hd[1]+f[1]*3.4+u[1]*.5)
        for k in(0,1): pxl((sl[0]-f[0]*k,sl[1]-f[1]*k),P['skin'])
        pxl(sl,P['eye']);pxl((hd[0]+f[0]*3.2-u[0]*3.4,hd[1]+f[1]*3.2-u[1]*3.4),P['skd'])
        for o in(-2,0,2): pxl((hd[0]-f[0]*2+u[0]*o,hd[1]-f[1]*2+u[1]*o),KD['maskh'])
    else:
        el((hd[0]+u[0]*1.5,hd[1]+u[1]*1.5),5.5,5,P['hm']);el((hd[0]+f[0]-u[0]*.5,hd[1]+f[1]-u[1]*.5),4.6,5.3,P['skin'])
        pxl((hd[0]+f[0]*2.6,hd[1]+f[1]*2.6),P['eye']);pxl((hd[0]+f[0]*2.4+u[0]*1.6,hd[1]+f[1]*2.4+u[1]*1.6),P['hm'])
        for o in(2.2,3.2): pxl((hd[0]+f[0]*o-u[0]*3.6,hd[1]+f[1]*o-u[1]*3.6),P['skd'])
        c=(hd[0]+u[0]*4.6,hd[1]+u[1]*4.6)
        d.line([(c[0]-f[0]*7.5,c[1]-f[1]*7.5),(c[0]+f[0]*7.5,c[1]+f[1]*7.5)],fill=KD['hat'],width=3)
        el((c[0]+u[0]*2.6,c[1]+u[1]*2.6),4.6,3,KD['hat']);d.line([(c[0]-f[0]*4.4+u[0]*.6,c[1]-f[1]*4.4+u[1]*.6),(c[0]+f[0]*4.4+u[0]*.6,c[1]+f[1]*4.4+u[1]*.6)],fill=KD['coatd'])
def rig(kind,q):
    im=Image.new('RGBA',(64,64),(0,0,0,0));d=ImageDraw.Draw(im);p0=q['p'];ta=q['ta'];ha=q['ha'];det=kind=='det'
    sh=pt(p0,ta,15);hd=pt(sh,ha,9);rt=math.radians(ta);pp=(math.cos(rt),math.sin(rt))
    slv=KD['coat'] if det else KD['sw'];slvb=KD['coatd'] if det else KD['swd'];hc=P['skin'] if det else KD['glove']
    def arm(a,bd,c,pocket,it=None):
        e=lp(sh,a,8);h=lp(e,a+bd,7.5);d.line([sh,e],fill=c,width=4);d.line([e,h],fill=c,width=3)
        if not pocket: x,y=round(h[0]),round(h[1]);d.rectangle([x-1,y-1,x+1,y+1],fill=hc)
        if it: item(d,it,h,a+bd)
    def lg(a,bd): k=lp(p0,a,13);return k,lp(k,a-bd,13)
    def leg(k,f): d.line([p0,k],fill=KD['tr'],width=5);d.line([k,f],fill=KD['tr'],width=4);x,y=round(f[0]),round(f[1]);d.rectangle([x-2,y-1,x+2,y+1],fill=P['shoe'])
    kb,fb=lg(q['lb'],q['bb']);kf,ff=lg(q['lf'],q['bf'])
    arm(q['ab'],q.get('eb2',q['eb']),slvb,q.get('pb',False));leg(kb,fb);leg(kf,ff)
    if det:
        k2b=lp(p0,q['lb'],17);k2f=lp(p0,q['lf'],17);pts=[]
        for c,w in((sh,5.5),(p0,5.2),(k2b,5.5),(k2f,5.5)): pts+=[(c[0]+pp[0]*w,c[1]+pp[1]*w),(c[0]-pp[0]*w,c[1]-pp[1]*w)]
        d.polygon(hull(pts),fill=KD['coat']);d.line([p0,k2b],fill=KD['coatd']);d.line([p0,k2f],fill=KD['coatd'])
        b=pt(p0,ta,3);d.line([(b[0]-pp[0]*5.5,b[1]-pp[1]*5.5),(b[0]+pp[0]*5.5,b[1]+pp[1]*5.5)],fill=KD['coatd'],width=2)
        v=pt(p0,ta,13);d.polygon([sh,v,(sh[0]+pp[0]*3,sh[1]+pp[1]*3)],fill=KD['coatd'])
    else: d.line([p0,sh],fill=KD['sw'],width=11);d.line([pt(p0,ta,2),pt(p0,ta,0)],fill=KD['swh'],width=11)
    head(d,kind,hd,ha)
    if det: d.polygon([(sh[0]-pp[0]*5,sh[1]-pp[1]*5),(sh[0]-pp[0]*2+pp[1]*0,sh[1]-pp[1]*2-3),sh],fill=KD['coat']);d.polygon([(sh[0]+pp[0]*5,sh[1]+pp[1]*5),(sh[0]+pp[0]*2,sh[1]+pp[1]*2-3),sh],fill=KD['coat'])
    arm(q['af'],q['eb'],slv,q.get('pf',False),q.get('item'))
    return post(im)
B=dict(p=(32,34),ta=0,ha=0,af=-4,eb=10,ab=4,eb2=10,lf=4,bf=6,lb=-4,bb=6)
def mk(base=None,**kw): q=dict(base or B);q.update(kw);return q
def walkp(n,amp,arm,base,bob=1,lo=0,b0=0,**kw):
    o=[]
    for i in range(n):
        t=2*math.pi*i/n;s=math.sin(t);c=math.cos(t);q=dict(base)
        q.update(lf=lo+amp*s,lb=lo*.4-amp*s,bf=b0+34*max(0,c),bb=b0+34*max(0,-c))
        if arm: q.update(af=-arm*s,ab=arm*s)
        if abs(s)>.7: q['p']=(q['p'][0],q['p'][1]+bob)
        q.update(kw);o.append(q)
    return o
dB=mk(ta=4,ha=14,af=8,eb=-30,ab=4,eb2=-25,pf=True,pb=True);fr=dict(pf=False,pb=False)
guard=mk(ta=4,ha=4,af=35,eb=105,ab=25,eb2=110,lf=20,bf=10,lb=-16,bb=8,**fr)
sq=mk(dB,p=(30,44),ta=26,ha=16,af=50,eb=30,ab=40,eb2=40,lf=70,bf=95,lb=66,bb=92,**fr)
DET=[('idle',[mk(dB,p=(32,34+k),ha=14+j) for k,j in((0,0),(0,2),(1,3),(1,1))],4),
 ('walk',walkp(8,24,0,dB),10),
 ('run',walkp(6,38,50,mk(ta=16,ha=2,eb=85,eb2=85,af=0,ab=0),bob=2),12),
 ('punch',[guard,mk(guard,ta=-8,af=-25,eb=110,lf=26,lb=-22),mk(guard,p=(35,35),ta=20,ha=8,af=92,eb=0,ab=15,eb2=115,lf=42,bf=14,lb=-30,bb=0),mk(guard,p=(35,35),ta=18,ha=8,af=96,eb=-4,ab=15,eb2=115,lf=42,bf=14,lb=-30,bb=0),guard],10),
 ('pickup_lamp',[mk(dB,af=10,eb=-10,ab=6,eb2=-10,**fr),mk(dB,p=(29,38),ta=35,ha=20,af=40,eb=-10,lf=38,bf=66,lb=-16,bb=30,**fr),
   mk(dB,p=(26,45),ta=70,ha=45,af=14,eb=-4,ab=10,eb2=0,lf=76,bf=90,lb=70,bb=85,**fr),
   mk(dB,p=(28,41),ta=40,ha=20,af=14,eb=50,ab=10,eb2=0,lf=50,bf=75,lb=40,bb=55,item='lamp',**fr),mk(dB,ta=4,af=10,eb=60,item='lamp',pf=False)],3),
 ('carry_lamp',walkp(8,24,0,mk(dB,af=10,eb=60,item='lamp',pf=False)),9),
 ('fix_lamp_post',[mk(dB,p=(32,33),ta=-4,ha=-28,af=150,eb=e,ab=140,eb2=-12,lf=6,lb=-6,item='wrench',**fr) for e in(-15,-35,-10,-40,-15,-30)],6),
 ('crouch_inspect',[sq,mk(sq,ta=30,ha=30)],3),
 ('hit',[mk(dB,ta=-12,ha=-22,af=40,ab=-30,**fr),mk(dB,p=(30,34),ta=-20,ha=-28,af=55,ab=-50,eb=-10,lf=10,lb=-12,**fr),mk(dB,ta=-6,ha=0,af=15,ab=-5,**fr)],8)]
tB=mk(ta=10,ha=0,af=-6,eb=14,ab=6,eb2=14);aim=mk(tB,ta=8,ha=2,af=88,eb=0,ab=60,eb2=20,lf=14,bf=6,lb=-12,bb=6,item='gun')
tq=mk(tB,p=(30,44),ta=35,ha=-10,af=40,eb=40,ab=30,eb2=40,lf=70,bf=95,lb=66,bb=92)
THIEF=[('idle',[mk(tB,p=(32,35+k),lf=14,bf=24,lb=-10,bb=18) for k in(0,0,1,0)],4),('walk',walkp(8,26,22,tB),10),
 ('sneak',walkp(8,14,12,mk(tB,p=(32,36),ta=30,ha=-10,eb=50,eb2=50),lo=30,b0=50),6),('run',walkp(6,38,50,mk(tB,ta=20,eb=85,eb2=85),bob=2),12),
 ('aim',[aim],1),('fire',[mk(aim,af=104,eb=-14,ta=2),mk(aim,af=96,eb=-6,ta=5),aim],12),('knocked_out',[M[0],M[3],M[4]],5),('crouch',[tq,mk(tq,ha=-20)],3)]
meta={}
for name,rows in(('detective',DET),('thief',THIEF)):
    sh=Image.new('RGBA',(64*8,64*len(rows)),(0,0,0,0));meta[name]={'cell':[64,64],'anchor':[32,61],'animations':{}}
    for r,(n,ps,fps) in enumerate(rows):
        for i,q in enumerate(ps): sh.paste(rig('det' if name=='detective' else 'thief',q),(i*64,r*64))
        meta[name]['animations'][n]={'row':r,'frames':len(ps),'fps':fps}
    sh.save(name+'_sheet.png')
json.dump(meta,open('animations.json','w'),indent=1)
c=Image.new('RGBA',(512*2,64*9),(40,50,55,255))
for i,n in enumerate(('detective','thief')):
    s=Image.open(n+'_sheet.png');c.alpha_composite(s,(512*i,0))
c.resize((c.width*2,c.height*2),Image.NEAREST).save('/home/claude/rigprev.png')
