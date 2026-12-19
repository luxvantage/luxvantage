// Tiny synthesised sound effects (Web Audio, no audio files).

let ctx: AudioContext | null = null;
function audio(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AC) return null;
  if (!ctx) ctx = new AC();
  if (ctx.state === 'suspended') void ctx.resume();
  return ctx;
}

function noiseBuffer(ac: AudioContext, seconds: number) {
  const buf = ac.createBuffer(1, ac.sampleRate * seconds, ac.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return buf;
}

/** Camera shutter click. */
export function playShutter(volume = 0.25) {
  const ac = audio();
  if (!ac) return;
  const src = ac.createBufferSource();
  src.buffer = noiseBuffer(ac, 0.06);
  const f = ac.createBiquadFilter();
  f.type = 'highpass';
  f.frequency.value = 2500;
  const g = ac.createGain();
  g.gain.setValueAtTime(volume, ac.currentTime);
  g.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + 0.06);
  src.connect(f).connect(g).connect(ac.destination);
  src.start();
}

/** A swelling crowd roar. */
export function playCrowd(seconds = 5, volume = 0.18) {
  const ac = audio();
  if (!ac) return () => {};
  const t = ac.currentTime;
  const src = ac.createBufferSource();
  src.buffer = noiseBuffer(ac, seconds);
  const bp = ac.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.value = 700;
  bp.Q.value = 0.6;
  const g = ac.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(volume, t + 0.8);
  g.gain.setValueAtTime(volume, t + seconds - 1.2);
  g.gain.exponentialRampToValueAtTime(0.0001, t + seconds);
  src.connect(bp).connect(g).connect(ac.destination);
  src.start();
  return () => { try { src.stop(); } catch { /* already stopped */ } };
}

/**
 * A terrace chant ("Here we go, here we go, here we go!") sung by a crowd of
 * detuned voices through vowel-like formant filters.
 */
export function playChant(volume = 0.16) {
  const ac = audio();
  if (!ac) return () => {};
  const start = ac.currentTime + 0.05;
  // [semitones above base, beats]
  const phrase: [number, number][] = [[0, 0.5], [0, 0.5], [0, 1], [0, 0.5], [0, 0.5], [0, 1], [0, 0.5], [0, 0.5], [2, 0.5], [0, 0.5], [-3, 2]];
  const base = 196; // G3
  const beat = 0.32;
  const master = ac.createGain();
  master.gain.value = volume;
  master.connect(ac.destination);
  const sources: OscillatorNode[] = [];
  for (let rep = 0; rep < 2; rep++) {
    let tt = start + rep * 8 * beat * 1.05;
    for (const [semi, beats] of phrase) {
      const dur = beats * beat;
      for (let v = 0; v < 7; v++) {
        const osc = ac.createOscillator();
        osc.type = 'sawtooth';
        const detune = (Math.random() - 0.5) * 40;
        osc.frequency.value = base * Math.pow(2, semi / 12) * (v % 3 === 0 ? 0.5 : 1);
        osc.detune.value = detune;
        const f1 = ac.createBiquadFilter();
        f1.type = 'bandpass'; f1.frequency.value = 550; f1.Q.value = 4;
        const f2 = ac.createBiquadFilter();
        f2.type = 'bandpass'; f2.frequency.value = 950; f2.Q.value = 5;
        const g = ac.createGain();
        const jitter = Math.random() * 0.04;
        g.gain.setValueAtTime(0.0001, tt + jitter);
        g.gain.exponentialRampToValueAtTime(0.5, tt + jitter + 0.05);
        g.gain.setValueAtTime(0.5, tt + dur * 0.75);
        g.gain.exponentialRampToValueAtTime(0.0001, tt + dur * 0.98);
        osc.connect(f1).connect(g);
        osc.connect(f2).connect(g);
        g.connect(master);
        osc.start(tt + jitter);
        osc.stop(tt + dur + 0.05);
        sources.push(osc);
      }
      tt += dur;
    }
  }
  return () => { for (const s of sources) { try { s.stop(); } catch { /* ok */ } } };
}
