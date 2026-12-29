"""Builds src/suite/view/body/body-*.webp, the CT-based body behind the case suite's X-ray. See docs/BODY.md.

Not part of the app build: run it by hand in a folder that holds d/<subject>_ct.nii.gz and
d/<subject>_seg<path>segmentations_<mask>.nii.gz for subjects s0287 and s1380, then copy the files it writes.
Needs numpy, scipy, nibabel and pillow.
"""
import nibabel as nib,numpy as np,json
from scipy import ndimage as nd
# Lowest hip and highest femur point of each scan, mm from the bottom (measured from the dataset's masks).
HIP={'s0287':672.0,'s1380':54.0};FEMUR={'s0287':292.5,'s1380':0.0}
def seg(s,names):
    import glob
    o=None
    for n in names:
        for f in glob.glob(f'd/{s}_seg*_{n}.nii.gz'):
            m=np.asarray(nib.as_closest_canonical(nib.load(f)).dataobj)>0
            o=m if o is None else o|m
    return o
def prep(s):
    v=np.asarray(nib.as_closest_canonical(nib.load(f'd/{s}_ct.nii.gz')).dataobj).astype(np.float32)
    b=nd.binary_opening(v>-250,iterations=3)
    body=np.zeros_like(b)
    for z in range(v.shape[2]):   # largest pieces per slice, filled: removes table and wires
        l,n=nd.label(b[:,:,z])
        if n==0:continue
        c=np.bincount(l.ravel());c[0]=0
        for k in np.argsort(c)[::-1][:3]:
            if c[k]>max(400,c.max()*.12):body[:,:,z]|=nd.binary_fill_holes(l==k)
    lab,n=nd.label(body);c=np.bincount(lab.ravel());c[0]=0
    keep=np.isin(lab,[k for k in range(1,n+1) if c[k]>c.max()*.02]);body=nd.binary_dilation(keep,iterations=2)
    v[~body]=-1000
    bone=seg(s,['vertebrae_*','hip_*','sacrum','femur_*','skull'])
    ves=seg(s,['aorta','iliac_*','common_carotid*','brachio*','subclavian*','inferior_vena*','superior_vena*','portal*','pulmonary_vein','heart*','kidney*'])
    bd=nd.binary_dilation(bone,iterations=2)
    hot=(v>140)&~bd
    lab,n=nd.label(hot);seedl=np.unique(lab[nd.binary_dilation(ves,iterations=2)&hot]);seedl=seedl[seedl>0]
    sup=np.isin(lab,seedl)
    print(s,'suppress',sup.sum())
    # refuse components that contain ribs: keep only voxels near vessels or thin parts below the pelvis
    zc=HIP[s]/1.5
    zz=np.arange(v.shape[2])[None,None,:]
    near=nd.binary_dilation(ves,iterations=4)
    knee=(FEMUR[s]+45)/1.5
    sup=sup&(near|((zz<zc+40)&(zz>knee)))
    if s=='s0287':
        sup&=~((zz<knee)*np.ones_like(sup,bool))
    sup=nd.binary_dilation(sup,iterations=1)|nd.binary_dilation(ves,iterations=1)&~bone
    v[sup]=np.minimum(v[sup],45)
    if s=='s1380':
        # raised arms beside the head: keep the head and neck, fade the shoulders out over them
        for z in range(v.shape[2]):
            h=z*1.5; k=np.clip((h-548)/40,0,1)
            if k<=0: continue
            x=np.abs(np.arange(v.shape[0])*1.5-238); w=175-70*k
            f=1-np.clip((x-w)/28,0,1)
            v[:,:,z]=(v[:,:,z]+1000)*f[:,None]-1000
    np.save(f'{s}.npy',v.astype(np.int16));return v
for s in('s0287','s1380'):prep(s)

# Fuse the two scans on the simulator's grid and write the atlases.
from PIL import Image
S=1.75;X0,Y0,Z0=-230,-135,-896;NX,NY,NZ=263,163,853
a=np.load('s0287.npy').astype('f4');b=np.load('s1380.npy').astype('f4')
zs=Z0+np.arange(NZ)*S;xs=X0+np.arange(NX)*S;ys=Y0+np.arange(NY)*S
def slab(v,zc,xc,yc,sc):
    X,Y=np.meshgrid(xs,ys,indexing='ij')
    return nd.map_coordinates(v,[(xc-X/sc)/1.5,(yc-Y/sc)/1.5,np.full(X.shape,zc/1.5)],order=1,cval=-1000)
cA=lambda z:np.interp(z,[-600,-120,-57,-10,33,96,183,282,328],[197,197,205,212,217,205,188,173,177])
zB=lambda z:np.interp(z,[300,328,407,460,640],[500,526,605,658,838])
xB=lambda s:np.interp(s,[500,526,552,574,605,650],[269,266,257,249,242,238])
cB=lambda s:np.interp(s,[500,526,574,605],[246,248,268,275])
sB=lambda s:np.interp(s,[526,580],[1.1,1.0])
out=np.zeros((NX,NY,NZ),'f4');lo,hi=326,340
for k,z in enumerate(zs):
    w=np.clip((z-lo)/(hi-lo),0,1);t=0
    if w<1:t=t+(1-w)*slab(a,z+900,244,cA(z),1)
    if w>0:
        s=zB(z);t=t+w*slab(b,s,xB(s),cB(s),sB(s))
    out[:,:,k]=t
# neutral pelvis, a soft edge where the arms leave the field, and no step where the source scan was stitched
X,Y=np.meshgrid(xs,ys,indexing='ij')
for k,z in enumerate(zs):
    if -285<z<-170:
        e=(X/44)**2+((Y+70)/85)**2+((z+232)/50)**2; m=np.clip((1.6-e)/1.2,0,1)*.62*(1-np.clip((nd.gaussian_filter(out[:,:,k],1.5)-110)/60,0,1))
        out[:,:,k]=(out[:,:,k]+1000)*(1-m)-1000
    f=np.clip((z-270)/40,0,1)*np.clip((400-z)/40,0,1)
    if f>0:out[:,:,k]=(out[:,:,k]+1000)*(1-f*np.clip((np.abs(X)-165)/45,0,1))-1000
s0=nd.gaussian_filter1d(out,9,axis=2);wz=np.exp(-((zs+232)/16.)**2)[None,None,:]*(out<110);out=out*(1-wz)+s0*wz
# crisper bone, less noise in soft tissue
g=nd.gaussian_filter(out,.8);sh=out+.7*(out-nd.gaussian_filter(out,1.2));w=np.clip((g-120)/150,0,1);out=g*(1-w)+sh*w
mu=np.clip((out+1000)/1000,0,None);mu=mu+np.clip(out-130,0,None)/1000*.9
np.save('mu.npy',mu.astype('f2'));print(mu.max(),np.percentile(mu,99.9))
v8=np.clip(mu/3.2*255,0,255).round().astype('u1');v8[v8<2]=0
C,R=14,11;per=C*R;tot=0
import os,glob
for f in glob.glob('body-*.webp'):os.remove(f)
for i in range(0,NZ,per):
    A=np.zeros((R*NY,C*NX),'u1')
    for j in range(per):
        if i+j<NZ:A[(j//C)*NY:(j//C+1)*NY,(j%C)*NX:(j%C+1)*NX]=v8[:,:,i+j].T
    f=f'body-{i//per}.webp';Image.fromarray(A).convert('RGB').save(f,quality=88,method=6);tot+=os.path.getsize(f)
print('bytes',tot,A.shape)
