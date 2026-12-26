import json
import sys

try:
    import numpy as np
except ImportError:
    sys.exit(42)


RATE = 8_000
HOP = 80
STEP = HOP / RATE


def activity(rms):
    floor = max(.006, float(np.max(rms))*.09, float(np.quantile(rms,.2))*2.2)
    ids = np.flatnonzero(rms >= floor)
    if not len(ids):
        return []
    groups = np.split(ids, np.flatnonzero(np.diff(ids)>12)+1)
    return [{'from':round(group[0]*STEP,3),'to':round((group[-1]+1)*STEP,3)}
            for group in groups if len(group)>=5][:100]


def spectral_onsets(samples):
    window_size = 320
    padded = np.pad(samples,(window_size//2,window_size//2))
    windows = np.lib.stride_tricks.sliding_window_view(padded,window_size)[::HOP]
    spectrum = np.abs(np.fft.rfft(windows*np.hanning(window_size)))
    compressed = np.log1p(14*spectrum)
    flux = np.maximum(np.diff(compressed,axis=0,prepend=compressed[:1]),0).mean(axis=1)
    threshold = max(.045, float(np.quantile(flux,.80))*2.7, float(np.max(flux))*.15)
    candidates = []
    for index in range(1,len(flux)-1):
        if flux[index]<threshold or flux[index]<flux[index-1] or flux[index]<=flux[index+1]:
            continue
        if candidates and index-candidates[-1]<8:
            if flux[index]>flux[candidates[-1]]:
                candidates[-1]=index
        else:
            candidates.append(index)
    return flux, np.asarray(candidates,dtype=int)


def rhythm(flux,candidates):
    if len(candidates)<5 or len(flux)*STEP<3:
        return None,0,[]
    impulse=np.zeros(len(flux))
    impulse[candidates]=np.sqrt(flux[candidates])
    pulse=np.convolve(impulse,[.24,.67,1,.67,.24],mode='same')
    energy=np.dot(pulse,pulse)
    if energy<=0:
        return None,0,[]
    ranked=[]
    for lag in range(29,101):
        strength=np.dot(pulse[:-lag],pulse[lag:])/energy
        preference=np.exp(-.4*abs(np.log(lag/50)))
        ranked.append((strength*preference,strength,lag))
    _,correlation,period=max(ranked)
    if correlation<.24:
        return None,round(float(correlation),2),[]
    offsets=np.arange(len(flux))%period
    phase=int(np.argmax(np.bincount(offsets,weights=pulse,minlength=period)))
    origin=phase+period*round((candidates[0]-phase)/period)
    ticks=np.arange(max(0,origin),candidates[-1]+period//3,period)
    found=[]
    for tick in ticks:
        near=candidates[abs(candidates-tick)<=max(3,int(period*.12))]
        if len(near):
            found.append(int(near[np.argmax(flux[near])]))
    confidence=float(correlation)*len(found)/max(1,len(ticks))
    if confidence<.28 or len(found)<4:
        return None,round(confidence,2),[]
    spacings=[right-left for left,right in zip(found,found[1:]) if right-left<period*1.4]
    effective=float(np.median(spacings)) if spacings else period
    return round(60/(effective*STEP),1),round(confidence,2),[round(index*STEP,3) for index in found[:2400]]


samples=np.frombuffer(sys.stdin.buffer.read(),dtype='<i2').astype(np.float32)/32768
usable=len(samples)//HOP*HOP
if not usable:
    print(json.dumps({'onsets':[],'beats':[],'tempo':None,'confidence':0,'activity':[]}))
else:
    flux,candidates=spectral_onsets(samples)
    tempo,confidence,beats=rhythm(flux,candidates)
    rms=np.sqrt(np.mean(samples[:usable].reshape(-1,HOP)**2,axis=1))
    print(json.dumps({'onsets':[{'at':round(index*STEP,3),'strength':round(float(flux[index]),3)}
                               for index in candidates[:2400]],
                      'beats':beats,'tempo':tempo,'confidence':confidence,'activity':activity(rms)}))
