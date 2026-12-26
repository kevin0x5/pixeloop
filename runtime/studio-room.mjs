// A direct path, two short lateral reflections and a damped, diffuse tail.
// Delay lengths are in seconds. Orthogonal feedback keeps decay independent
// of block boundaries and bounds the energy of the feedback path.
export function studioRoom(rate, space, wet, diffuse=false) {
  if (!wet || space === 'dry') return null;
  const hall = space === 'hall';
  const delay = ms => new Float32Array(Math.round(rate * ms / 1000));
  const left = delay(hall ? 19 : 7.9), right = delay(hall ? 27 : 12.3);
  // Spread early reflections into a dense tail without delaying the
  // direct attack. The two channels use different all-pass lengths.
  function scatter(ms){
    const taps=delay(ms);
    let index=0;
    return input=>{
      const y=taps[index]-.64*input;
      taps[index]=input+.64*y;
      if(++index===taps.length)index=0;
      return y;
    };
  }
  const l1=diffuse&&scatter(5.3),l2=diffuse&&scatter(9.7);
  const r1=diffuse&&scatter(7.1),r2=diffuse&&scatter(11.3);
  const [a,b,c,d] = (hall ? [41.7,52.3,61.1,73.9] : [23.7,29.9,33.7,39.1]).map(delay);
  const filter = 1 - Math.exp(-2 * Math.PI * (hall ? 3700 : 5400) / rate);
  const feedback = (hall ? .77 : .61) * .5;
  let l=0, r=0, i=0, j=0, k=0, m=0, x=0, y=0, z=0, w=0;
  return (out, start, end) => {
    for (let n = start * 2; n < end * 2; n += 2) {
      const earlyL=diffuse?l2(l1(left[l])):left[l];
      const earlyR=diffuse?r2(r1(right[r])):right[r];
      left[l] = .77*out[n+1] + .23*out[n];
      right[r] = .77*out[n] + .23*out[n+1];
      x += filter * (a[i]-x);
      y += filter * (b[j]-y);
      z += filter * (c[k]-z);
      w += filter * (d[m]-w);
      a[i] = earlyL + feedback * (x+y+z+w);
      b[j] = earlyR + feedback * (x-y+z-w);
      c[k] = .6 * earlyL + feedback * (x+y-z-w);
      d[m] = -.6 * earlyR + feedback * (x-y-z+w);
      out[n] += wet * (.56*earlyL + .38*(x+w) + .27*z);
      out[n+1] += wet * (.56*earlyR + .38*(y+z) - .27*w);
      if (++l === left.length) l=0;
      if (++r === right.length) r=0;
      if (++i === a.length) i=0;
      if (++j === b.length) j=0;
      if (++k === c.length) k=0;
      if (++m === d.length) m=0;
    }
  };
}
