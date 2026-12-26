// A cue starts at the contact sample. Its body, rebound and early reflections
// remain part of that cue when an editor moves it on the timeline.
const tau = 2 * Math.PI;
const hz = pitch => 440 * 2 ** ((pitch - 69) / 12);
const accents = new Map([
  ['click','click'], ['reading','tick'], ['press','click'], ['result','chime'], ['branch','tick'], ['merge','impact'],
  ['flag','tick'], ['deduplicate','click'], ['extract','shimmer'], ['drop','click'],
  ['export','chime'], ['baseline','tick'], ['handoff','tick'],
]);

export function mixAction({ L, R, N, sampleRate: rate, cue, level }) {
  const { kind, semantic, pitch, material, impulse } = cue;
  const solid = kind === 'knock' && (material === 'wood' || material === 'metal');
  if (!solid && (!accents.has(semantic) || accents.get(semantic) !== kind)) return false;
  const start = Math.round(cue.at * rate);
  // Keep the noise local to this hit. Inserting another event must not
  // change the surface texture of all the later contacts.
  let seed = (pitch * 16384 + 2017 + (impulse ?? level) * 65535) >>> 0;
  const noise = () => ((seed = (Math.imul(1664525,seed) + 1013904223) >>> 0) / 2147483648 - 1);
  const length = Math.min(N - start, Math.ceil(rate * (solid ? .43 : .58)));
  if (length <= 0) return true;
  const body = new Float32Array(length);
  function mode(at, frequency, amount, decay, attack = .0006) {
    if (frequency > rate * .455) return;
    const from = Math.round(at * rate), end = Math.min(length, from + Math.ceil(rate * 10 / decay));
    for (let i = from; i < end; i++) {
      const t = (i - from) / rate;
      body[i] += amount * Math.sin(tau * frequency * t) * Math.exp(-t * decay) * Math.min(1, t / attack);
    }
  }
  function tap(at, f, volume, hardness = 1) {
    const from = Math.round(at * rate);
    let low = 0;
    for (let i = from; i < Math.min(length, from + .04 * rate); i++) {
      const t = (i - from) / rate;
      low += Math.min(1, 14000 / rate) * (noise() - low);
      body[i] += low * volume * hardness * 1.55 * Math.exp(-420 * t) * Math.min(1, t * 4800);
    }
    mode(at, f, .63 * volume, 66);
    mode(at, f * 2.47, .39 * volume, 108);
    mode(at, f * 5.23, .27 * volume * hardness, 137);
    mode(at, f * 6.81, .22 * volume * hardness, 202);
  }
  function tone(at, f, volume, decay = 23) {
    mode(at, f, volume, decay, .003);
    mode(at, f * 2, volume * .12, decay * 1.8, .002);
  }
  if (solid) {
    const metal = material === 'metal';
    const force = impulse ? impulse / (.42 + impulse) : .55;
    const f = hz(pitch) * (1 + noise() * .025);
    const power = .38 + .38 * force;
    tap(0, f * (metal ? .37 : .64), power, .64 + force * .5);
    mode(.006, f * (metal ? .19 : .31), power * .58, 49);
    mode(0, f, metal ? .29 : .16, metal ? 22 : 73);
    if (metal) {
      mode(0, f * 2.61, .16, 33);
      mode(0, f * 5.07, .07, 68);
    }
  } else switch (semantic) {
    case 'click': tap(0, hz(pitch) * .93, .62, .76); mode(.018, 308, .12, 100); break;
    case 'reading': tone(0, hz(pitch), .69, 29); break;
    case 'press': tap(0, 471, .83); tap(.057, 358, .39); break;
    case 'result': tone(0, 494, .62); tone(.106, 740, .44, 13); break;
    case 'branch': tone(0, hz(pitch), 1.12); break;
    case 'merge': tap(0, 357, .46); mode(0, 64, .86, 9, .006); mode(0, 128, .29, 16); break;
    case 'flag': tone(0, 330, .71); tone(.092, 294, .6); break;
    case 'deduplicate': tap(0, 276, .92); mode(.009, 168, .44, 52); break;
    case 'extract': for (let j = 0; j < 3; j++) tap(j * .062, 507 + 80 * j, .8); break;
    case 'drop': tap(0, 302, .89); mode(.008, 146, .38, 45); break;
    case 'export': tone(0, 440, .6, 14); tone(.11, 659, .49, 13); break;
    default: tap(0, 488, .56);
  }
  const l = Math.round(rate * .017), r = Math.round(rate * .029);
  for (let i = 0; i < length; i++) {
    const gain = level * Math.min(1, (length - i - 1) / (.008 * rate));
    L[start+i] += gain * (body[i] + (i >= l ? body[i-l] * .072 : 0));
    R[start+i] += gain * (body[i] + (i >= r ? body[i-r] * .065 : 0));
  }
  return true;
}
