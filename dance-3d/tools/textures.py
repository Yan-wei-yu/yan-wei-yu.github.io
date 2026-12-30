# 貼圖：放大、換色、加皮膚細節，輸出 webp
import sys,numpy as np
from PIL import Image,ImageFilter
D,OUT=sys.argv[1:3]; BR='001'; HR=sys.argv[3] if len(sys.argv)>3 else 'short02'; P=D+'/proxies/'
rng=np.random.default_rng(3)
def up(I,n): return I.resize((n,n),Image.LANCZOS)
def arr(I): return np.asarray(I).astype(float)/255
def out(a,n,q=86): Image.fromarray((np.clip(a,0,1)*255).astype('u1')).save(f'{OUT}/{n}.webp',quality=q,method=6)
def noise(n,s,seed=0):
    r=np.random.default_rng(seed).normal(size=(n,n)); I=Image.fromarray(((r-r.min())/(r.max()-r.min())*255).astype('u1')).filter(ImageFilter.GaussianBlur(s)); a=arr(I); return (a-a.mean())/a.std()
sk=arr(up(Image.open(D+'/skins/young_asian_male/textures/young_lightskinned_male_diffuse3.png').convert('RGB'),1024).filter(ImageFilter.UnsharpMask(2,60,0)))
sk=np.clip(sk+ (noise(1024,.8,1)*.008)[...,None]*[1,.95,.9],0,1)
lo=arr(Image.fromarray((sk*255).astype('u1')).filter(ImageFilter.GaussianBlur(26))); mi=arr(Image.fromarray((sk*255).astype('u1')).filter(ImageFilter.GaussianBlur(5))); sk=np.clip(sk-(mi-lo)*.35,0,1); m=sk.mean((0,1)); sk=sk**[.88,.90,.90]; sk=np.clip((sk-.5)*1.04+.5,0,1); out(sk,'skin',84)
C=P+'clothes/male_casualsuit01/textures/male_casualsuit01_'
df=arr(up(Image.open(C+'diffuse.png').convert('RGB'),1024)); ao=arr(up(Image.open(C+'ao.png').convert('RGB'),1024)).mean(2)
l=df.mean(2); yy,xx=np.mgrid[0:1024,0:1024]/1024.
import json; from PIL import ImageDraw
mk=Image.new('L',(1024,1024)); dr=ImageDraw.Draw(mk)
for q in json.load(open(OUT+'/pants.json')): dr.polygon([(x*1024,(1-y)*1024) for x,y in q],fill=255)
pants=np.asarray(mk.filter(ImageFilter.MaxFilter(7)))>0
sl=l-np.asarray(Image.fromarray((l*255).astype('u1')).filter(ImageFilter.GaussianBlur(24)))/255.
shirt=np.clip(.90+sl*1.6,0,1)*(.42+.58*ao); c=np.stack([shirt*.985,shirt*.985,shirt],2)
pl=np.clip(.045+l*.16,0,1)*(.5+.5*ao); pc=np.stack([pl*.98,pl,pl*1.12],2); c[pants]=pc[pants]; out(c,'suit',84)
Image.open(C+'normal.png').convert('RGB').resize((1024,1024),Image.LANCZOS).save(OUT+'/suitn.webp',quality=88,method=6)
h=Image.open(P+'hair/'+HR+'/textures/'+HR+'_diffuse.png').convert('RGBA'); h=arr(up(h,1024)); hl=h[...,:3].mean(2); hl=hl/ max(hl[h[...,3]>.9].max(),1e-3)
hc=np.stack([.035+hl*.60,.026+hl*.46,.022+hl*.38],2); out(np.dstack([hc,h[...,3]]),'hair',88)
b=arr(up(Image.open(P+'eyebrows/eyebrow'+BR+'/textures/eyebrow'+BR+'.png').convert('RGBA'),256)); out(np.dstack([np.full((256,256,3),[.07,.05,.045]),np.clip(b[...,3]*1.35,0,1)]),'brow',90)
e=arr(up(Image.open(P+'eyes/HighPolyEyes/textures/brown_eye.png').convert('RGB'),512)); r=np.clip((e[...,0]-e[...,1]-.12)*5,0,1)[...,None]; e=e*(1-r)+(e.mean(2,keepdims=True)*[.95,.62,.42]*1.1)*r; out(np.clip(e*1.03,0,1),'eye',88)
Image.open(P+'clothes/shoes06/textures/shoes06_diffuse.png').convert('RGB').resize((512,512)).save('/tmp/sh.png')
