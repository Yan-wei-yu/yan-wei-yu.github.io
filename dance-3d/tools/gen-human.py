# 產生人物：python3 gen-human.py <makehuman-data 的 public/data> <target-list.json> <輸出資料夾>
# 素材來自 MakeHuman（核心素材 CC0），臉和身形是自己調的原創角色。
import json,os,sys,struct,numpy as np
from PIL import Image,ImageFilter
D,TL,OUT=sys.argv[1:4]
J=json.load(open(D+'/models/human_full_size.json')); V=np.array(J['vertices'],float).reshape(-1,3); NV=len(V)
names=json.load(open(TL))['targets']; names=list(names)
T=np.memmap(D+'/targets/targets.bin','<i2').reshape(-1,NV*3)
def order():
    for o in (sorted(names),names):
        d=np.abs(np.array(T[o.index('data/targets/nose/nose-point-up.target')])).reshape(-1,3).sum(1)
        if d.any() and V[d>0][:,1].min()>6: return o
ORD=order(); assert ORD
def add(n,w=1.):
    global V; k='data/targets/'+n+'.target'; V=V+np.array(T[ORD.index(k)],float).reshape(-1,3)*1e-3*w
M='macrodetails/'
add(M+'asian-male-young',.85); add(M+'caucasian-male-young',.15)
for m,w in(('averagemuscle',.45),('maxmuscle',.55)):
    for f,u in(('averageweight',.6),('minweight',.4)):
        add(f'{M}universal-male-young-{m}-{f}',w*u); add(f'{M}height/male-young-{m}-{f}-maxheight',w*u*.25); add(f'{M}proportions/male-young-{m}-{f}-idealproportions',w*u*.9)
for n,w in [('head/head-oval',.45),('head/head-scale-vert-less',.1),('chin/chin-width-min',.35),('chin/chin-triangle',.25),('nose/nose-width1-min',.4),('nose/nose-scale-horiz-decr',.35),('nose/nose-point-up',.2),('mouth/mouth-lowerlip-volume-inflate',.3),('mouth/mouth-angles-up',.25),('torso/torso-vshape-more',.35)]: add(n,w)
for s in 'lr':
    for n,w in [('eye-size-big',.35),('eye-height2-max',.3),('eye-bag-min',.4)]: add(f'eyes/{s}-{n}',w)
    add(f'cheek/{s}-cheek-volume-deflate',.25)
JP=J['metadata']['joint_pos_idxs']; joint=lambda n:V[JP[n]].mean(0)
BN=[b['name'] for b in J['bones']]
S='LR'; JA={}
JA['hips']=(joint('upperleg01.L____head')+joint('upperleg01.R____head'))/2+[0,.45,0]
JA['spine']=joint('spine03____head')*.7+joint('spine04____head')*.3; JA['chest']=joint('spine02____head')*.45+joint('spine01____head')*.55; JA['neck']=joint('neck01____head'); JA['head']=joint('head____head')
FN={'th':1,'ix':2,'md':3,'rg':4,'pk':5}
for s in S:
    JA['clav'+s]=joint(f'clavicle.{s}____head'); JA['arm'+s]=joint(f'upperarm01.{s}____head'); JA['fore'+s]=joint(f'lowerarm01.{s}____head'); JA['hand'+s]=joint(f'wrist.{s}____head')
    for f,i in FN.items():
        for k in range(3): JA[f'{f}{k}{s}']=joint(f'finger{i}-{k+1}.{s}____head')
        JA[f'{f}3{s}']=joint(f'finger{i}-3.{s}____tail')
    JA['thigh'+s]=joint(f'upperleg01.{s}____head'); JA['shin'+s]=joint(f'lowerleg01.{s}____head'); JA['foot'+s]=joint(f'foot.{s}____head'); JA['toe'+s]=(joint(f'toe2-1.{s}____head')+joint(f'toe3-1.{s}____head'))/2
