"""
Scores the volume leveler on real films (docs/volume-leveler.md, "Measuring it"). The truth is made by
script: dialogue from the subtitles, action and music from the YAMNet labels in .haptics-fixtures/films.
Run by run.sh. Per film and layout (ref/sin: the 5.1/stereo sound without the leveler), in LU over the
dialogue within 90 s: act/mus 50, 95, 99 = percentiles of the 0.4 s loudness; _over0/_over3 = percent of
the time above the dialogue, and more than 3 LU above; S95 = the 3 s loudness; D = dialogue LUFS;
spr = spread of speech.
"""
import struct, re, sys, os, glob, csv
import numpy as np
F=os.path.join(os.path.dirname(os.path.abspath(__file__)),'..','..','.haptics-fixtures','')
names=[r[2] for r in csv.reader(open(F+'yamnet/yamnet_class_map.csv',encoding='utf-8'))][1:]
ix=lambda *k:[names.index(x) for x in k]
SPEECH=ix('Speech','Conversation','Narration, monologue')
MUSIC=ix('Music','Song','Singing','Musical instrument')
ACTION=ix('Explosion','Gunshot, gunfire','Machine gun','Fusillade','Artillery fire','Boom','Bang','Smash, crash','Vehicle','Car','Engine','Helicopter','Roar','Whoosh, swoosh, swish','Thunder','Thunderstorm','Alarm','Screaming')
def load(p):
    b=open(p,'rb').read(); h=struct.unpack('>i',b[:4])[0]; c=b[4:4+h].decode().split(','); r=struct.unpack('>i',b[4+h:8+h])[0]
    a=np.frombuffer(b,'>f4',offset=8+h).reshape(len(c),r).astype(np.float32)
    return dict(zip([x.replace('com.glide.app.player.','') for x in c],a))
def t(s): h,m,x=s.replace(',','.').split(':'); return int(h)*3600+int(m)*60+float(x)
def smooth(x,n):  # trailing-centred mean over n blocks
    c=np.concatenate([[0],np.cumsum(x,dtype=np.float64)]); i=np.arange(len(x)); a=np.clip(i-n//2,0,None); b=np.clip(i+n-n//2,None,len(x)); return (c[b]-c[a])/(b-a)
lufs=lambda ms:-0.691+10*np.log10(np.maximum(ms,1e-10))
def labels(film,n0,off=0):
    """[n0] blocks from block [off] of the film."""
    return tuple(x[off:] for x in film_labels(film,off+n0))
def film_labels(film,n):
    """Per 10 ms: dialogue / action / music booleans."""
    sp=np.zeros(n,bool); near=np.zeros(n,bool); sung=np.zeros(n,bool)
    s=open(F+f'films/{film}.srt',encoding='utf-8',errors='replace').read()
    for m in re.finditer(r'(\d+:\d+:\d+[,.]\d+) --> (\d+:\d+:\d+[,.]\d+)[^\n]*\n(.*?)(?:\n\s*\n|\Z)',s,re.S):
        x=re.sub(r'<[^>]*>','',m[3]); note='♪' in x or '#' in x
        x=re.sub(r'\[[^\]]*\]|\([^)]*\)','',x)
        a,b=int(t(m[1])*100),int(t(m[2])*100)
        if note: sung[max(0,a-30):b+30]=True; continue
        if not re.search(r'\w',re.sub(r'^[A-Z .\-]+:','',x)): continue
        sp[max(0,a):b]=True; near[max(0,a-50):b+50]=True
    raw=open(F+f'films/{film}.sounds','rb').read(); k=struct.unpack('>i',raw[:4])[0]
    y=np.frombuffer(raw,np.uint8,offset=4).reshape(k,521)/255.
    j=np.clip(((np.arange(n)/100-0.49)/0.48).round().astype(int),0,k-1)
    S=y[:,SPEECH].max(1)[j]; M=y[:,MUSIC].max(1)[j]; A=y[:,ACTION].max(1)[j]
    speech=sp&(S>.5)&(M<.3)&(A<.2)
    quiet=~near&(S<.2)
    return speech, quiet&(A>.2)&(A>M), quiet&(M>.4)&(M>=A), quiet
def level_of_dialogue(ms400,speech,n):
    """Energy mean of dialogue within +-90 s, widened where there is little."""
    w=np.where(speech,ms400,0); out=np.full(n,np.nan)
    for half in (9000,30000,10**7):
        c=smooth(speech.astype(float),2*half); v=smooth(w,2*half); L=min(n,2*half)
        ok=np.isnan(out)&(c*L>1500); out[ok]=(v[ok]/c[ok])
    return lufs(out)
def score(d,col,film,lab=None):
    x=d[col]; n=len(x); sp,ac,mu,_=lab or labels(film,n)
    m=smooth(x,40); M=lufs(m); D=level_of_dialogue(m,sp,n); S=lufs(smooth(x,300)); e=M-D; es=S-D
    act=smooth(ac.astype(float),300)>.6; mus=smooth(mu.astype(float),300)>.8
    q=lambda v,p: float(np.percentile(v,p)) if len(v) else np.nan
    r=dict(D=np.nanmean(D[sp]))
    for k,mask,sm in(('act',ac,act),('mus',mu,mus)):
        r[k+'_min']=mask.sum()/6000; r[k+'50']=q(e[mask],50); r[k+'95']=q(e[mask],95); r[k+'99']=q(e[mask],99)
        r[k+'_over0']=100*np.mean(e[mask]>0); r[k+'_over3']=100*np.mean(e[mask]>3); r[k+'S95']=q(es[sm],95); r[k+'S99']=q(es[sm],99); r[k+'S0']=100*np.mean(es[sm]>0) if sm.any() else np.nan
    r['spr']=q(M[sp],90)-q(M[sp],10)
    return r
def table(dirs,cols=None,only=None):
    films=sorted(os.path.basename(p)[:-4] for p in glob.glob(dirs+'/*.f32')); res={}
    off={l.split()[0]:int(l.split()[1])*100 for l in open(dirs+'/off.txt')} if os.path.exists(dirs+'/off.txt') else {}
    for f in films:
        d=load(f'{dirs}/{f}.f32'); lab=labels(f,len(d['ref']),off.get(f,0))
        for c in (cols or [k for k in d if k in('ref','sin') or k.endswith((':51',':st'))]):
            if c in d: res.setdefault(c,{})[f]=score(d,c,f,lab)
    return films,res
def show(films,res,keys):
    for c in res:
        print('\n==',c); print(f"{'film':24}"+''.join(f'{k:>10}' for k in keys))
        for f in films:
            if f in res[c]: print(f'{f:24}'+''.join(f'{res[c][f][k]:10.1f}' for k in keys))
        print(f"{'MEAN':24}"+''.join(f'{np.nanmean([res[c][f][k] for f in res[c]]):10.1f}' for k in keys))
K=['D','act_min','act50','act95','act99','act_over0','act_over3','actS95','mus_min','mus50','mus95','mus99','mus_over0','mus_over3','musS95','musS99','spr']
if __name__=='__main__':
    films,res=table(sys.argv[1]); show(films,res,K)
