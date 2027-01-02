import { Howl, Howler } from 'howler';

export class RacingAudioEngine {
  private ctx: AudioContext | null = null;
  private localClipCache = new Map<string, Howl>();
  private master: GainNode | null = null;
  private engineOsc1: OscillatorNode | null = null;
  private engineOsc2: OscillatorNode | null = null;
  private engineSubOsc: OscillatorNode | null = null;
  private turboOsc: OscillatorNode | null = null;
  private turboGain: GainNode | null = null;
  private engineGain: GainNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;

  private skidGain: GainNode | null = null;
  private skidFilter: BiquadFilterNode | null = null;
  private skidPanner: StereoPannerNode | null = null;
  private sprayGain: GainNode | null = null;

  private rainGain: GainNode | null = null;
  private windGain: GainNode | null = null;
  private nosGain: GainNode | null = null;
  private nosFilter: BiquadFilterNode | null = null;
  private nosOsc: OscillatorNode | null = null;
  private nosOscFilter: BiquadFilterNode | null = null;
  private nosOscGain: GainNode | null = null;
  private prevNosActive = false;
  private hornOsc1: OscillatorNode | null = null;
  private hornOsc2: OscillatorNode | null = null;
  private hornGain: GainNode | null = null;
  private noiseBuf: AudioBuffer | null = null;

  private masterVolume = 0.35;
  private engineVolume = 0.9;
  private musicVolume = 0.3;
  private sfxVolume = 1.0;
  private ambienceVolume = 0.75;
  private enabled = true;
  private started = false;
  private prevThrottle = 0;
  private crackleCooldown = 0;
  private musicStep = 0;
  private musicAccum = 0;
  private lastCueMs = new Map<string, number>();
  private loadingAmbienceGain: GainNode | null = null;
  private loadingAmbienceOscs: OscillatorNode[] = [];

  private canPlayCue(key: string, minGapMs: number): boolean {
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const prev = this.lastCueMs.get(key) ?? -Infinity;
    if (now - prev < minGapMs) return false;
    this.lastCueMs.set(key, now);
    return true;
  }

