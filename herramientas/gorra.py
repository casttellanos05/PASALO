# Pone gorra de cartero a Marcelino (copias de CastelKids) y arma los iconos.
import numpy as np, math
from PIL import Image, ImageDraw, ImageFilter
O='C:/Users/iragu/Downloads/claude castelkids/2_Codigo_fuente/public/img/animales/marcelito_%s_%d.png'
for e in ('espera','feliz','error'):
  for k in range(1,6):
    im=Image.open(O%(e,k)).convert('RGBA'); a=np.array(im).astype(float); r,g,b,al=[a[...,i] for i in range(4)]
    m=(al>60)&(r-g>75)&(g<105)&(b<100)
    z=Image.fromarray((m*255).astype('uint8')).filter(ImageFilter.MaxFilter(5)).filter(ImageFilter.MinFilter(5))
    z=z.point(lambda v:255 if v>128 else 0)
    ys,xs=np.nonzero(np.array(z)); t=int(np.argmin(ys)); ImageDraw.floodfill(z,(int(xs[t]),int(ys[t])),100)   # la gorra es lo rojo de más arriba
    reg=np.array(z)==100
    sua=np.array(Image.fromarray((reg*255).astype('uint8')).filter(ImageFilter.MaxFilter(5)).filter(ImageFilter.GaussianBlur(.8)))/255
    rojo=np.clip((r-g-35)/50,0,1)*sua
    lum=np.clip(r/215,0,1.15)
    for i,c in enumerate((38,72,150)): a[...,i]=a[...,i]*(1-rojo)+np.clip(c*lum**1.5,0,255)*rojo
    im=Image.fromarray(a.clip(0,255).astype('uint8'))
    yy,xx=np.nonzero(reg); cx,cy=xx.mean(),yy.mean(); w,v=np.linalg.eigh(np.cov(np.vstack([xx-cx,yy-cy]))); d=v[:,1]
    if d[0]<0:d=-d
    ang=math.atan2(d[1],d[0]); ancho=(xx-cx)*d[0]+(yy-cy)*d[1]; W=ancho.max()-ancho.min()
    S=4; L=int(W*S*1.3); ins=Image.new('RGBA',(L,L)); q=ImageDraw.Draw(ins); c=L/2; u=W*S/100
    def R(x0,y0,x1,y1,**z): q.rounded_rectangle([c+x0*u,c+y0*u,c+x1*u,c+y1*u],**z)
    R(-17,-21,17,6,radius=int(4*u),fill='#ffc928',outline='#b87900',width=int(2.2*u))
    q.line([(c-15*u,c-18*u),(c,c-5*u),(c+15*u,c-18*u)],fill='#b87900',width=int(2.6*u),joint='curve')
    ins=ins.rotate(-math.degrees(ang),resample=Image.BICUBIC).resize((L//S,L//S),Image.LANCZOS)
    capa=Image.new('RGBA',im.size); capa.paste(ins,(int(cx-L/S/2),int(cy-L/S/2))); im=Image.alpha_composite(im,capa)
    im.save(f'img/m/{e}_{k}.webp',quality=88,method=6)
# Logo: solo la cara del gatito. El del cel lleva fondo liso (iOS no acepta transparencia).
m=Image.open('img/m/feliz_4.webp').convert('RGBA').crop((78,14,348,214)); m=m.crop(m.getbbox())
def logo(s,fondo,por):
  f=Image.new('RGBA',(1024,1024),fondo); k=1024*por/max(m.size); c=m.resize((int(m.width*k),int(m.height*k)),Image.LANCZOS)
  f.alpha_composite(c,((1024-c.width)//2,1024-c.height)); return f.resize((s,s),Image.LANCZOS)
for s in (192,512): logo(s,'#fff3d9',.8).convert('RGB').save(f'icons/icon-{s}.png')
logo(256,(0,0,0,0),1).save('icons/gatito.png')
logo(256,(0,0,0,0),1).save('icons/gatito.ico',sizes=[(16,16),(32,32),(48,48),(64,64),(128,128),(256,256)])
logo(1024,(0,0,0,0),.92).save('icons/gatito.icns')
o=Image.new('RGB',(1500,900),'#9cc')
for r,e in enumerate(('espera','feliz','error')):
  for k in range(5): x=Image.open(f'img/m/{e}_{k+1}.webp').convert('RGBA').resize((300,300)); o.paste(x,(k*300,r*300),x)
x=Image.open('icons/icon-192.png');o.paste(x,(0,300));o.save('C:/Users/iragu/AppData/Local/Temp/claude/s/442774120944/scratchpad/marce.png')