# 骨頭對應（權重, 目標骨）
MAP={}
def mp(n,*t): MAP[n]=t
for n in BN:
    b=n.replace('____head',''); s=b[-1] if b[-2:] in('.L','.R') else ''; c=b[:-2] if s else b
    if c in('root','pelvis','spine05'): t=[('hips',1)]
    elif c=='spine04': t=[('hips',.5),('spine',.5)]
    elif c=='spine03': t=[('spine',1)]
    elif c=='spine02': t=[('spine',.35),('chest',.65)]
    elif c in('spine01','breast'): t=[('chest',1)]
    elif c=='neck01': t=[('chest',.35),('neck',.65)]
    elif c=='neck02': t=[('neck',1)]
    elif c=='neck03': t=[('neck',.5),('head',.5)]
    elif c=='clavicle': t=[('clav'+s,1)]
    elif c=='shoulder01': t=[('hSho'+s,1)]
    elif c=='upperarm01': t=[('twA'+s,1)]
    elif c=='upperarm02': t=[('arm'+s,1)]
    elif c=='lowerarm01': t=[('fore'+s,1)]
    elif c=='lowerarm02': t=[('twF'+s,1)]
    elif c=='wrist' or c.startswith('metacarpal'): t=[('hand'+s,1)]
    elif c.startswith('finger'): i,k=c[6:].split('-'); t=[({'1':'th','2':'ix','3':'md','4':'rg','5':'pk'}[i]+str(int(k)-1)+s,1)]
    elif c=='upperleg01': t=[('twT'+s,1)]
    elif c=='upperleg02': t=[('thigh'+s,1)]
    elif c.startswith('lowerleg'): t=[('shin'+s,1)]
    elif c=='foot': t=[('foot'+s,1)]
    elif c.startswith('toe'): t=[('toe'+s,1)]
    else: t=[('head',1)]
    mp(n,*t)
BONES=json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)),'bones.json'))); BI={b:i for i,b in enumerate(BONES)}
PAIR=[]
for s in S: PAIR+=[('clav'+s,'twA'+s,'hSho'+s),('arm'+s,'fore'+s,'hElb'+s),('twF'+s,'hand'+s,'hWri'+s),('hips','twT'+s,'hHip'+s),('thigh'+s,'shin'+s,'hKne'+s),('shin'+s,'foot'+s,'hAnk'+s)]
def weights(j):
    k=j.get('influencesPerVertex',4); W=np.array(j['skinWeights']).reshape(-1,k); I=np.array(j['skinIndices']).reshape(-1,k); A=np.zeros((len(W),len(BONES)))
    for i in range(k):
        for b in np.unique(I[:,i]):
            q=np.where(I[:,i]==b)[0]
            for t,w in MAP[BN[b]]: A[q,BI[t]]+=W[q,i]*w
    for a,b,h in PAIR:
        m=np.minimum(A[:,BI[a]],A[:,BI[b]]); A[:,BI[a]]-=m; A[:,BI[b]]-=m; A[:,BI[h]]+=2*m
    ix=np.argsort(-A,1)[:,:4]; w=np.take_along_axis(A,ix,1); w/=w.sum(1,keepdims=True)+1e-9
    q=np.floor(w*255).astype(int); q[:,0]+=255-q.sum(1); return ix.astype('u1'),q.astype('u1')
def quads(j):
    f=j['faces']; o=[];i=0
    while i<len(f):
        t=f[i]; n=4 if t&1 else 3; p=i+1; v=f[p:p+n]; p+=n; m=0
        if t&2: m=f[p]; p+=1
        if t&4: p+=1
        uv=f[p:p+n] if t&8 else [0]*n
        if t&8: p+=n
        assert t in(10,11),t
        o.append((v,uv,m)); i=p
    return o
def proxy(p):
    j=json.load(open(f'{D}/proxies/{p}/{p.split("/")[-1]}.json')); R=np.array(j['ref_vIdxs']); W=np.array(j['weights']); O=np.array(j['offsets']); return j,(V[R]*W[...,None]).sum(1)+O
def smooth(P,F,k):
    if not k: return P
    nb=[set() for _ in P]
    for v,_,_ in F:
        for a in range(len(v)): nb[v[a]].add(v[a-1]); nb[v[a-1]].add(v[a])
    for _ in range(k): P=.5*P+.5*np.array([P[list(n)].mean(0) if n else P[i] for i,n in enumerate(nb)])
    return P
