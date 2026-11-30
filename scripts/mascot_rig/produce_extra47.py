"""Render the four accessory-state atlases (snip/ring/gift/clock) as 6x6 640px webp sheets.

Sources: assets/mascot/3d/rig/** (defringed). Deps: numpy, Pillow, scipy. Output: build/extra-clips-640/.
Copies of the finished atlases ship in assets/mascot/3d/{snip,ring,gift,clock}-smooth.webp.
"""
import sys,math,json,pathlib
import numpy as np
from PIL import Image
sys.path.insert(0,str(pathlib.Path(__file__).resolve().parent))
from rig import Rig,unpremultiply,downsample
from states import SPECS
from build import Pose,BASE
ROOT=pathlib.Path(__file__).resolve().parents[2];OUT=ROOT/'build'/'extra-clips-640';OUT.mkdir(parents=True,exist_ok=True);RIGS=ROOT/'assets/mascot/3d/rig';CELL=640;N=36
def smooth(x):x=max(0,min(1,x));return x*x*(3-2*x)
def overshoot(x):
    x=max(0,min(1,x));return 1+2.7*math.pow(x-1,3)+1.7*math.pow(x-1,2)

def specfor(kind):
    if kind=='scissors-snip':
        s=json.loads(json.dumps(SPECS['success']))
        # card in his fist hand (screen left, held forward), scissors where the magnifier was
        s['layers']=[l for l in s['layers'] if l['name'] not in ('hand-fist','magnifier')]
        s['layers'].append({"name":"hand-coupon","file":"newparts/hand-coupon.png","width":300,"pivot_src":[1,831],"anchor":[455,610],"angle":8})
        s['layers'].append({"name":"scissors","file":"newparts/scissors.png","width":335,"pivot_src":[1,692],"anchor":[948,600]})
    elif kind=='bell-ring':
        s=json.loads(json.dumps(SPECS['greeting']))
        s['layers']=[l for l in s['layers'] if l['name']!='magnifier']
        s['layers'].append({"name":"bell","file":"newparts/bell.png","width":285,"pivot_src":[1,706],"anchor":[948,585]})
    elif kind=='gift-pop':
        s=json.loads(json.dumps(SPECS['success']))
        s['layers']=[l for l in s['layers'] if l['name']!='magnifier']
        # bury the raised fist's thin neck deeper so it reads as a paw on the body, not a lollipop
        for l in s['layers']:
            if l['name']=='hand-fist': l['anchor']=[502,668]; l.pop('centre',None); l.pop('pivot',None)
        s['layers'].append({"name":"gift","file":"newparts/gift.png","width":270,"pivot_src":[1,729],"anchor":[952,620]})
    elif kind=='clock-tap':
        s=json.loads(json.dumps(SPECS['greeting']))
        s['layers']=[l for l in s['layers'] if l['name']!='magnifier']
        s['layers'].append({"name":"clock","file":"newparts/clock.png","width":280,"pivot_src":[1,690],"anchor":[950,600]})
    s['window']={'x':145,'y':-195,'size':1200}
    return s

