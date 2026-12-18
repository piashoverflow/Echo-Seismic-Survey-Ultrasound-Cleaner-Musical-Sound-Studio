import { SoundMode } from '../types';

let sharedCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  if (!sharedCtx) {
    sharedCtx = new Ctx();
  }
  if (sharedCtx.state === 'suspended') {
    sharedCtx.resume().catch(() => {});
  }
  return sharedCtx;
}

/**
 * Synthesizes a crisp, realistic acoustic call/clap burst at a given AudioContext time.
 */
function scheduleAcousticBurst(
  ctx: AudioContext,
  startTime: number,
  freq: number,
  gainPeak: number,
  panValue: number = 0
): void {
  const osc = ctx.createOscillator();
  const harmonic = ctx.createOscillator();
  const gain = ctx.createGain();
  const panner = ctx.createStereoPanner ? ctx.createStereoPanner() : null;

  osc.type = 'triangle';
  harmonic.type = 'sine';
  osc.frequency.setValueAtTime(freq, startTime);
  osc.frequency.exponentialRampToValueAtTime(freq * 0.92, startTime + 0.08);
  harmonic.frequency.setValueAtTime(freq * 2, startTime);

  const harmGain = ctx.createGain();
  harmGain.gain.setValueAtTime(0.32, startTime);

  gain.gain.setValueAtTime(0.0001, startTime);
  gain.gain.exponentialRampToValueAtTime(Math.max(0.004, gainPeak), startTime + 0.01);
  gain.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.09);

  osc.connect(gain);
  harmonic.connect(harmGain);
  harmGain.connect(gain);

  if (panner) {
    panner.pan.setValueAtTime(Math.max(-0.8, Math.min(0.8, panValue)), startTime);
    gain.connect(panner);
    panner.connect(ctx.destination);
  } else {
    gain.connect(ctx.destination);
  }

  osc.start(startTime);
  harmonic.start(startTime);
  osc.stop(startTime + 0.1);
  harmonic.stop(startTime + 0.1);
}

/**
 * Plays a short crisp acoustic call and its delayed echo after `delaySec` seconds.
 * Volume is strictly capped for ear safety.
 */
export function playEchoPing(delaySec: number, isDistinct: boolean): void {
  const ctx = getAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime;
  // Original call
  scheduleAcousticBurst(ctx, now, 620, 0.15, 0);

  // Reflected echo (clamped to audible delay range 0.025s - 1.8s)
  const clampedDelay = Math.max(0.025, Math.min(1.8, delaySec));
  scheduleAcousticBurst(ctx, now + clampedDelay, isDistinct ? 570 : 610, 0.095, 0.25);
}

export interface ScheduledEchoEvent {
  delaySec: number;
  pan: number; // -0.65 (left wall), 0 (both), +0.65 (right wall)
  order: number; // 1..5
}

/**
 * Plays the original sound followed by 1st, 2nd, 3rd, 4th, and 5th echoes
 * with realistic attenuation and directional stereo panning!
 */
export function playMultiEchoSequence(
  echoes: ScheduledEchoEvent[],
  timeScaleMultiplier: number = 1
): void {
  const ctx = getAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime;
  // Original shout/call from the observer
  scheduleAcousticBurst(ctx, now, 640, 0.16, 0);

  // Schedule 1st through 5th echoes with natural acoustic decay
  const gainSteps = [0.125, 0.095, 0.072, 0.054, 0.04];
  const freqSteps = [600, 575, 550, 525, 500];

  echoes.slice(0, 5).forEach((ev, idx) => {
    const scaledDelay = Math.max(0.03, Math.min(8.5, ev.delaySec * timeScaleMultiplier));
    const peak = gainSteps[idx] ?? 0.035;
    const freq = freqSteps[idx] ?? 500;
    scheduleAcousticBurst(ctx, now + scaledDelay, freq, peak, ev.pan);
  });
}

/**
 * Plays a low seismic thump cue when triggering Module 2 Seismic Survey.
 */
export function playSeismicThump(): void {
  const ctx = getAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();

  osc.type = 'triangle';
  osc.frequency.setValueAtTime(110, now);
  osc.frequency.exponentialRampToValueAtTime(38, now + 0.28);

  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.linearRampToValueAtTime(0.18, now + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.32);

  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + 0.35);
}

/**
 * Real-time continuous synthesizer for Module 3 (Musical Sound Harmonics vs Noise).
 * Volume is strictly capped at a comfortable, hearing-safe level regardless of simulated dB.
 */
export class StudioSoundSynth {
  private isPlaying = false;
  private masterGain: GainNode | null = null;
  private osc1: OscillatorNode | null = null;
  private osc2: OscillatorNode | null = null;
  private osc3: OscillatorNode | null = null;
  private gain1: GainNode | null = null;
  private gain2: GainNode | null = null;
  private gain3: GainNode | null = null;
  private noiseSource: AudioBufferSourceNode | null = null;
  private noiseGain: GainNode | null = null;
  private noiseFilter: BiquadFilterNode | null = null;

