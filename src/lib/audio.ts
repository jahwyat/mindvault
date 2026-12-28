// All sound is synthesized at runtime with Web Audio — no asset files, no licensing, instant start.
import { buzz } from "./native.ts";
import { load, save } from "./storage.ts";

type Wave = OscillatorType;

class Sfx {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private droneNodes: { oscs: OscillatorNode[]; gain: GainNode; filter: BiquadFilterNode } | null = null;
  private lastCoin = 0;
  muted = load<boolean>("muted", false);
  /** 0..1, applied on top of the mix. Defaults a bit below full since effects stack up. */
  volume = load<number>("volume", 0.6);

  private level() {
    return this.muted ? 0 : 0.55 * this.volume;
  }

  /** Must be called from a user gesture at least once (browser autoplay rules). */
  unlock() {
    if (!this.ctx) {
      try {
        this.ctx = new AudioContext();
        this.master = this.ctx.createGain();
        this.master.gain.value = this.level();
        const comp = this.ctx.createDynamicsCompressor();
        this.master.connect(comp).connect(this.ctx.destination);
      } catch {
        return;
      }
    }
    if (this.ctx.state === "suspended") void this.ctx.resume();
  }

  setMuted(m: boolean) {
    this.muted = m;
    save("muted", m);
    if (this.master && this.ctx) this.master.gain.setTargetAtTime(this.level(), this.ctx.currentTime, 0.05);
  }

  setVolume(v: number) {
    this.volume = Math.max(0, Math.min(1, v));
    save("volume", this.volume);
    if (this.muted && this.volume > 0) this.muted = false, save("muted", false);
    if (this.master && this.ctx) this.master.gain.setTargetAtTime(this.level(), this.ctx.currentTime, 0.05);
  }