  public start(): void {
    if (this.started) {
      if (this.ctx?.state === 'suspended') {
        void this.ctx.resume();
      }
      return;
    }
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      this.ctx = ctx;

      const master = ctx.createGain();
      master.gain.value = this.enabled ? this.masterVolume : 0;
      master.connect(ctx.destination);
      this.master = master;

      // Engine harmonic synth + warm saturation + sub rumble + turbo induction whistle
      const engFilter = ctx.createBiquadFilter();
      engFilter.type = 'lowpass';
      engFilter.frequency.value = 600;
      engFilter.Q.value = 2.1;

      const shaper = ctx.createWaveShaper();
      const curve = new Float32Array(256);
      for (let i = 0; i < 256; i++) {
        const x = (i * 2) / 256 - 1;
        curve[i] = Math.tanh(x * 1.85);
      }
      shaper.curve = curve;
      shaper.oversample = '2x';

      const engGain = ctx.createGain();
      engGain.gain.value = 0.001;

      const osc1 = ctx.createOscillator();
      osc1.type = 'sawtooth';
      osc1.frequency.value = 65;

      const osc2 = ctx.createOscillator();
      osc2.type = 'triangle';
      osc2.frequency.value = 130;

      const subOsc = ctx.createOscillator();
      subOsc.type = 'sine';
      subOsc.frequency.value = 32.5;

      osc1.connect(shaper);
      osc2.connect(shaper);
      subOsc.connect(shaper);
      shaper.connect(engFilter);
      engFilter.connect(engGain);
      engGain.connect(master);
      osc1.start();
      osc2.start();
      subOsc.start();

      // Turbocharger / intake spool whine above mid RPM
      const turboOsc = ctx.createOscillator();
      turboOsc.type = 'sine';
      turboOsc.frequency.value = 950;
      const turboGain = ctx.createGain();
      turboGain.gain.value = 0;
      turboOsc.connect(turboGain);
      turboGain.connect(master);
      turboOsc.start();

      this.engineOsc1 = osc1;
      this.engineOsc2 = osc2;
      this.engineSubOsc = subOsc;
      this.turboOsc = turboOsc;
      this.turboGain = turboGain;
      this.engineFilter = engFilter;
      this.engineGain = engGain;

      // Shared white noise buffer for tires, rain, wind, NOS, collisions
      const bufferSize = ctx.sampleRate * 2;
      const noiseBuf = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
      const data = noiseBuf.getChannelData(0);
      for (let i = 0; i < bufferSize; i++) {
        data[i] = Math.random() * 2 - 1;
      }
      this.noiseBuf = noiseBuf;

      // Tire skid / surface friction noise with StereoPannerNode
      const skidSource = ctx.createBufferSource();
      skidSource.buffer = noiseBuf;
      skidSource.loop = true;
      const skidFilter = ctx.createBiquadFilter();
      skidFilter.type = 'bandpass';
      skidFilter.frequency.value = 1100;
      skidFilter.Q.value = 3.2;
      const skidGain = ctx.createGain();
      skidGain.gain.value = 0;
      const skidPanner = ctx.createStereoPanner();
      skidPanner.pan.value = 0;
      skidSource.connect(skidFilter);
      skidFilter.connect(skidGain);
      skidGain.connect(skidPanner);
      skidPanner.connect(master);
      skidSource.start();
      this.skidFilter = skidFilter;
      this.skidGain = skidGain;
      this.skidPanner = skidPanner;

      // Wet tire water spray layer
      const spraySource = ctx.createBufferSource();
      spraySource.buffer = noiseBuf;
      spraySource.loop = true;
      const sprayFilter = ctx.createBiquadFilter();
      sprayFilter.type = 'highpass';
      sprayFilter.frequency.value = 2100;
      const sprayGain = ctx.createGain();
      sprayGain.gain.value = 0;
      spraySource.connect(sprayFilter);
      sprayFilter.connect(sprayGain);
      sprayGain.connect(master);
      spraySource.start();
      this.sprayGain = sprayGain;

      // Rain ambience
      const rainSource = ctx.createBufferSource();
      rainSource.buffer = noiseBuf;
      rainSource.loop = true;
      const rainFilter = ctx.createBiquadFilter();
      rainFilter.type = 'bandpass';
      rainFilter.frequency.value = 2400;
      rainFilter.Q.value = 0.65;
      const rainGain = ctx.createGain();
      rainGain.gain.value = 0;
      rainSource.connect(rainFilter);
      rainFilter.connect(rainGain);
      rainGain.connect(master);
      rainSource.start();
      this.rainGain = rainGain;

      // Wind rush
      const windSource = ctx.createBufferSource();
      windSource.buffer = noiseBuf;
      windSource.loop = true;
      const windFilter = ctx.createBiquadFilter();
      windFilter.type = 'lowpass';
      windFilter.frequency.value = 420;
      const windGain = ctx.createGain();
      windGain.gain.value = 0;
      windSource.connect(windFilter);
      windFilter.connect(windGain);
      windGain.connect(master);
      windSource.start();
      this.windGain = windGain;

      // NOS jet boost hiss + subtle turbine harmonic
      const nosSource = ctx.createBufferSource();
      nosSource.buffer = noiseBuf;
      nosSource.loop = true;
      const nosFilter = ctx.createBiquadFilter();
      nosFilter.type = 'bandpass';
      nosFilter.frequency.value = 1750;
      nosFilter.Q.value = 0.95;
      const nosGain = ctx.createGain();
      nosGain.gain.value = 0;
      nosSource.connect(nosFilter);
      nosFilter.connect(nosGain);
      nosGain.connect(master);
      nosSource.start();
      this.nosFilter = nosFilter;
      this.nosGain = nosGain;

      const nosOsc = ctx.createOscillator();
      nosOsc.type = 'sawtooth';
      nosOsc.frequency.value = 165;
      const nosOscFilter = ctx.createBiquadFilter();
      nosOscFilter.type = 'bandpass';
      nosOscFilter.frequency.value = 620;
      nosOscFilter.Q.value = 1.4;
      const nosOscGain = ctx.createGain();
      nosOscGain.gain.value = 0;
      nosOsc.connect(nosOscFilter);
      nosOscFilter.connect(nosOscGain);
      nosOscGain.connect(master);
      nosOsc.start();
      this.nosOsc = nosOsc;
      this.nosOscFilter = nosOscFilter;
      this.nosOscGain = nosOscGain;

      // Dual-tone automotive horn
      const h1 = ctx.createOscillator();
      h1.type = 'sawtooth';
      h1.frequency.value = 408;
      const h2 = ctx.createOscillator();
      h2.type = 'sawtooth';
      h2.frequency.value = 510;
      const hFilter = ctx.createBiquadFilter();
      hFilter.type = 'lowpass';
      hFilter.frequency.value = 1400;
      const hGain = ctx.createGain();
      hGain.gain.value = 0;
      h1.connect(hFilter);
      h2.connect(hFilter);
      hFilter.connect(hGain);
      hGain.connect(master);
      h1.start();
      h2.start();
      this.hornOsc1 = h1;
      this.hornOsc2 = h2;
      this.hornGain = hGain;

      this.started = true;
    } catch {
      // Ignore audio init restrictions
    }
  }

  public setMuted(muted: boolean): void {
    this.enabled = !muted;
    Howler.mute(muted);
    if (muted) {
      this.stopLoadingAmbience();
    }
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(this.enabled ? this.masterVolume : 0, this.ctx.currentTime, 0.05);
    }
  }

  public setVolumes(
    master: number,
    sfx: number,
    ambience: number,
    engine?: number,
    music?: number
  ): void {
    this.masterVolume = Math.max(0, Math.min(1, master));
    this.sfxVolume = Math.max(0, Math.min(1, sfx));
    this.ambienceVolume = Math.max(0, Math.min(1, ambience));
    if (engine !== undefined) this.engineVolume = Math.max(0, Math.min(1, engine));
    if (music !== undefined) this.musicVolume = Math.max(0, Math.min(1, music));
    Howler.volume(this.enabled ? this.masterVolume : 0);
    if (this.master && this.ctx && this.enabled) {
      this.master.gain.setTargetAtTime(this.masterVolume, this.ctx.currentTime, 0.05);
    }
  }

  /** Plays a local offline audio clip from /public/assets/audio/ using Howler.js (#58). */
  public playLocalClip(url: string, volumeScale = 1.0, loop = false): void {
    if (!this.enabled || !url) return;
    try {
      let clip = this.localClipCache.get(url);
      if (!clip) {
        clip = new Howl({
          src: [url],
          loop,
          volume: Math.max(0, Math.min(1, this.sfxVolume * volumeScale)),
        });
        this.localClipCache.set(url, clip);
      } else {
        clip.volume(Math.max(0, Math.min(1, this.sfxVolume * volumeScale)));
      }
      clip.play();
    } catch {
      // Gracefully ignore missing or undecodable local audio files
    }
  }

  public update(params: {
    racing: boolean;
    rpm: number;
    maxRpm: number;
    throttle: number;
    speedKmh: number;
    slipRatio: number;
    rain: number;
    snow?: number;
    windSpeed: number;
    offroad: boolean;
    surface?: string;
    steerPan?: number;
    nosActive?: boolean;
    hornActive?: boolean;
  }): void {
    if (!this.started || !this.ctx) return;
    const now = this.ctx.currentTime;
    const ratio = Math.max(0.12, params.rpm / params.maxRpm);

    if (this.engineOsc1 && this.engineOsc2 && this.engineFilter && this.engineGain) {
      const baseFreq = 50 + ratio * 224 + (params.nosActive ? 28 : 0);
      this.engineOsc1.frequency.setTargetAtTime(baseFreq, now, 0.03);
      this.engineOsc2.frequency.setTargetAtTime(baseFreq * 1.5, now, 0.03);
      this.engineSubOsc?.frequency.setTargetAtTime(baseFreq * 0.5, now, 0.03);
      this.engineFilter.frequency.setTargetAtTime(
        340 + ratio * 2050 + params.throttle * 720 + (params.nosActive ? 540 : 0),
        now,
        0.04
      );
      const vol = params.racing
        ? (0.13 + params.throttle * 0.16 + ratio * 0.09) * this.engineVolume
        : 0;
      this.engineGain.gain.setTargetAtTime(vol, now, 0.08);
    }

    if (this.turboOsc && this.turboGain) {
      const spool = params.racing ? Math.max(0, ratio - 0.44) * (0.4 + params.throttle * 0.85) : 0;
      this.turboOsc.frequency.setTargetAtTime(920 + ratio * 2600 + (params.nosActive ? 750 : 0), now, 0.06);
      this.turboGain.gain.setTargetAtTime(Math.min(0.038, spool * 0.045) * this.engineVolume, now, 0.07);
    }

    // Subtle procedural championship synth pulse during active racing
    if (params.racing && this.enabled && this.musicVolume > 0.02 && this.master) {
      this.musicAccum += 1;
      if (this.musicAccum >= 26) {
        this.musicAccum = 0;
        const notes = [110, 110, 130.81, 146.83, 110, 164.81, 146.83, 130.81];
        const freq = notes[this.musicStep % notes.length];
        this.musicStep += 1;
        const o = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        const f = this.ctx.createBiquadFilter();
        o.type = 'triangle';
        o.frequency.setValueAtTime(freq, now);
        f.type = 'lowpass';
        f.frequency.setValueAtTime(420, now);
        g.gain.setValueAtTime(0.001, now);
        g.gain.linearRampToValueAtTime(0.055 * this.musicVolume, now + 0.03);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.34);
        o.connect(f);
        f.connect(g);
        g.connect(this.master);
        o.start(now);
        o.stop(now + 0.36);
      }
    }

    // Exhaust overrun pop/crackle when sharply lifting off high RPM throttle
    if (
      params.racing &&
      this.prevThrottle > 0.55 &&
      params.throttle < 0.12 &&
      ratio > 0.52 &&
      now > this.crackleCooldown
    ) {
      this.crackleCooldown = now + 0.55;
      this.playExhaustPop();
    }
    this.prevThrottle = params.throttle;

    if (this.skidGain && this.skidFilter) {
      const wetDamp = params.rain > 0.25 || params.surface === 'water';
      const isSnow = (params.snow ?? 0) > 0.4 || params.surface === 'snow';
      const skidTarget =
        params.racing && params.speedKmh > 18
          ? Math.max(0, params.slipRatio - 0.16) *
            (params.offroad ? 0.36 : isSnow ? 0.24 : wetDamp ? 0.2 : 0.44) *
            this.sfxVolume
          : 0;
      const freq = params.offroad ? 410 : isSnow ? 580 : wetDamp ? 1750 : 1080;
      this.skidFilter.frequency.setTargetAtTime(freq, now, 0.05);
      this.skidFilter.Q.setTargetAtTime(params.offroad || isSnow ? 1.1 : 3.2, now, 0.05);
      this.skidGain.gain.setTargetAtTime(Math.min(0.28, skidTarget), now, 0.04);
      if (this.skidPanner) {
        this.skidPanner.pan.setTargetAtTime(
          Math.max(-0.65, Math.min(0.65, params.steerPan ?? 0)),
          now,
          0.05
        );
      }
    }

    if (this.sprayGain) {
      const wet = Math.max(params.rain, params.surface === 'water' ? 0.9 : 0);
      const sprayLevel =
        params.racing && wet > 0.2 && params.speedKmh > 25
          ? Math.min(0.16, (params.speedKmh / 180) * wet * 0.16) * this.sfxVolume
          : 0;
      this.sprayGain.gain.setTargetAtTime(sprayLevel, now, 0.08);
    }

    const nosOn = Boolean(params.racing && params.nosActive);
    const nosChanged = nosOn !== this.prevNosActive;
    if (nosOn && !this.prevNosActive) {
      this.playNosActivate();
    } else if (!nosOn && this.prevNosActive) {
      this.playNosDeactivate();
    }
    this.prevNosActive = nosOn;

    if (!nosChanged) {
      if (this.nosGain) {
        this.nosGain.gain.setTargetAtTime(nosOn ? 0.24 * this.sfxVolume : 0, now, 0.05);
      }
      if (this.nosOsc && this.nosOscGain) {
        this.nosOsc.frequency.setTargetAtTime(160 + ratio * 155, now, 0.06);
        this.nosOscGain.gain.setTargetAtTime(nosOn ? 0.075 * this.sfxVolume : 0, now, 0.05);
      }
    } else if (this.nosOsc) {
      this.nosOsc.frequency.setTargetAtTime(160 + ratio * 155, now, 0.06);
    }

    if (this.hornGain && this.hornOsc1 && this.hornOsc2) {
      this.hornGain.gain.setTargetAtTime(
        params.hornActive && this.enabled ? 0.18 * this.sfxVolume : 0,
        now,
        0.015
      );
    }

    if (this.rainGain) {
      this.rainGain.gain.setTargetAtTime(params.rain * 0.18 * this.ambienceVolume, now, 0.15);
    }

    if (this.windGain) {
      const windLevel =
        ((params.racing ? Math.min(1, params.speedKmh / 260) * 0.15 : 0.02) +
          (params.windSpeed / 100) * 0.08) *
        this.ambienceVolume;
      this.windGain.gain.setTargetAtTime(windLevel, now, 0.12);
    }
  }

  private playExhaustPop(): void {
    if (!this.ctx || !this.master || !this.enabled || !this.noiseBuf) return;
    try {
      const now = this.ctx.currentTime;
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuf;
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(520, now);
      filter.frequency.exponentialRampToValueAtTime(120, now + 0.09);
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.11 * this.sfxVolume, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.095);
      src.connect(filter);
      filter.connect(gain);
      gain.connect(this.master);
      src.start(now);
      src.stop(now + 0.1);
    } catch {
      // ignore
    }
  }

  public playEngineStart(): void {
    if (!this.ctx || !this.master || !this.enabled) return;
    try {
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(48, now);
      osc.frequency.exponentialRampToValueAtTime(140, now + 0.18);
      osc.frequency.exponentialRampToValueAtTime(68, now + 0.42);
      gain.gain.setValueAtTime(0.01, now);
      gain.gain.linearRampToValueAtTime(0.18 * this.sfxVolume, now + 0.1);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.46);
      osc.connect(gain);
      gain.connect(this.master);
      osc.start(now);
      osc.stop(now + 0.48);
    } catch {
      // ignore
    }
  }

  public playCinematicStartup(): void {
    if (!this.started) this.start();
    if (!this.ctx || !this.master || !this.enabled) return;
    try {
      const now = this.ctx.currentTime;
      // Realistic V10/V12 ignition crank + dramatic bark + idle settle
      const sub = this.ctx.createOscillator();
      const lead = this.ctx.createOscillator();
      const filter = this.ctx.createBiquadFilter();
      const gain = this.ctx.createGain();
      sub.type = 'sawtooth';
      lead.type = 'triangle';
      filter.type = 'lowpass';
      filter.Q.value = 2.6;

      sub.frequency.setValueAtTime(34, now);
      sub.frequency.exponentialRampToValueAtTime(58, now + 0.35);
      sub.frequency.exponentialRampToValueAtTime(148, now + 0.65);
      sub.frequency.exponentialRampToValueAtTime(76, now + 1.35);
      sub.frequency.exponentialRampToValueAtTime(52, now + 2.2);

      lead.frequency.setValueAtTime(68, now);
      lead.frequency.exponentialRampToValueAtTime(296, now + 0.65);
      lead.frequency.exponentialRampToValueAtTime(152, now + 1.35);
      lead.frequency.exponentialRampToValueAtTime(104, now + 2.2);

      filter.frequency.setValueAtTime(220, now);
      filter.frequency.exponentialRampToValueAtTime(2200, now + 0.68);
      filter.frequency.exponentialRampToValueAtTime(680, now + 1.8);

      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.26 * this.sfxVolume, now + 0.14);
      gain.gain.linearRampToValueAtTime(0.32 * this.sfxVolume, now + 0.62);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 2.4);

      sub.connect(filter);
      lead.connect(filter);
      filter.connect(gain);
      gain.connect(this.master);
      sub.start(now);
      lead.start(now);
      sub.stop(now + 2.45);
      lead.stop(now + 2.45);

      // Subtle metallic racing sting chord as logo reveals
      const chordStart = now + 1.2;
      [110, 164.81, 220, 329.63].forEach((freq) => {
        const o = this.ctx!.createOscillator();
        const g = this.ctx!.createGain();
        const f = this.ctx!.createBiquadFilter();
        o.type = 'sawtooth';
        o.frequency.value = freq;
        f.type = 'lowpass';
        f.frequency.setValueAtTime(480, chordStart);
        f.frequency.exponentialRampToValueAtTime(1400, chordStart + 0.8);
        g.gain.setValueAtTime(0.001, chordStart);
        g.gain.linearRampToValueAtTime(0.04 * this.sfxVolume, chordStart + 0.45);
        g.gain.exponentialRampToValueAtTime(0.001, chordStart + 2.8);
        o.connect(f);
        f.connect(g);
        g.connect(this.master!);
        o.start(chordStart);
        o.stop(chordStart + 2.9);
      });
    } catch {
      // ignore autoplay restrictions
    }
  }

  public playShift(): void {
    if (!this.ctx || !this.master || !this.enabled || !this.noiseBuf) return;
    if (!this.canPlayCue('shift', 140)) return;
    try {
      const now = this.ctx.currentTime;
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuf;
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = 320;
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.16 * this.sfxVolume, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
      src.connect(filter);
      filter.connect(gain);
      gain.connect(this.master);
      src.start(now);
      src.stop(now + 0.1);
    } catch {
      // ignore
    }
  }

  public playCollision(intensity = 0.6, pan = 0): void {
    if (!this.ctx || !this.master || !this.enabled || !this.noiseBuf) return;
    if (!this.canPlayCue('collision', 180)) return;
    try {
      const now = this.ctx.currentTime;
      const amp = Math.max(0.1, Math.min(1, intensity)) * 0.45 * this.sfxVolume;
      const panner = this.ctx.createStereoPanner();
      panner.pan.value = Math.max(-0.85, Math.min(0.85, pan));
      panner.connect(this.master);

      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuf;
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(620, now);
      filter.frequency.exponentialRampToValueAtTime(140, now + 0.24);
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(amp, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
      src.connect(filter);
      filter.connect(gain);
      gain.connect(panner);
      src.start(now);
      src.stop(now + 0.3);

      // Low metallic thud
      const osc = this.ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(115, now);
      osc.frequency.exponentialRampToValueAtTime(38, now + 0.18);
      const oGain = this.ctx.createGain();
      oGain.gain.setValueAtTime(amp * 0.85, now);
      oGain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
      osc.connect(oGain);
      oGain.connect(panner);
      osc.start(now);
      osc.stop(now + 0.22);
    } catch {
      // ignore
    }
  }

  public playServiceChime(): void {
    if (!this.ctx || !this.master || !this.enabled) return;
    if (!this.canPlayCue('chime', 220)) return;
    try {
      const now = this.ctx.currentTime;
      [523.25, 659.25, 783.99].forEach((freq, idx) => {
        const osc = this.ctx!.createOscillator();
        const gain = this.ctx!.createGain();
        osc.type = 'sine';
        osc.frequency.value = freq;
        gain.gain.setValueAtTime(0.14 * this.sfxVolume, now + idx * 0.08);
        gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.08 + 0.22);
        osc.connect(gain);
        gain.connect(this.master!);
        osc.start(now + idx * 0.08);
        osc.stop(now + idx * 0.08 + 0.24);
      });
    } catch {
      // ignore
    }
  }

  public playPurchaseSuccess(): void {
    if (!this.ctx || !this.master || !this.enabled) return;
    if (!this.canPlayCue('purchase', 350)) return;
    try {
      const now = this.ctx.currentTime;
      [587.33, 739.99, 880, 1174.66].forEach((freq, idx) => {
        const osc = this.ctx!.createOscillator();
        const gain = this.ctx!.createGain();
        osc.type = 'triangle';
        osc.frequency.value = freq;
        gain.gain.setValueAtTime(0.13 * this.sfxVolume, now + idx * 0.065);
        gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.065 + 0.26);
        osc.connect(gain);
        gain.connect(this.master!);
        osc.start(now + idx * 0.065);
        osc.stop(now + idx * 0.065 + 0.28);
      });
    } catch {
      // ignore
    }
  }

  public playUpgradeSuccess(): void {
    if (!this.ctx || !this.master || !this.enabled) return;
    if (!this.canPlayCue('upgrade', 220)) return;
    try {
      const now = this.ctx.currentTime;
      [440, 554.37, 659.25].forEach((freq, idx) => {
        const osc = this.ctx!.createOscillator();
        const gain = this.ctx!.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, now + idx * 0.055);
        osc.frequency.exponentialRampToValueAtTime(freq * 1.12, now + idx * 0.055 + 0.14);
        gain.gain.setValueAtTime(0.12 * this.sfxVolume, now + idx * 0.055);
        gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.055 + 0.2);
        osc.connect(gain);
        gain.connect(this.master!);
        osc.start(now + idx * 0.055);
        osc.stop(now + idx * 0.055 + 0.22);
      });
    } catch {
      // ignore
    }
  }

  public playRaceFinish(won: boolean): void {
    if (!this.ctx || !this.master || !this.enabled) return;
    if (!this.canPlayCue('finish', 800)) return;
    try {
      const now = this.ctx.currentTime;
      const notes = won ? [523.25, 659.25, 783.99, 1046.5] : [392.0, 349.23, 329.63];
      notes.forEach((freq, idx) => {
        const osc = this.ctx!.createOscillator();
        const gain = this.ctx!.createGain();
        osc.type = won ? 'triangle' : 'sine';
        osc.frequency.value = freq;
        gain.gain.setValueAtTime(0.16 * this.sfxVolume, now + idx * 0.11);
        gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.11 + 0.42);
        osc.connect(gain);
        gain.connect(this.master!);
        osc.start(now + idx * 0.11);
        osc.stop(now + idx * 0.11 + 0.44);
      });
    } catch {
      // ignore
    }
  }

  public playCountdownBeep(go: boolean): void {
    if (!this.ctx || !this.master || !this.enabled) return;
    if (!this.canPlayCue(go ? 'cd-go' : 'cd-tick', 120)) return;
    try {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = go ? 880 : 440;
      gain.gain.value = 0.24 * this.sfxVolume;
      osc.connect(gain);
      gain.connect(this.master);
      osc.start();
      gain.gain.exponentialRampToValueAtTime(0.001, this.ctx.currentTime + (go ? 0.38 : 0.18));
      osc.stop(this.ctx.currentTime + (go ? 0.4 : 0.2));
    } catch {
      // ignore
    }
  }

  public playThunder(): void {
    if (!this.ctx || !this.master || !this.enabled || !this.noiseBuf) return;
    if (!this.canPlayCue('thunder', 1200)) return;
    try {
      const now = this.ctx.currentTime;
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuf;
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(420, now);
      filter.frequency.exponentialRampToValueAtTime(65, now + 2.2);
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.32 * this.ambienceVolume, now + 0.08);
      gain.gain.exponentialRampToValueAtTime(0.06 * this.ambienceVolume, now + 0.7);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 2.6);
      src.connect(filter);
      filter.connect(gain);
      gain.connect(this.master);
      src.start(now);
      src.stop(now + 2.7);
    } catch {
      // ignore
    }
  }

  public playUiClick(): void {
    if (!this.ctx || !this.master || !this.enabled) return;
    if (!this.canPlayCue('ui-click', 65)) return;
    try {
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(640, now);
      osc.frequency.exponentialRampToValueAtTime(920, now + 0.035);
      gain.gain.setValueAtTime(0.08 * this.sfxVolume, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.05);
      osc.connect(gain);
      gain.connect(this.master);
      osc.start(now);
      osc.stop(now + 0.055);
    } catch {
      // ignore
    }
  }

  public playNosActivate(): void {
    if (!this.ctx || !this.enabled) return;
    if (!this.canPlayCue('nos-on', 180)) return;
    try {
      const now = this.ctx.currentTime;
      // Zero-allocation instant jet whoosh sweep on pre-warmed continuous NOS nodes
      if (this.nosFilter) {
        this.nosFilter.frequency.cancelScheduledValues(now);
        this.nosFilter.frequency.setValueAtTime(560, now);
        this.nosFilter.frequency.exponentialRampToValueAtTime(2250, now + 0.16);
      }
      if (this.nosOscFilter) {
        this.nosOscFilter.frequency.cancelScheduledValues(now);
        this.nosOscFilter.frequency.setValueAtTime(420, now);
        this.nosOscFilter.frequency.exponentialRampToValueAtTime(980, now + 0.15);
      }
      if (this.nosGain) {
        this.nosGain.gain.cancelScheduledValues(now);
        this.nosGain.gain.setTargetAtTime(0.32 * this.sfxVolume, now, 0.018);
      }
      if (this.nosOscGain) {
        this.nosOscGain.gain.cancelScheduledValues(now);
        this.nosOscGain.gain.setTargetAtTime(0.11 * this.sfxVolume, now, 0.02);
      }
    } catch {
      // ignore
    }
  }

  public playNosDeactivate(): void {
    if (!this.ctx || !this.enabled) return;
    if (!this.canPlayCue('nos-off', 160)) return;
    try {
      const now = this.ctx.currentTime;
      // Zero-allocation smooth pressure release sweep on pre-warmed continuous NOS nodes
      if (this.nosFilter) {
        this.nosFilter.frequency.cancelScheduledValues(now);
        this.nosFilter.frequency.setValueAtTime(1900, now);
        this.nosFilter.frequency.exponentialRampToValueAtTime(640, now + 0.22);
      }
      if (this.nosOscFilter) {
        this.nosOscFilter.frequency.cancelScheduledValues(now);
        this.nosOscFilter.frequency.setValueAtTime(840, now);
        this.nosOscFilter.frequency.exponentialRampToValueAtTime(420, now + 0.2);
      }
      if (this.nosGain) {
        this.nosGain.gain.cancelScheduledValues(now);
        this.nosGain.gain.setTargetAtTime(0, now, 0.055);
      }
      if (this.nosOscGain) {
        this.nosOscGain.gain.cancelScheduledValues(now);
        this.nosOscGain.gain.setTargetAtTime(0, now, 0.045);
      }
    } catch {
      // ignore
    }
  }

  public playLoadingLogoIntro(fromUserGesture = false): void {
    if (!this.enabled) return;
    if (fromUserGesture && !this.started) this.start();
    if (!this.ctx || !this.master || this.ctx.state !== 'running') return;
    if (!this.canPlayCue('loading-logo', 900)) return;
    try {
      const now = this.ctx.currentTime;
      const notes = [146.83, 220.0, 293.66];
      notes.forEach((freq, idx) => {
        const osc = this.ctx!.createOscillator();
        const filter = this.ctx!.createBiquadFilter();
        const gain = this.ctx!.createGain();
        osc.type = idx === 0 ? 'triangle' : 'sine';
        osc.frequency.setValueAtTime(freq, now + idx * 0.055);
        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(750, now);
        filter.frequency.exponentialRampToValueAtTime(1650, now + 0.35);
        gain.gain.setValueAtTime(0.001, now + idx * 0.055);
        gain.gain.linearRampToValueAtTime(0.055 * this.sfxVolume, now + idx * 0.055 + 0.04);
        gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.055 + 0.48);
        osc.connect(filter);
        filter.connect(gain);
        gain.connect(this.master!);
        osc.start(now + idx * 0.055);
        osc.stop(now + idx * 0.055 + 0.5);
      });
    } catch {
      // Respect browser autoplay policies silently
    }
  }

  public startLoadingAmbience(fromUserGesture = false): void {
    if (!this.enabled) return;
    if (fromUserGesture && !this.started) this.start();
    if (!this.ctx || !this.master || this.ctx.state !== 'running') return;
    if (this.loadingAmbienceGain) return; // Never overlap existing ambience
    try {
      const now = this.ctx.currentTime;
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(240, now);

      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.042 * this.ambienceVolume, now + 0.35);

      const oscLow = this.ctx.createOscillator();
      oscLow.type = 'sine';
      oscLow.frequency.setValueAtTime(55, now);

      const oscFifth = this.ctx.createOscillator();
      oscFifth.type = 'triangle';
      oscFifth.frequency.setValueAtTime(82.41, now);

      oscLow.connect(filter);
      oscFifth.connect(filter);
      filter.connect(gain);
      gain.connect(this.master);
      oscLow.start(now);
      oscFifth.start(now);

      this.loadingAmbienceGain = gain;
      this.loadingAmbienceOscs = [oscLow, oscFifth];
    } catch {
      this.stopLoadingAmbience();
    }
  }

  public stopLoadingAmbience(): void {
    const oscs = this.loadingAmbienceOscs;
    const gain = this.loadingAmbienceGain;
    this.loadingAmbienceOscs = [];
    this.loadingAmbienceGain = null;
    if (!gain && oscs.length === 0) return;
    try {
      const ctx = this.ctx;
      const now = ctx ? ctx.currentTime : 0;
      if (gain && ctx) {
        gain.gain.cancelScheduledValues(now);
        gain.gain.setTargetAtTime(0.0001, now, 0.06);
      }
      for (const osc of oscs) {
        try {
          if (ctx) osc.stop(now + 0.14);
          else osc.stop();
        } catch {
          // ignore
        }
      }
    } catch {
      // ignore
    }
  }

  public playLoadingCompleteCue(): void {
    this.stopLoadingAmbience();
    if (!this.enabled || !this.ctx || !this.master || this.ctx.state !== 'running') return;
    if (!this.canPlayCue('loading-done', 400)) return;
    try {
      const now = this.ctx.currentTime;
      [523.25, 659.25].forEach((freq, idx) => {
        const osc = this.ctx!.createOscillator();
        const gain = this.ctx!.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, now + idx * 0.065);
        gain.gain.setValueAtTime(0.001, now + idx * 0.065);
        gain.gain.linearRampToValueAtTime(0.075 * this.sfxVolume, now + idx * 0.065 + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.065 + 0.22);
        osc.connect(gain);
        gain.connect(this.master!);
        osc.start(now + idx * 0.065);
        osc.stop(now + idx * 0.065 + 0.24);
      });
    } catch {
      // ignore
    }
  }

  public playRaceReadyChime(): void {
    this.stopLoadingAmbience();
    if (!this.enabled || !this.ctx || !this.master || this.ctx.state !== 'running') return;
    if (!this.canPlayCue('race-ready', 500)) return;
    try {
      const now = this.ctx.currentTime;
      [440, 587.33, 880].forEach((freq, idx) => {
        const osc = this.ctx!.createOscillator();
        const gain = this.ctx!.createGain();
        osc.type = idx === 2 ? 'triangle' : 'sine';
        osc.frequency.setValueAtTime(freq, now + idx * 0.055);
        gain.gain.setValueAtTime(0.001, now + idx * 0.055);
        gain.gain.linearRampToValueAtTime(0.085 * this.sfxVolume, now + idx * 0.055 + 0.025);
        gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.055 + 0.28);
        osc.connect(gain);
        gain.connect(this.master!);
        osc.start(now + idx * 0.055);
        osc.stop(now + idx * 0.055 + 0.3);
      });
    } catch {
      // ignore
    }
  }

  public dispose(): void {
    this.stopLoadingAmbience();
    try {
      this.ctx?.close();
    } catch {
      // ignore
    }
    this.started = false;
  }
}