  public start(params: {
    mode: SoundMode;
    f0: number;
    amplitude: number; // 0..1
    h2: number; // 0..1
    h3: number; // 0..1
  }): void {
    const ctx = getAudioContext();
    if (!ctx) return;
    if (this.isPlaying) {
      this.update(params);
      return;
    }

    const now = ctx.currentTime;
    this.masterGain = ctx.createGain();
    this.masterGain.gain.setValueAtTime(0.0001, now);
    this.masterGain.connect(ctx.destination);

    // Additive musical harmonics
    this.osc1 = ctx.createOscillator();
    this.osc2 = ctx.createOscillator();
    this.osc3 = ctx.createOscillator();
    this.osc1.type = 'sine';
    this.osc2.type = 'sine';
    this.osc3.type = 'sine';

    this.gain1 = ctx.createGain();
    this.gain2 = ctx.createGain();
    this.gain3 = ctx.createGain();

    this.osc1.connect(this.gain1);
    this.osc2.connect(this.gain2);
    this.osc3.connect(this.gain3);
    this.gain1.connect(this.masterGain);
    this.gain2.connect(this.masterGain);
    this.gain3.connect(this.masterGain);

    // Filtered noise generator
    const bufferSize = ctx.sampleRate * 2;
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let lastOut = 0;
    for (let i = 0; i < bufferSize; i++) {
      const white = Math.random() * 2 - 1;
      // Softened brown/pink-ish noise for harsh yet comfortable demo
      data[i] = (lastOut + 0.08 * white) / 1.08;
      lastOut = data[i];
      data[i] *= 2.8;
    }

    this.noiseSource = ctx.createBufferSource();
    this.noiseSource.buffer = buffer;
    this.noiseSource.loop = true;

    this.noiseFilter = ctx.createBiquadFilter();
    this.noiseFilter.type = 'bandpass';
    this.noiseFilter.frequency.setValueAtTime(950, now);
    this.noiseFilter.Q.setValueAtTime(0.8, now);

    this.noiseGain = ctx.createGain();
    this.noiseSource.connect(this.noiseFilter);
    this.noiseFilter.connect(this.noiseGain);
    this.noiseGain.connect(this.masterGain);

    this.osc1.start(now);
    this.osc2.start(now);
    this.osc3.start(now);
    this.noiseSource.start(now);

    this.isPlaying = true;
    this.update(params);
  }

  public update(params: {
    mode: SoundMode;
    f0: number;
    amplitude: number;
    h2: number;
    h3: number;
  }): void {
    const ctx = getAudioContext();
    if (!ctx || !this.isPlaying || !this.masterGain) return;

    const now = ctx.currentTime;
    // Strictly cap audio volume between 0.015 and 0.14 for ear safety
    const safeVol = 0.015 + Math.min(1, Math.max(0, params.amplitude)) * 0.125;
    this.masterGain.gain.setTargetAtTime(safeVol, now, 0.04);

    if (this.osc1 && this.osc2 && this.osc3 && this.gain1 && this.gain2 && this.gain3 && this.noiseGain) {
      this.osc1.frequency.setTargetAtTime(params.f0, now, 0.03);
      this.osc2.frequency.setTargetAtTime(params.f0 * 2, now, 0.03);
      this.osc3.frequency.setTargetAtTime(params.f0 * 3, now, 0.03);

      if (params.mode === 'musical') {
        const norm = 1 + params.h2 * 0.6 + params.h3 * 0.4;
        this.gain1.gain.setTargetAtTime(1 / norm, now, 0.03);
        this.gain2.gain.setTargetAtTime((params.h2 * 0.6) / norm, now, 0.03);
        this.gain3.gain.setTargetAtTime((params.h3 * 0.4) / norm, now, 0.03);
        this.noiseGain.gain.setTargetAtTime(0.0001, now, 0.03);
      } else {
        this.gain1.gain.setTargetAtTime(0.0001, now, 0.03);
        this.gain2.gain.setTargetAtTime(0.0001, now, 0.03);
        this.gain3.gain.setTargetAtTime(0.0001, now, 0.03);
        this.noiseGain.gain.setTargetAtTime(0.75, now, 0.03);
        if (this.noiseFilter) {
          this.noiseFilter.frequency.setTargetAtTime(550 + params.f0 * 1.4, now, 0.05);
        }
      }
    }
  }

  public stop(): void {
    const ctx = getAudioContext();
    if (!this.isPlaying) return;
    this.isPlaying = false;

    const now = ctx ? ctx.currentTime : 0;
    try {
      if (this.masterGain && ctx) {
        this.masterGain.gain.setTargetAtTime(0.0001, now, 0.02);
      }
      const stopNodes = () => {
        try {
          this.osc1?.stop();
          this.osc2?.stop();
          this.osc3?.stop();
          this.noiseSource?.stop();
          this.osc1?.disconnect();
          this.osc2?.disconnect();
          this.osc3?.disconnect();
          this.noiseSource?.disconnect();
          this.masterGain?.disconnect();
        } catch {
          // Ignore already-stopped nodes
        }
        this.osc1 = null;
        this.osc2 = null;
        this.osc3 = null;
        this.noiseSource = null;
        this.masterGain = null;
      };
      setTimeout(stopNodes, 80);
    } catch {
      // Ignore cleanup errors
    }
  }
}