  private tone(freq: number, dur: number, opts: { type?: Wave; vol?: number; at?: number; slide?: number; attack?: number } = {}) {
    const ctx = this.ctx;
    if (!ctx || !this.master) return;
    const t = ctx.currentTime + (opts.at ?? 0);
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = opts.type ?? "sine";
    osc.frequency.setValueAtTime(freq, t);
    if (opts.slide) osc.frequency.exponentialRampToValueAtTime(opts.slide, t + dur);
    const vol = opts.vol ?? 0.2;
    const attack = opts.attack ?? 0.005;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g).connect(this.master);
    osc.start(t);
    osc.stop(t + dur + 0.05);
  }

  private noise(dur: number, opts: { from: number; to: number; vol?: number; at?: number; q?: number }) {
    const ctx = this.ctx;
    if (!ctx || !this.master) return;
    const t = ctx.currentTime + (opts.at ?? 0);
    const buf = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * dur), ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const f = ctx.createBiquadFilter();
    f.type = "bandpass";
    f.Q.value = opts.q ?? 1.2;
    f.frequency.setValueAtTime(opts.from, t);
    f.frequency.exponentialRampToValueAtTime(opts.to, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(opts.vol ?? 0.15, t + dur * 0.3);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(this.master);
    src.start(t);
  }

  click() {
    this.tone(660, 0.06, { type: "triangle", vol: 0.08 });
  }

  select() {
    this.tone(520, 0.08, { type: "triangle", vol: 0.1 });
    this.tone(780, 0.08, { type: "triangle", vol: 0.06, at: 0.03 });
  }

  whoosh() {
    this.noise(0.35, { from: 300, to: 2400, vol: 0.12 });
  }

  /** Countdown tick; urgency 0..1 raises pitch. */
  tick(urgency: number) {
    this.tone(900 + urgency * 700, 0.05, { type: "square", vol: 0.04 + urgency * 0.04 });
  }

  lock() {
    this.tone(140, 0.25, { type: "sine", vol: 0.35, slide: 55 });
    this.tone(1200, 0.03, { type: "square", vol: 0.04 });
  }

  /** Rising arpeggio; `step` (correct answers in a row) raises it a note each time. */
  correct(step = 0) {
    buzz(true);
    const shift = Math.pow(2, (Math.min(step, 10) * 2) / 12);
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((f, i) => {
      this.tone(f * shift, 0.35, { type: "triangle", vol: 0.16, at: i * 0.07 });
      this.tone(f * 2 * shift, 0.25, { type: "sine", vol: 0.04, at: i * 0.07 });
    });
  }

  /** `big` = the final question: slower, lower, heavier. */
  wrong(big = false) {
    buzz(false);
    const k = big ? 0.6 : 1;
    const d = big ? 1.6 : 0.55;
    this.tone(330 * k, d, { type: "sawtooth", vol: 0.12, slide: 98 * k });
    this.tone(311 * k, d, { type: "sawtooth", vol: 0.1, slide: 92 * k, at: 0.02 });
    this.noise(d * 0.8, { from: 400, to: 120, vol: 0.06 });
    if (big) this.tone(55, 2, { type: "sine", vol: 0.35, slide: 30 });
  }

  /** Electric crackle for LIGHTNING answers. */
  zap() {
    for (let i = 0; i < 5; i++) this.noise(0.05, { from: 3000 + Math.random() * 4000, to: 9000, vol: 0.09, at: i * 0.035 + Math.random() * 0.02, q: 6 });
    this.tone(2200, 0.15, { type: "sawtooth", vol: 0.04, slide: 600 });
  }

  /** Accelerating snare roll ending in a hit, `ms` long. */
  drumroll(ms: number) {
    const total = ms / 1000;
    let t = 0;
    let gap = 0.11;
    while (t < total - 0.05) {
      this.noise(0.06, { from: 1800, to: 2600, vol: 0.05 + (t / total) * 0.07, at: t, q: 0.8 });
      t += gap;
      gap = Math.max(0.035, gap * 0.94);
    }
  }

  /**
   * Under the lock-in pause on normal rungs: a dark chord that swells, bends upward and trembles faster and
   * faster over a pulse, then cuts to dead silence just before the reveal. level 0..1 follows the stakes.
   */
  suspense(ms: number, level: number) {
    const ctx = this.ctx;
    if (!ctx || !this.master) return;
    const t0 = ctx.currentTime;
    const total = ms / 1000;
    const end = t0 + Math.max(0.4, total - 0.18); // the silence right before the reveal is part of the effect
    const root = 110 * Math.pow(2, (level * 4) / 12);

    const out = ctx.createGain();
    out.gain.setValueAtTime(0.0001, t0);
    out.gain.exponentialRampToValueAtTime(0.05 + level * 0.05, t0 + 0.25);
    out.gain.exponentialRampToValueAtTime(0.11 + level * 0.09, end - 0.05);
    out.gain.setValueAtTime(0.11 + level * 0.09, end - 0.05);
    out.gain.linearRampToValueAtTime(0, end);

    // Tremolo that speeds up as the wait goes on.
    const trem = ctx.createGain();
    trem.gain.value = 0.65;
    const lfo = ctx.createOscillator();
    lfo.frequency.setValueAtTime(4, t0);
    lfo.frequency.exponentialRampToValueAtTime(14 + level * 6, end);
    const depth = ctx.createGain();
    depth.gain.value = 0.35;
    lfo.connect(depth).connect(trem.gain);

    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.Q.value = 6;
    filter.frequency.setValueAtTime(300, t0);
    filter.frequency.exponentialRampToValueAtTime(1800 + level * 2200, end);
    filter.connect(trem).connect(out).connect(this.master);

    // Root, fifth and a clashing minor second: unresolved on purpose. The whole chord bends up a semitone.
    const oscs = [1, 1.5, 2.12, 0.5].map((ratio, i) => {
      const o = ctx.createOscillator();
      o.type = i === 3 ? "sine" : "sawtooth";
      o.frequency.setValueAtTime(root * ratio, t0);
      o.frequency.exponentialRampToValueAtTime(root * ratio * 1.06, end);
      o.detune.value = (i - 1) * 6;
      const g = ctx.createGain();
      g.gain.value = i === 3 ? 0.9 : 0.35;
      o.connect(g).connect(filter);
      o.start(t0);
      o.stop(end + 0.05);
      return o;
    });
    lfo.start(t0);
    lfo.stop(end + 0.05);
    oscs[0].onended = () => out.disconnect();

    // A low pulse underneath, closing in on the reveal.
    let t = 0.1;
    let gap = 0.55 - level * 0.12;
    while (t < total - 0.35) {
      this.tone(58, 0.16, { type: "sine", vol: 0.22 + (t / total) * 0.18, slide: 38, at: t });
      t += gap;
      gap = Math.max(0.22, gap * 0.86);
    }
    this.noise(total - 0.18, { from: 200, to: 3000 + level * 3000, vol: 0.015 + level * 0.025, q: 0.7 });
  }

  /** Cash register: drawer rattle, then the bell. */
  kaching() {
    this.noise(0.14, { from: 2400, to: 900, vol: 0.07, q: 1.4 });
    this.tone(2637, 0.6, { type: "sine", vol: 0.09, at: 0.07 });
    this.tone(3136, 0.7, { type: "sine", vol: 0.08, at: 0.16 });
    this.tone(1318.5, 0.8, { type: "triangle", vol: 0.05, at: 0.07 });
  }

  /** The climb up to the next rung: a rising sweep, `ms` long. */
  rise(ms: number) {
    const d = ms / 1000;
    this.tone(300, d, { type: "triangle", vol: 0.06, slide: 1200, attack: d * 0.6 });
    this.noise(d, { from: 400, to: 5000, vol: 0.05, q: 1 });
  }

  /** Low boom + rising swell for the final-question intro. */
  finalIntro() {
    this.tone(48, 2.2, { type: "sine", vol: 0.5, slide: 40 });
    this.noise(2, { from: 120, to: 2400, vol: 0.06, q: 0.7 });
    this.tone(220, 2.0, { type: "triangle", vol: 0.05, attack: 1.2 });
  }

  private heartTimer = 0;
  heartbeatOn() {
    if (this.heartTimer) return;
    const beat = () => {
      this.tone(60, 0.18, { type: "sine", vol: 0.4, slide: 40 });
      this.tone(55, 0.18, { type: "sine", vol: 0.3, slide: 38, at: 0.22 });
    };
    beat();
    this.heartTimer = window.setInterval(beat, 1000);
  }

  heartbeatOff() {
    clearInterval(this.heartTimer);
    this.heartTimer = 0;
  }

  /** Rapid-fire coin blip during count-ups (self-throttled). */
  coin() {
    const now = performance.now();
    if (now - this.lastCoin < 55) return;
    this.lastCoin = now;
    this.tone(1760 + Math.random() * 300, 0.05, { type: "square", vol: 0.035 });
  }

  sparkle() {
    const pent = [1318.5, 1568, 1760, 2093, 2349.3];
    for (let i = 0; i < 6; i++) this.tone(pent[Math.floor(Math.random() * pent.length)], 0.18, { type: "sine", vol: 0.06, at: i * 0.05 });
  }

  checkpoint() {
    [880, 1320, 1760].forEach((f, i) => this.tone(f, 1.2, { type: "sine", vol: 0.12 / (i + 1), at: 0 }));
    this.tone(1174.66, 1.0, { type: "sine", vol: 0.08, at: 0.12 });
  }

  /** One item passing the marker on the case reel. */
  reelTick(speed: number) {
    this.tone(1400 + speed * 600, 0.025, { type: "square", vol: 0.03 + speed * 0.02 });
  }

  /** The reel stops: bigger and brighter the rarer the drop (0 = blue … 4 = gold). */
  unbox(tier: number) {
    const base = [392, 440, 523.25, 587.33, 659.25][tier];
    [1, 1.25, 1.5, 2].slice(0, 2 + Math.min(tier, 2)).forEach((m, i) => this.tone(base * m, 0.5 + tier * 0.15, { type: "triangle", vol: 0.12, at: i * 0.06 }));
    if (tier >= 2) this.sparkle();
    if (tier >= 3) this.noise(1, { from: 4000, to: 9000, vol: 0.04, q: 0.5 });
    if (tier >= 4) this.fanfare();
  }

  fanfare() {
    const chords = [
      [523.25, 659.25, 783.99],
      [587.33, 739.99, 880],
      [659.25, 830.61, 987.77],
      [1046.5, 1318.5, 1568],
    ];
    chords.forEach((ch, i) =>
      ch.forEach((f) => {
        this.tone(f, i === 3 ? 1.6 : 0.3, { type: "triangle", vol: 0.1, at: i * 0.18 });
        this.tone(f / 2, i === 3 ? 1.6 : 0.3, { type: "sawtooth", vol: 0.025, at: i * 0.18 });
      }),
    );
    this.noise(1.2, { from: 6000, to: 9000, vol: 0.03, at: 0.54, q: 0.5 });
  }

  /** Low tension bed that swells as the stakes climb. level 0..1 */
  droneOn(level: number) {
    const ctx = this.ctx;
    if (!ctx || !this.master) return;
    if (!this.droneNodes) {
      const gain = ctx.createGain();
      gain.gain.value = 0.0001;
      const filter = ctx.createBiquadFilter();
      filter.type = "lowpass";
      filter.Q.value = 4;
      const oscs = [55, 55.4, 82.4].map((f) => {
        const o = ctx.createOscillator();
        o.type = "sawtooth";
        o.frequency.value = f;
        o.connect(filter);
        o.start();
        return o;
      });
      filter.connect(gain).connect(this.master);
      this.droneNodes = { oscs, gain, filter };
    }
    const t = ctx.currentTime;
    this.droneNodes.filter.frequency.setTargetAtTime(180 + level * 520, t, 0.4);
    this.droneNodes.gain.gain.setTargetAtTime(0.03 + level * 0.06, t, 0.6);
    const base = 55 * Math.pow(2, (level * 5) / 12);
    this.droneNodes.oscs[0].frequency.setTargetAtTime(base, t, 0.5);
    this.droneNodes.oscs[1].frequency.setTargetAtTime(base * 1.007, t, 0.5);
    this.droneNodes.oscs[2].frequency.setTargetAtTime(base * 1.5, t, 0.5);
  }

  droneOff() {
    if (!this.ctx || !this.droneNodes) return;
    this.droneNodes.gain.gain.setTargetAtTime(0.0001, this.ctx.currentTime, 0.25);
  }
}

export const sfx = new Sfx();
