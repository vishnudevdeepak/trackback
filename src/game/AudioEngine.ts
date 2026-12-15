export type ReversibleSoundId = 'doorSlam' | 'fuseSpark' | 'lampFlicker' | 'gunshot';

interface SoundPair {
  forward: AudioBuffer;
  reverse: AudioBuffer;
}

function reverseAudioBuffer(ctx: AudioContext, src: AudioBuffer): AudioBuffer {
  const out = ctx.createBuffer(src.numberOfChannels, src.length, src.sampleRate);
  for (let ch = 0; ch < src.numberOfChannels; ch++) {
    const inData = src.getChannelData(ch);
    const outData = out.getChannelData(ch);
    const len = inData.length;
    for (let i = 0; i < len; i++) {
      outData[i] = inData[len - 1 - i];
    }
  }
  return out;
}

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private rainGain: GainNode | null = null;
  private rewindHumGain: GainNode | null = null;

  private pairs: Partial<Record<ReversibleSoundId, SoundPair>> = {};
  private latchBuffer: AudioBuffer | null = null;
  private bulbSwapBuffer: AudioBuffer | null = null;
  private corruptBuffer: AudioBuffer | null = null;
  private unlocked = false;

  public unlock(): boolean {
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return false;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = 0.72;
      this.masterGain.connect(this.ctx.destination);
      this.buildBuffers();
      this.startAmbientLoops();
    }

    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    this.unlocked = true;
    return true;
  }

  public isUnlocked(): boolean {
    return this.unlocked;
  }

  private buildBuffers(): void {
    if (!this.ctx) return;
    const sr = this.ctx.sampleRate;

    // 1. Heavy Door Slam (0.5s)
    const slamBuf = this.ctx.createBuffer(1, Math.floor(sr * 0.5), sr);
    const slam = slamBuf.getChannelData(0);
    for (let i = 0; i < slam.length; i++) {
      const t = i / sr;
      const thud = Math.sin(2 * Math.PI * (135 * Math.exp(-t * 14) + 34) * t) * Math.exp(-t * 11);
      const latch = t < 0.04 ? (Math.random() * 2 - 1) * Math.exp(-t * 60) * 0.65 : 0;
      const rattle = Math.sin(2 * Math.PI * 220 * t) * Math.exp(-t * 18) * 0.2;
      slam[i] = Math.max(-1, Math.min(1, (thud * 0.9 + latch + rattle) * 0.95));
    }
    this.pairs.doorSlam = { forward: slamBuf, reverse: reverseAudioBuffer(this.ctx, slamBuf) };

    // 1b. Fuse Box Electrical Arc / Crackling Spark (0.6s)
    const sparkBuf = this.ctx.createBuffer(1, Math.floor(sr * 0.6), sr);
    const spark = sparkBuf.getChannelData(0);
    for (let i = 0; i < spark.length; i++) {
      const t = i / sr;
      const crackle = Math.sin(2 * Math.PI * (48 + Math.sin(t * 70) * 14) * t) * 0.35;
      const arc = (Math.random() * 2 - 1) * (Math.sin(t * 95) > 0.15 ? 0.85 : 0.18);
      const buzz = Math.sin(2 * Math.PI * 120 * t) * 0.25;
      spark[i] = Math.max(-1, Math.min(1, (crackle + arc + buzz) * Math.exp(-t * 2.8)));
    }
    this.pairs.fuseSpark = {
      forward: sparkBuf,
      reverse: reverseAudioBuffer(this.ctx, sparkBuf),
    };

    // 2. Street Lamp Faulty Bulb Flicker & Blowout (1.35s)
    const flickerBuf = this.ctx.createBuffer(1, Math.floor(sr * 1.35), sr);
    const flick = flickerBuf.getChannelData(0);
    for (let i = 0; i < flick.length; i++) {
      const t = i / sr;
      const stutter = Math.sin(2 * Math.PI * 11 * t) * 0.5 + 0.5 > 0.35 ? 1.0 : 0.12;
      const ballast =
        (Math.sin(2 * Math.PI * 60 * t) * 0.3 +
          Math.sin(2 * Math.PI * 180 * t) * 0.28 +
          Math.sin(2 * Math.PI * 420 * t) * 0.12) *
        stutter;
      const pop =
        t > 1.2 && t < 1.34
          ? Math.sin(2 * Math.PI * 900 * Math.exp(-(t - 1.2) * 30) * (t - 1.2)) *
            Math.exp(-(t - 1.2) * 28) *
            0.75
          : 0;
      const fadeOut = t < 1.2 ? 1.0 : Math.exp(-(t - 1.2) * 16);
      flick[i] = Math.max(-1, Math.min(1, (ballast * fadeOut + pop) * 0.8));
    }
    this.pairs.lampFlicker = {
      forward: flickerBuf,
      reverse: reverseAudioBuffer(this.ctx, flickerBuf),
    };

    // 3. Alleyway Gunshot + Echo (0.95s)
    const shotBuf = this.ctx.createBuffer(1, Math.floor(sr * 0.95), sr);
    const shot = shotBuf.getChannelData(0);
    for (let i = 0; i < shot.length; i++) {
      const t = i / sr;
      const crack = (Math.random() * 2 - 1) * Math.exp(-t * 24) * 1.1;
      const boom = Math.sin(2 * Math.PI * 85 * Math.exp(-t * 9) * t) * Math.exp(-t * 9) * 0.9;
      const echo = (Math.random() * 2 - 1) * Math.exp(-t * 4.5) * 0.25;
      shot[i] = Math.max(-1, Math.min(1, crack + boom + echo));
    }
    this.pairs.gunshot = { forward: shotBuf, reverse: reverseAudioBuffer(this.ctx, shotBuf) };

    // 4. Door Latch Click (0.14s)
    this.latchBuffer = this.ctx.createBuffer(1, Math.floor(sr * 0.14), sr);
    const latch = this.latchBuffer.getChannelData(0);
    for (let i = 0; i < latch.length; i++) {
      const t = i / sr;
      latch[i] =
        (Math.sin(2 * Math.PI * 520 * t) * 0.4 + (Math.random() * 2 - 1) * 0.35) *
        Math.exp(-t * 36);
    }

    // 5. Bulb Grab / Screw-In Chime + Click (0.22s)
    this.bulbSwapBuffer = this.ctx.createBuffer(1, Math.floor(sr * 0.22), sr);
    const bulb = this.bulbSwapBuffer.getChannelData(0);
    for (let i = 0; i < bulb.length; i++) {
      const t = i / sr;
      const glass = Math.sin(2 * Math.PI * 1450 * t) * Math.exp(-t * 24) * 0.35;
      const twist = (Math.random() * 2 - 1) * Math.exp(-t * 45) * 0.3;
      const hum = Math.sin(2 * Math.PI * 240 * t) * Math.exp(-t * 14) * 0.25;
      bulb[i] = Math.max(-1, Math.min(1, glass + twist + hum));
    }

    // 6. Tape Corrupted Static Tear (0.75s)
    this.corruptBuffer = this.ctx.createBuffer(1, Math.floor(sr * 0.75), sr);
    const corr = this.corruptBuffer.getChannelData(0);
    for (let i = 0; i < corr.length; i++) {
      const t = i / sr;
      const screech = Math.sin(2 * Math.PI * (340 + Math.sin(t * 50) * 180) * t) * 0.25;
      const snow = (Math.random() * 2 - 1) * 0.65;
      corr[i] = Math.max(-1, Math.min(1, (screech + snow) * Math.exp(-t * 1.8)));
    }
  }

  private startAmbientLoops(): void {
    if (!this.ctx || !this.masterGain) return;
    const sr = this.ctx.sampleRate;

    const rainBuf = this.ctx.createBuffer(1, sr * 2, sr);
    const rainData = rainBuf.getChannelData(0);
    let lastOut = 0;
    for (let i = 0; i < rainData.length; i++) {
      const white = Math.random() * 2 - 1;
      lastOut = (lastOut + 0.04 * white) / 1.04;
      rainData[i] = lastOut * 1.8 + white * 0.12;
    }

    const rainSrc = this.ctx.createBufferSource();
    rainSrc.buffer = rainBuf;
    rainSrc.loop = true;

    const rainFilter = this.ctx.createBiquadFilter();
    rainFilter.type = 'bandpass';
    rainFilter.frequency.value = 1400;
    rainFilter.Q.value = 0.6;

    this.rainGain = this.ctx.createGain();
    this.rainGain.gain.value = 0.11;

    rainSrc.connect(rainFilter);
    rainFilter.connect(this.rainGain);
    this.rainGain.connect(this.masterGain);
    rainSrc.start();

    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.value = 185;
    this.rewindHumGain = this.ctx.createGain();
    this.rewindHumGain.gain.value = 0;
    osc.connect(this.rewindHumGain);
    this.rewindHumGain.connect(this.masterGain);
    osc.start();
  }

  public setTransportState(_isRewinding: boolean, isPaused: boolean): void {
    if (!this.ctx || !this.rainGain || !this.rewindHumGain) return;
    const now = this.ctx.currentTime;
    this.rainGain.gain.setTargetAtTime(isPaused ? 0.05 : 0.12, now, 0.08);
    this.rewindHumGain.gain.setTargetAtTime(0, now, 0.06);
  }

  public playTimelineSound(id: ReversibleSoundId, reversed: boolean, volume = 0.8): void {
    if (!this.ctx || !this.masterGain || !this.unlocked) return;
    const pair = this.pairs[id];
    if (!pair) return;

    const src = this.ctx.createBufferSource();
    src.buffer = reversed ? pair.reverse : pair.forward;
    const gain = this.ctx.createGain();
    gain.gain.value = volume;
    src.connect(gain);
    gain.connect(this.masterGain);
    src.start();
  }

  public playDoorLatch(): void {
    if (!this.ctx || !this.masterGain || !this.latchBuffer || !this.unlocked) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.latchBuffer;
    const gain = this.ctx.createGain();
    gain.gain.value = 0.55;
    src.connect(gain);
    gain.connect(this.masterGain);
    src.start();
  }

  public playBulbSwap(): void {
    if (!this.ctx || !this.masterGain || !this.bulbSwapBuffer || !this.unlocked) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.bulbSwapBuffer;
    const gain = this.ctx.createGain();
    gain.gain.value = 0.65;
    src.connect(gain);
    gain.connect(this.masterGain);
    src.start();
  }

  public playTapeCorrupted(): void {
    if (!this.ctx || !this.masterGain || !this.corruptBuffer || !this.unlocked) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.corruptBuffer;
    const gain = this.ctx.createGain();
    gain.gain.value = 0.85;
    src.connect(gain);
    gain.connect(this.masterGain);
    src.start();
  }
}