def pose(kind,rig,f):
    t=f/35
    if kind=='scissors-snip':
        # "clipped!": happy laugh, two quick snips (wrist rotation oscillation), card tilts
        p=Pose(rig,f,{'body','eyes-happy-left','eyes-happy-right','brow-left','brow-right','mouth','hand-coupon','scissors'})
        up=overshoot(t/.3)
        snip=0
        for c in (.42,.62):
            u=(t-c)/.09
            if 0<u<1: snip+=math.sin(2*math.pi*u)
        p.move('scissors',deg=-15+15*up+7*snip,dx=-8*abs(snip))
        p.move('hand-coupon',deg=8+3*abs(snip)-8*(1-up),dy=40*(1-up))
        return p.done(dy=-10*math.sin(math.pi*smooth(t/.3)),deg=1.2*math.sin(2*math.pi*t))
    if kind=='bell-ring':
        # reminder set: bell lifts high, rings with a damped swing, proud smile
        p=Pose(rig,f,BASE|{'bell','mouth-smile'})
        up=overshoot(t/.28)
        ring=math.sin(2*math.pi*3*t)*math.exp(-3*max(0,t-.3))*smooth((t-.25)/.1) if t>.25 else 0
        p.move('bell',dy=60-60*up-8*abs(ring),deg=14*ring)
        p.move(['brow-left-raised','brow-right-raised'],dy=-6*up)
        p.move(['pupil-left','pupil-right'],dx=10*up,dy=-8*up)
        p.blink(30)
        return p.done(deg=-1.5*up+2.5*ring)
    if kind=='gift-pop':
        # gift/promo added: box pops up from below with a hop, big laugh
        p=Pose(rig,f,{'body','eyes-happy-left','eyes-happy-right','brow-left','brow-right','mouth','hand-fist','gift'})
        up=overshoot(t/.32)
        hop=math.sin(math.pi*smooth((t-.12)/.45)) if .12<t<.57 else 0
        p.move('gift',dy=110-110*up,deg=-14+14*up+2*math.sin(2*math.pi*t)*up)
        p.move('hand-fist',deg=-8*hop,dy=-12*hop)
        return p.done(dy=-34*hop,deg=1.5*math.sin(2*math.pi*t)*up)
    # clock-tap: future-valid coupon; he glances at the clock, taps it twice, nods
    p=Pose(rig,f,BASE|{'clock','mouth-smile'})
    look=smooth(min(1,t/.25))
    tap=0
    for c in (.45,.65):
        u=(t-c)/.08
        if 0<u<1: tap+=math.sin(math.pi*u)
    nod=math.sin(math.pi*smooth((t-.78)/.18)) if t>.78 else 0
    p.move(['pupil-left','pupil-right'],dx=14*look,dy=-6*look)
    p.move(['brow-left-raised','brow-right-raised'],dy=-5*look)
    p.move('clock',dy=-9*tap,deg=3*tap+1.5*math.sin(2*math.pi*t))
    p.blink(26)
    return p.done(dy=5*nod,deg=2*look-2*nod)

if __name__=='__main__':
  import os
  only=os.environ.get('ONLY')
  kinds=[('scissors-snip',20,False),('bell-ring',18,False),('gift-pop',18,False),('clock-tap',16,True)]
  if only: kinds=[k for k in kinds if k[0]==only]
  for kind,fps,loop in kinds:
      spec=specfor(kind)
      rig=Rig(spec,1280/spec['window']['size'],RIGS)
      # Feather each held part's buried stub (left edge of its artwork) so the arm
      # emerges from the body as a gradient instead of a hard tonal cut.
      for lname,lw in (('scissors',335),('bell',285),('gift',270),('clock',280)):
          if lname in rig.layers:
              L=rig.layers[lname];hh,ww=L.rgba.shape[:2]
              fp=75*(ww/lw)
              r=np.clip(np.arange(ww)/fp,0,1);r=r*r*(3-2*r)
              L.rgba*=r[None,:,None].astype(np.float32)
      frames=[];folder=OUT/kind;folder.mkdir(exist_ok=True)
      for f in range(N):
          moves,hidden=pose(kind,rig,f);rgba=unpremultiply(downsample(rig.render(moves,hidden),CELL))
          # keep only the largest connected silhouette (kills resample specks)
          from scipy import ndimage
          lab,nc=ndimage.label(rgba[:,:,3]>10)
          if nc>1:
              sizes=ndimage.sum(rgba[:,:,3]>10,lab,range(1,nc+1))
              rgba=rgba.copy();rgba[lab!=(int(sizes.argmax())+1)]=0
          im=Image.fromarray(rgba);frames.append(im);im.save(folder/f'frame-{f:03d}.png')
          a=rgba[:,:,3];assert a[0].max()==0 and a[-1].max()==0 and a[:,0].max()==0 and a[:,-1].max()==0,f'{kind} frame {f} edge'
      atlas=Image.new('RGBA',(3840,3840))
      for f,im in enumerate(frames):atlas.alpha_composite(im,((f%6)*640,(f//6)*640))
      atlas.save(OUT/f'{kind}-atlas.webp',lossless=True,method=4,exact=True)
      frames[0].save(OUT/f'{kind}.webp',save_all=True,append_images=frames[1:],duration=round(1000/fps),loop=0 if loop else 1,lossless=True,method=3,exact=True)
      contact=Image.new('RGBA',(6*160,6*160),(245,244,240,255))
      for f,im in enumerate(frames):contact.alpha_composite(im.resize((160,160)),((f%6)*160,(f//6)*160))
      contact.convert('RGB').save(OUT/f'{kind}-contact.jpg',quality=92)
      print(kind,'done',flush=True)
