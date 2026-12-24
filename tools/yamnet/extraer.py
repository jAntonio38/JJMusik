# Saca los pesos de yamnet.tflite a un archivo plano: por capa, pesos int8 + escala por canal + sesgo.
# El modelo: https://storage.googleapis.com/mediapipe-models/audio_classifier/yamnet/float32/1/yamnet.tflite
# Uso: pip install ai-edge-litert numpy; python3 extraer.py yamnet.tflite ../../static/ia/yamnet.bin
import sys
import numpy as np, struct
from ai_edge_litert.interpreter import Interpreter, OpResolverType
I=Interpreter(sys.argv[1],experimental_op_resolver_type=OpResolverType.BUILTIN_WITHOUT_DEFAULT_DELEGATES); I.allocate_tensors()
T={t['index']:t for t in I.get_tensor_details()}
get=lambda i:I.get_tensor(i)
out=[]; info=[]
def q(i): return T[i]['quantization_parameters']
for o in I._get_ops_details():
    n=o['op_name']; a=[i for i in o['inputs']]
    if n=='FULLY_CONNECTED' and T[a[1]]['shape'][1]==257:
        mel=get(a[1]).astype(np.float32); off=get(a[2]).astype(np.float32) if len(a)>2 and a[2]>=0 else np.zeros(64,np.float32)
        print('mel',mel.shape,'offset',off[:2]); continue
    if n not in('CONV_2D','DEPTHWISE_CONV_2D','FULLY_CONNECTED'): continue
    w=get(a[1]); b=get(a[2]); s=np.atleast_1d(q(a[1])['scales']).astype(np.float32); si=float(q(a[0])['scales'][0])
    oq=q(o['outputs'][0]); zp=int(oq['zero_points'][0]); so=float(oq['scales'][0])
    C=w.shape[3] if n=='DEPTHWISE_CONV_2D' else w.shape[0]
    s=np.broadcast_to(s,(C,)).copy(); bias=(b.astype(np.float64)*si*s).astype(np.float32)
    k={'CONV_2D':0,'DEPTHWISE_CONV_2D':1,'FULLY_CONNECTED':2}[n]
    info.append((k,)+tuple(w.shape)+(round((-128-zp)*so,3),round((127-zp)*so,2),tuple(T[a[0]]['shape']),tuple(T[o['outputs'][0]]['shape'])))
    out.append((k,w,s,bias))
for x in info: print(x)
win=None
for o in I._get_ops_details():
    if o['op_name']=='MUL':
        for i in o['inputs']:
            if list(T[i]['shape'])==[400]: win=get(i)
# Solo las clases que usa JJMusik (el mismo orden que CLASSES en helpers/introScan.ts).
KEEP=[0,1,2,3,5,12, 24,25,27,29,30,31,32, 132,133,134,135, 11,13,19,36,46,48,58,61,62,63,64,67, 277,280,282,283,288,294,300,301,302,316,321,329,337,348,352,353,382,383,390,420,421,426,435,453,454,460,463,475,485,498, 507,509,514,518,519, 494]
k,w,s,b=out[-1]; out[-1]=(k,w[KEEP],s[KEEP],b[KEEP])
print(len(KEEP),'clases')
with open(sys.argv[2],'wb') as f:
    f.write(b'JJYM'); f.write(struct.pack('<I',len(out)))
    f.write(mel.astype('<f4').tobytes()); f.write(np.float32(off[0]).tobytes())
    for k,w,s,b in out:
        # Pesos ordenados como los usa el motor: 1x1 → [entrada][salida]; 3x3 separable → [canal] al final.
        if k==0 and w.shape[1]==3: w2=w[:,:,:,0].transpose(1,2,0)           # h,w,out
        elif k==0: w2=w[:,0,0,:].T                                           # in,out
        elif k==1: w2=w[0]                                                   # h,w,ch
        else: w2=w.T                                                         # in,out
        f.write(struct.pack('<III',k,w2.shape[-1] if k!=0 or w.shape[1]==3 else w2.shape[1], w2.size)); f.write(s.astype('<f4').tobytes()); f.write(b.astype('<f4').tobytes()); f.write(w2.astype('i1').tobytes())
        pad=(-w2.size)%4; f.write(b'\0'*pad)
import os; print(os.path.getsize(sys.argv[2]))
