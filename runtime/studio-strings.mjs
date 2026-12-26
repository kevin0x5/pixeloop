// One delay line per plucked string. Start with the displacement of a
// string released at a particular point. The loop interpolates the two
// neighbouring taps and compensates for the phase of the bridge filter.
export function pluckedString(hz,rate,{position,touch,muted,pick,harp,bowed}) {
  const period=rate/hz;
  // Keep the loss per second stable across registers and sample rates.
  // Less smoothing in the treble, where a single tap spans a larger arc.
  const smooth=Math.min(.48,(muted?.49:pick?.16:harp?.14:.28)*(period/78)**1.4);
  const omega=2*Math.PI/period;
  const lag=Math.atan2(smooth*Math.sin(omega),1-smooth+smooth*Math.cos(omega))/omega;
  const delay=Math.max(2,period-lag);
  const length=Math.floor(delay);
  const frac=delay-length;
  // First-order all-pass fractional delay, tuned at the fundamental.
  // Interpolating amplitudes here would also damp high strings on each pass.
  const k=Math.tan(omega*frac*.5)/Math.tan(omega*.5);
  const a=(1-k)/(1+k);
  const decay=muted?12.8:bowed?3.12:harp?.98:1.54;
  const loss=Math.exp(-decay/hz);
  const line=new Float64Array(length);
  const width=pick?.12:muted?.29:.2;
  for(let n=1;n<=32&&n*hz<.45*rate;n++){
    const contact=Math.sin(Math.PI*n*position)/Math.sin(Math.PI*position);
    const amplitude=contact*Math.exp(-(n-1)*width*(1.35-touch))/n**1.79;
    for(let i=0;i<length;i++)line[i]+=amplitude*Math.sin(n*omega*i);
  }
  let i=0,prev=line[length-1],delayed=prev;
  return function sample(){
    const current=line[i];
    const filtered=delayed;
    delayed=prev+a*(current-delayed);
    line[i]=loss*((1-smooth)*delayed+smooth*filtered);
    prev=current;
    if(++i===length)i=0;
    return current;
  };
}

// The hammer launches a short impulse into the case as well as the
// pitched response. The bridge radiates the low strings poorly at their
// fundamental. A bass note can therefore have a stronger second or third
// partial without needing a different instrument or an octave doubler.
const boardModes=[89,117,148,193,238,306,356,419,518,635,751,937,1190,1441,1738,2093,2561,3119,4132];
export function quietTouch(touch){
  const u=Math.max(0,Math.min(1,(.52-touch)/.25));
  return u*u*(3-2*u);
}

