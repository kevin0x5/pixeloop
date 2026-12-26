import json
from hashlib import blake2s
from pathlib import Path
import sys
import wave

try:
    import numpy as np
except ImportError:
    sys.exit(42)


RATE = 48_000
MATERIALS = {'wood': (290, 25), 'metal': (910, 10), 'paper': (570, 40),
             'glass': (1370, 12), 'cloth': (150, 35), 'stone': (410, 31)}
REFLECTIONS = {'dry': (), 'room': ((.017, .16), (.033, .08)),
               'hall': ((.031, .22), (.064, .12), (.104, .07))}


def tone(freq, t):
    return np.sin(2 * np.pi * freq * t)


def colored_noise(count, rng, knot_spacing):
    knots = np.arange(0, count + knot_spacing, knot_spacing)
    return np.interp(np.arange(count), knots, rng.uniform(-1, 1, len(knots)))


def sound(kind, t, pitch, rng):
    n = len(t)
    if kind in ('note', 'bass'):
        hz = 440 * 2 ** ((pitch - 69) / 12)
        if kind == 'bass':
            return (.77*tone(hz,t)+.23*tone(hz*2,t))*np.exp(-1.8*t)
        return (tone(hz, t) + .22 * tone(2 * hz, t) + .10 * tone(3 * hz, t)) * (.6 + .4 * np.exp(-3*t)) / 1.32
    if kind == 'kick':
        phase = 47 * t + 72 * (1 - np.exp(-28*t)) / 28
        return np.sin(2*np.pi*phase) * np.exp(-12*t)
    if kind == 'snare':
        return (.69 * colored_noise(n, rng, 4) + .31 * tone(172, t)) * np.exp(-15*t)
    if kind == 'hat':
        noise = rng.uniform(-1, 1, n + 1)
        return .5 * np.diff(noise) * np.exp(-32*t)
    if kind == 'step':
        return (.59 * tone(82, t) + .35 * colored_noise(n, rng, 30)) * np.exp(-22*t)
    if kind == 'paper':
        rustle = colored_noise(n, rng, 9)
        return rustle * (.4 + .3 * tone(22, t)) * np.exp(-4*t)
    if kind == 'click':
        return (.65 * tone(540, t) + .35 * colored_noise(n, rng, 3)) * np.exp(-52*t)
    if kind == 'door':
        return (.6 * colored_noise(n, rng, 36) + .34 * tone(104, t)) * np.exp(-4*t)
    if kind == 'whoosh':
        return colored_noise(n, rng, 19) * np.sin(np.pi * np.linspace(0, 1, n))
    return (.67 * tone(660, t) + .23 * tone(880, t) + .10 * tone(1320, t)) * np.exp(-5*t)


def spatial_voice(event, t, rng):
    speed = event['speed']
    motion = t*speed
    signal = sound(event['kind'],motion,event['pitch'],rng)
    material = MATERIALS.get(event['material'])
    if material and event['role']=='foley':
        freq, decay = material
        body = (.8*tone(freq, motion)+.2*tone(freq*1.63, motion))*np.exp(-decay*motion)
        signal = .76*signal+.24*body
    distance = event['distance']
    if distance:
        blur = np.convolve(signal, np.hanning(35)/17, mode='same')
        signal = ((1-distance)*signal+distance*blur)/(1+2.4*distance)
    result = signal.copy()
    for seconds, gain in REFLECTIONS[event['space']]:
        delay = round(seconds*RATE)
        if delay < len(signal):
            result[delay:] += signal[:-delay]*gain
    return result


def main():
    source, target = map(Path, sys.argv[1:])
    plan = json.loads(source.read_text())
    fps = plan['fps']
    count = plan.get('samples', round(plan['frames'] * RATE / fps))
    result = []
    for role in plan['renderRoles']:
        events = [event for event in plan['events'] if event['role'] == role]
        channels = np.zeros((count, 2), dtype=np.float32)
        for event in events:
            start = event.get('startSample', round(event['frame'] * RATE / fps))
            end = (start + event['lengthSamples'] if 'lengthSamples' in event
                   else round((event['frame'] + event['lengthFrames']) * RATE / fps))
            if not 0 <= start < end <= count:
                raise ValueError('Invalid audio sample range')
            n = end - start
            t = np.arange(n) / RATE
            timing = (start,n) if role == 'music' else (event['frame'],event['lengthFrames'])
            fingerprint = json.dumps([event['kind'],*timing,event['pitch']]).encode()
            event_seed = int.from_bytes(blake2s(fingerprint,digest_size=4).digest(),'little')
            rng = np.random.default_rng([plan['seed'],event_seed])
            clean = spatial_voice(event,t,rng)
            fade_in = min(.012, n / RATE / 3)
            fade_out = min(.045, n / RATE / 3)
            edge = np.minimum(1, np.minimum(t/fade_in,(n-1-np.arange(n))/RATE/fade_out))
            angle = (event['pan'] + 1) * np.pi / 4
            voice = clean * edge * event['level']
            channels[start:end,0] += voice*np.cos(angle)
            channels[start:end,1] += voice*np.sin(angle)
        amplitude = np.abs(channels)
        peak = float(np.max(amplitude))
        # Constrain only the affected samples. Moving a cue must not change the gain of the rest of a stem.
        hot = amplitude > .30
        channels[hot] = np.sign(channels[hot])*(.30+.15*np.tanh((amplitude[hot]-.30)/.15))
        output_peak = float(np.max(np.abs(channels)))
        with wave.open(str(target/f'{role}.wav'),'wb') as wav:
            wav.setnchannels(2)
            wav.setsampwidth(2)
            wav.setframerate(RATE)
            wav.writeframes(np.rint(channels*32767).astype('<i2').tobytes())
        result.append({'role':role,'events':len(events),'peak':round(output_peak,4),
                       'trim':round(output_peak/peak if peak else 1,4),'limitedSamples':int(np.count_nonzero(hot))})
    print(json.dumps({'rate':RATE,'samples':count,'stems':result}))


if __name__ == '__main__':
    main()