parts=[]
def emit(name,P,F,j,keep=None,uvf=None):
    uv=np.array(j['uvs'][0]).reshape(-1,2); N=np.zeros_like(P)
    for v,_,_ in F:
        n=np.cross(P[v[2]]-P[v[0]],P[v[-1]]-P[v[1]]); N[v]+=n
    N/=np.linalg.norm(N,axis=1,keepdims=True)+1e-12
    si,sw=weights(j); mp_={}; idx=[]; vs=[];us=[]
    for v,t,m in F:
        if keep and not keep(v,m): continue
        q=[]
        for a,b in zip(v,t):
            if (a,b) not in mp_: mp_[(a,b)]=len(vs); vs.append(a); us.append(b)
            q.append(mp_[(a,b)])
        idx+= [q[0],q[1],q[2]]+([q[0],q[2],q[3]] if len(q)==4 else [])
    parts.append(dict(name=name,P=P[vs],N=N[vs],uv=uv[us],si=si[vs],sw=sw[vs],idx=np.array(idx))); print(name,len(vs),len(idx)//3)
def comps(F,n):
    r=list(range(n))
    def f(a):
        while r[a]!=a: r[a]=r[r[a]]; a=r[a]
        return a
    for v,_,_ in F:
        for a in v[1:]: r[f(a)]=f(v[0])
    return np.array([f(a) for a in range(n)])
bodyF=quads(J); mats=[m['DbgName'] for m in J['materials']]
suit,SP=proxy('clothes/male_casualsuit01'); SF=quads(suit); C=comps(SF,len(SP))
hide=np.array(suit['metadata']['deleteVerts'])>0; print('hide',hide.sum(),len(hide))
shoes,HP=proxy('clothes/shoes06'); HF=quads(shoes)
hide2=np.array(shoes['metadata']['deleteVerts'])>0; hd=hide|hide2
np.savez(OUT+'/dbg.npz',V=V,SP=SP,C=C,HP=HP)
low=V[JP['foot.L____head']].mean(0)[1]
suv=np.array(suit['uvs'][0]).reshape(-1,2)
def reg(t):
    x,y=suv[t].mean(0); y=1-y
    if (x<.31 and y<.31) or (x>.71 and y<.2): return 'shoe'
    return 'pants' if .35<x<.705 and (y<.49 or x<.69) else 'shirt'
RG={tuple(v):reg(t) for v,t,_ in SF}
hy=JA['hips'][1]
for v,t,_ in SF:
    if RG[tuple(v)]=='shirt' and SP[v][:,1].max()<hy+.55 and np.abs(SP[v][:,0]).max()<.6: RG[tuple(v)]='pants'

belly=JA['hips'][1]
sx=np.abs(V[:,0]); hd|=(sx>1.05)&(V[:,1]>JA['chest'][1])&(sx<JA['armL'][0]*1.5)&(V[:,1]<JA['neck'][1]+.4)
# 襯衫底下看不到的皮膚拿掉，動作大的時候才不會穿出來；開口旁邊留一圈
SN=np.zeros_like(SP); shirtF=[v for v,t,_ in SF if RG[tuple(v)]=='shirt']
for v in shirtF: SN[v]+=np.cross(SP[v[2]]-SP[v[0]],SP[v[-1]]-SP[v[1]])
sh=np.array(sorted({a for v in shirtF for a in v})); n_=SN[sh]/(np.linalg.norm(SN[sh],axis=1,keepdims=True)+1e-12); cov=np.zeros(len(V),bool)
bv=np.array(sorted({a for f in bodyF if mats[f[2]]=='body' for a in f[0]}))
for a in bv:
    if not JA['hips'][1]-1<V[a,1]<JA['neck'][1]+1.2: continue
    q=SP[sh]-V[a]; i=np.argmin((q**2).sum(1)); up=q[i]@n_[i]; lat=np.linalg.norm(q[i]-up*n_[i]); cov[a]=up>0 and lat<.35 and up<1.5
nbr={}
for f in bodyF:
    for a in f[0]: nbr.setdefault(a,set()).update(f[0])
wr=np.minimum(np.linalg.norm(V-JA['handL'],axis=1),np.linalg.norm(V-JA['handR'],axis=1))>1.2
print('cov',(cov&wr&~hd).sum()); hd|=cov&wr
emit('skin',V,[f for f in bodyF if mats[f[2]]=='body'],J,keep=lambda v,m:not all(hd[a] for a in v))
json.dump([[suv[a].tolist() for a in t] for v,t,_ in SF if RG[tuple(v)]=='pants'],open(OUT+'/pants.json','w'))
emit('shirt',SP,SF,suit,keep=lambda v,m:RG[tuple(v)]=='shirt')
emit('pants',SP,SF,suit,keep=lambda v,m:RG[tuple(v)]=='pants')
for s,k in(('L',1),('R',-1)): emit('shoe'+s,HP,HF,shoes,keep=lambda v,m:HP[v[0],0]*k>0 and HP[v][:,1].min()<low+.35)
# 瀏海：一束一束貼著頭型往前垂，尾端收尖，長度到眉毛上緣
def fringe(HP_):
    rg=np.random.default_rng(11); eL,eR=joint('eye.L____head'),joint('eye.R____head'); E=(eL+eR)/2; C=E+[0,.30,-.95]
    pts=np.r_[V[bv],HP_]; pts=pts[(pts[:,1]>E[1]-1.0)]; Q=pts-C; r_=np.linalg.norm(Q,axis=1); U_=Q/r_[:,None]
    def rad(d): c=U_@d; w=c>np.cos(np.radians(9)); return np.sort(r_[w])[-6:].mean() if w.sum()>6 else np.nan
    dirn=lambda ph,el:np.array([np.sin(ph)*np.cos(el),np.sin(el),np.cos(ph)*np.cos(el)])
    PS=[];US=[];FA=[];NN=[]; SEG=8
    for layer,(cnt,span,el0,lift,down) in enumerate(((32,80,55,.03,.0),(28,78,64,.045,.04),(24,68,73,.055,.09))):
        for i in range(cnt):
            p0=np.radians(-span+2*span*(i+.5)/cnt+rg.normal()*1.6); side=min(1,max(0,(abs(np.degrees(p0))-38)/30))
            tipy=E[1]+.07+down+rg.normal()*.08-side*.24+.05*np.exp(-((np.degrees(p0)-16)/9)**2); sw=np.radians((-11 if np.degrees(p0)<16 else 9)+rg.normal()*7)*(1-side*.75); wd=.155*rg.uniform(.7,1.2)
            R0=1.2; et=np.arcsin(np.clip((tipy-C[1])/R0,-.95,.95)); e0=np.radians(el0+rg.normal()*3); row=[]
            for a in range(SEG+1):
                t=a/SEG; ph=p0+sw*t*t; el=e0+(et-e0)*t; dd=dirn(ph,el); R=rad(dd); row.append((dd,ph,el,R,t))
            Rs=np.array([q[3] for q in row]); Rs=np.where(np.isfinite(Rs),Rs,np.nanmedian(Rs)); Rs=np.convolve(np.r_[Rs[0],Rs,Rs[-1]],[.25,.5,.25],'valid')
            b=sum(len(x) for x in PS)
            ctr=np.array([C+q[0]*(Rk+lift*(1-.6*side)*np.sin(np.pi*min(1,q[4]*.85))+.03-.09*max(0,1-q[4]*3.2)) for q,Rk in zip(row,Rs)]); tan=np.gradient(ctr,axis=0)
            vv=[]
            for (dd,ph,el,_,t),c,tg in zip(row,ctr,tan):
                sd=np.cross(tg,dd); sd/=np.linalg.norm(sd); h_=wd*(1-.55*t**1.6); vv+=[c-sd*h_-dd*.035,c+dd*.02,c+sd*h_-dd*.035]
            PS.append(np.array(vv)); fl=rg.random()<.5; ux=rg.integers(0,4)*.055
            for a in range(SEG+1):
                for m in range(3): US.append((ux+(.002+.051*((2-m if fl else m)/2)),1-(.01+.38*a/SEG)))
            for a in range(SEG):
                for m in range(2): q=b+a*3+m; FA.append(((q,q+1,q+4,q+3),(q,q+1,q+4,q+3),0))
    P_=np.concatenate(PS); N=np.zeros_like(P_)
    for v,_,_ in FA: N[list(v)]+=np.cross(P_[v[2]]-P_[v[0]],P_[v[3]]-P_[v[1]])
    N/=np.linalg.norm(N,axis=1,keepdims=True)+1e-12; o_=((P_-C)*N).sum(1)<0; N[o_]*=-1
    si=np.zeros((len(P_),4),'u1'); sw_=np.zeros((len(P_),4),'u1'); si[:,0]=BI['head']; sw_[:,0]=255; idx=[]
    for v,_,_ in FA: idx+=[v[0],v[1],v[2],v[0],v[2],v[3]]
    FR.append(dict(P=P_,N=N,uv=np.array(US),si=si,sw=sw_,idx=np.array(idx)))
FR=[]
for n,p in(('hair','hair/'+(sys.argv[4] if len(sys.argv)>4 else 'short02')),('brow','eyebrows/eyebrow001'),('eye','eyes/HighPolyEyes')):
    j,P=proxy(p); F=quads(j)
    if n=='eye':  # 角膜那層是透明的，拿掉
        U=np.array(j['uvs'][0]).reshape(-1,2); F=[f for f in F if not(U[f[1]][:,0].min()>.84 and U[f[1]][:,1].max()<.16)]
    if n=='hair':
        Eh=joint('eye.L____head'); Nh=np.zeros_like(P)
        for v,_,_ in F: Nh[v]+=np.cross(P[v[2]]-P[v[0]],P[v[-1]]-P[v[1]])
        Nh/=np.linalg.norm(Nh,axis=1,keepdims=True)+1e-9; P=P+Nh*(.085*np.clip((P[:,1]-Eh[1]-.1)/.6,0,1))[:,None]; fringe(P)
    emit(n,P,F,j)
h_=next(p for p in parts if p['name']=='hair'); f_=FR[0]; h_['idx']=np.r_[h_['idx'],f_['idx']+len(h_['P'])]
for q in('P','N','uv','si','sw'): h_[q]=np.concatenate([h_[q],f_[q].astype(h_[q].dtype)])
LV=V.copy(); ec={s:JA0 for s,JA0 in(('L',joint('eye.L____head')),('R',joint('eye.R____head')))}
lash=[i for i,m in enumerate(mats) if 'eyelashes' in m]; emit('lash',V,[f for f in bodyF if f[2] in lash and np.mean([V[a][1] for a in f[0]])>ec['L'][1]+.02],J)
# 單位換成公尺，鞋底放在 y=0
leg=np.linalg.norm(JA['shinL']-JA['thighL'])+np.linalg.norm(JA['footL']-JA['shinL']); k=.80/leg; y0=HP[:,1].min()
print('scale',k,'height',(parts[0]['P'][:,1].max()-y0)*k,'leg',leg*k)
fix=lambda p:(np.asarray(p)-[0,y0,0])*k
JA={n:fix(p).round(5).tolist() for n,p in JA.items()}
json.dump(JA,open(OUT+'/joints.json','w')); hdr=[]; blob=b''
def put(a):
    global blob; o=len(blob); b=a.tobytes(); blob+=b+b'\0'*(-len(b)%4); return o
for p in parts:
    P=np.round(fix(p['P'])*16000).astype('<i2'); n=np.c_[np.round(p['N']*127),np.zeros(len(P))].astype('i1'); assert len(P)<65536
    uv=np.round(np.clip(p['uv'],0,1)*65535).astype('<u2')
    hdr.append(dict(name=p['name'],n=len(P),ni=len(p['idx']),p=put(P),nn=put(n),uv=put(uv),si=put(p['si']),sw=put(p['sw']),i=put(p['idx'].astype('<u2'))))
h=json.dumps(hdr,separators=(',',':')).encode(); h+=b' '*(-len(h)%4)
open(OUT+'/body.bin','wb').write(struct.pack('<I',len(h))+h+blob); print('bin',len(blob))