export function pianoString(add,hz,touch,color,felt,pedal){
  const bass=Math.max(0,1-hz/320);
  // Low hammer speeds excite a different spectrum. Keep the fundamental
  // and the short contact, then let the higher modes die away separately.
  const soft=quietTouch(touch);
  const hard=touch*(felt?.49:1);
  const mid=soft/(1+(205/hz)**8+(hz/498)**6);
  const top=soft/(1+(760/hz)**6);
  const register=Math.min(1,hz/880);
  const stiffness=.00011+.000078*(125/hz)**1.6+.00032*(hz/680)**2;
  const damping=(1.39+.59*register)*(hz/300)**.49;
  const position=.116+.025*register+.003*color;
  const strings=hz<87?1:hz<175?2:3;
  // Tuning, modal peaks and radiation phase belong to the key. Only
  // the hammer contact and the energy division vary between strikes.
  const key=Math.sin(hz*.79);
  const shift=(.00054+.00019*key)*Math.min(2,(330/hz)**.44);
  const contact=(.51+2.45*(1-hard)**2.45+.21*(1-register)+(felt?.68:0))*(.96+.08*color);
  const modes=[];
  let power=0;
  for(let n=1;n<=36;n++){
    const ratio=n*Math.sqrt((1+stiffness*n*n)/(1+stiffness));
    const f=ratio*hz;
    if(f>11500)break;
    const point=Math.sin(Math.PI*n*position)/Math.sin(Math.PI*position);
    const radiation=1/Math.sqrt(1+(231/f)**5);
    const board=1+.26*Math.sin(f*.034)+.19*Math.cos(f*.061)+.15*Math.sin(f*.127);
    const rolloff=1/(1+(f*contact/1510)**3.3);
    const edge=1/(1+(Math.max(0,hz-455)/295)**2*(n-1)*1.9);
    // A harder strike adds a band of upper partials near the bridge.
    // Avoid lifting the whole treble when a bass note is accented.
    const band=1+(.28+1.53*hard**2+bass)*Math.exp(-(((n-6.6)/2.3)**2));
    // Keep some colour on the high strings, where few partials remain.
    const shade=n===1?1:(1-.69*mid)*(1+top*top*5.4/(n-1));
    const amp=point*radiation*board*rolloff*edge*band*shade/n**(1.85-.37*hard-.38*bass);
    const phase=1.42*Math.sin(f*.019)+n*.61+Math.cos(f*.047);
    const loss=(damping+.064*(n-1)+.12*(f/1000)**1.65)*(1-.32*bass+.21*Math.sin(f*.035));
    modes.push({n,ratio,amp,phase,loss:loss*(1+mid*.35+soft*.045*Math.min(n-1,4))});
    power+=amp*amp;
  }
  // Match energy across registers while retaining the dynamics of a key.
  // The initial in-phase motion loses energy to the bridge quickly;
  // neighbouring unisons build more slowly and beat in the aftersound.
  const gain=(1.08+.16*hard)/Math.sqrt(Math.max(.055/(1+top*13),power));
  for(const {n,ratio,amp,phase,loss} of modes){
    const level=amp*gain;
    const rise=Math.sqrt(contact)*(.022+.007*Math.cos(n*1.6+key)+.006*color)*
      (1-soft*(.44+.12*key))/n**.44;
    const spread=.115*Math.sin(hz*ratio*.012);
    const split=strings>1&&n<=8;
    const early=.31+.14*hard+.05*key-.14*bass;
    const sustain=level*(1-early);
    add(ratio,level*early,loss*2+4.5+.12*n,spread,phase,rise*.53);
    add(ratio,sustain*(split?.66:1),loss*.83,spread-.05,phase-.16,rise*1.85);
    if(split){
      add(ratio*(1+shift),sustain*(strings===2?.34:.20),loss*.67,.45,phase+.36,rise*2.21);
      if(strings===3)add(ratio*(1-shift*1.16),sustain*.14,loss*.75,-.47,phase-.43,rise*1.64);
    }
    if(n<=10)add(ratio*1.0013,level*hard*(n===1?.08:.36)*(1-.57*soft),29+n*2,.10,phase-.36,rise*.29);
  }
  // A felt hammer softens the impact, not just the output level.
  for(const f of boardModes){
    const weight=1+soft*(.12-.87*Math.min(1,f/1180));
    const level=(.052+.051*hard)*weight*(felt?.78:1)/(1+(f*contact/925)**1.7);
    add(f/hz,level,(17+f*.018)*(1-.26*soft),.18*Math.cos(f),f*.036+key+.87*color,.0017*contact);
  }
  if(pedal){
    // Other open strings respond after the direct hammer pulse.
    add(.5,.037*touch,1.1,.17,.5,.063);
    add(1.501,.023*touch,1.46,-.31,-.24,.095);
    add(2.001,.049*touch*(1-.49*mid),.78,-.31,.42,.043);
    add(3.002,.026*touch,1.43,.29,-.63,.035);
  }
}

// Each damped sinusoid satisfies a real second-order recurrence. Sum
// short runs one mode at a time so the inner loop keeps its state in
// registers. Retain a partial run across mixer blocks and calls.
export function pianoPlayer(hz,rate,touch,color,felt,pedal){
  const modes=[];
  pianoString((ratio,amplitude,decay,side,phase,rise)=>{
    const f=hz*ratio;
    // Stop modes once their entire remaining envelope is below one
    // tenth of a PCM unit, even before the track gain is applied.
    const until=Math.ceil(rate*Math.log(Math.abs(amplitude)*327670)/decay);
    if(f>=rate*.47||until<=0)return;
    const angle=2*Math.PI*f/rate,loss=Math.exp(-decay/rate);
    modes.push({
      y:amplitude*Math.sin(phase),next:amplitude*loss*Math.sin(phase+angle),
      a:2*loss*Math.cos(angle),b:loss*loss,side,until,rise:Math.round(rise*rate),
    });
  },hz,touch,color,felt,pedal);
  const size=256,mid=new Float64Array(size),side=new Float64Array(size);
  let cursor=size;
  const result={value:0,side:0};
  return elapsed=>{
    if(cursor===size){
      cursor=0;
      mid.fill(0);side.fill(0);
      for(const m of modes){
        if(elapsed>=m.until)continue;
        let {y,next}=m;
        const {a,b,side:pan,rise}=m;
        const ramp=Math.min(size,rise-elapsed);
        let i=0;
        // The impact precedes the slower rise of the unison strings.
        for(;i<ramp;i++){
          const u=(elapsed+i)/rise,v=y*u*(2-u);
          mid[i]+=v;
          side[i]+=v*pan;
          const future=a*next-b*y;
          y=next;next=future;
        }
        for(;i<size;i++){
          mid[i]+=y;
          side[i]+=y*pan;
          const future=a*next-b*y;
          y=next;next=future;
        }
        m.y=y;m.next=next;
      }
    }
    result.value=mid[cursor];
    result.side=side[cursor++];
    return result;
  };
}
