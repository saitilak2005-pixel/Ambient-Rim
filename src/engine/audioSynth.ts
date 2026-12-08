import {
  BassSmootherState,
  computeMagnitudeSpectrum,
  createBassSmootherState,
  extractBassEnergy,
  stepBassSmoother,
} from './dsp';

export interface SynthTrackProfile {
  bpm: number;
  rootMidi: number;
  bassPattern: number[];
  kickSteps: number[];
  snareSteps: number[];
  chordIntervals: number[];
  durationSec: number;
}

export interface AudioAnalysisFrame {
  bass: number;
  beatPulse: number;
  beatPhase: number; // 0..1 within current quarter-note beat
  bars: Float32Array;
  sourceMode: 'webaudio' | 'custom-file' | 'clock-locked';
}

const FFT_SIZE = 1024;
const BAR_COUNT = 28;
const LOOKAHEAD_MS = 25;
const SCHEDULE_AHEAD_SEC = 0.12;

function midiToHz(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

/**
 * Sample-accurate Web Audio master clock & lookahead synthesizer.
 * Eliminates JS setInterval drift by anchoring every kick, bass note, and
 * playback timestamp directly to AudioContext.currentTime (or HTMLAudioElement.currentTime
 * for uploaded audio files), so rim lights, album breathing, and kinetic lyrics stay
 * locked to the exact beat.
 */
export class SyncedAudioEngine {
  private ctx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private masterGain: GainNode | null = null;
  private timeDomainBuffer = new Float32Array(FFT_SIZE);
  private fallbackPcmBuffer = new Float32Array(FFT_SIZE);
  private spectrumBars = new Float32Array(BAR_COUNT);

  private customAudioEl: HTMLAudioElement | null = null;
  private customSourceNode: MediaElementAudioSourceNode | null = null;
  private customObjectUrl: string | null = null;
  private isCustomFile = false;

  private profile: SynthTrackProfile = {
    bpm: 112,
    rootMidi: 41,
    bassPattern: [0, -1, 0, 7, 3, -1, 5, 3, 0, -1, 0, 7, 10, -1, 7, 5],
    kickSteps: [0, 4, 8, 12, 14],
    snareSteps: [4, 12],
    chordIntervals: [0, 3, 7, 10],
    durationSec: 48,
  };

  private isPlaying = false;
  private isMuted = false;

  // Master clock anchors (both Web Audio clock and performance.now fallback)
  private playStartCtxTime = 0;
  private playStartPerfMs = 0;
  private pausedAtSec = 0;

  // Lookahead scheduler cursor
  private nextStepIndex = 0;
  private schedulerTimer: number | null = null;
  private smoother: BassSmootherState = createBassSmootherState();

  public setProfile(profile: SynthTrackProfile, resetPosition = true): void {
    this.profile = profile;
    if (resetPosition) {
      this.seekTo(0);
    }
  }

  public getIsPlaying(): boolean {
    return this.isPlaying;
  }

  public getIsMuted(): boolean {
    return this.isMuted;
  }

  public getIsCustomFile(): boolean {
    return this.isCustomFile;
  }

  public getDurationSec(): number {
    if (this.isCustomFile && this.customAudioEl && Number.isFinite(this.customAudioEl.duration) && this.customAudioEl.duration > 0) {
      return this.customAudioEl.duration;
    }
    return this.profile.durationSec;
  }

  /**
   * Single source of truth for track playback position.
   * Derived directly from AudioContext.currentTime or HTMLAudioElement.currentTime.
   */
  public getCurrentTimeSec(): number {
    if (this.isCustomFile && this.customAudioEl) {
      return this.customAudioEl.currentTime || 0;
    }

    const dur = Math.max(1, this.profile.durationSec);
    if (!this.isPlaying) {
      return this.pausedAtSec % dur;
    }

    if (this.ctx && this.ctx.state === 'running') {
      const elapsed = Math.max(0, this.ctx.currentTime - this.playStartCtxTime);
      return elapsed % dur;
    }

    const elapsedPerf = Math.max(0, (performance.now() - this.playStartPerfMs) / 1000);
    return elapsedPerf % dur;
  }

  private ensureAudioContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;

      this.ctx = new AudioCtx();
      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = FFT_SIZE;
      this.analyser.smoothingTimeConstant = 0.25;

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.isMuted ? 0 : 0.42;

      this.masterGain.connect(this.analyser);
      this.analyser.connect(this.ctx.destination);
    }
    return this.ctx;
  }

  public async play(fromUserGesture = false): Promise<void> {
    if (this.isPlaying) {
      if (fromUserGesture && this.ctx && this.ctx.state === 'suspended') {
        await this.ctx.resume().catch(() => {});
        this.resyncClockAnchors(this.getCurrentTimeSec());
      }
      return;
    }

    this.isPlaying = true;
    const ctx = this.ensureAudioContext();

    if (this.isCustomFile && this.customAudioEl) {
      if (ctx && ctx.state === 'suspended' && fromUserGesture) {
        await ctx.resume().catch(() => {});
      }
      await this.customAudioEl.play().catch(() => {});
      return;
    }

    if (ctx && ctx.state === 'suspended' && fromUserGesture) {
      await ctx.resume().catch(() => {});
    }

    this.resyncClockAnchors(this.pausedAtSec);
    this.startLookaheadScheduler();
  }

  public pause(): void {
    if (!this.isPlaying) return;
    this.pausedAtSec = this.getCurrentTimeSec();
    this.isPlaying = false;
    this.stopLookaheadScheduler();

    if (this.isCustomFile && this.customAudioEl) {
      this.customAudioEl.pause();
    }
  }

  public seekTo(seconds: number): void {
    const dur = Math.max(1, this.getDurationSec());
    const clamped = Math.min(dur - 0.05, Math.max(0, seconds));

    if (this.isCustomFile && this.customAudioEl) {
      this.customAudioEl.currentTime = clamped;
      this.pausedAtSec = clamped;
      return;
    }

    this.pausedAtSec = clamped;
    this.resyncClockAnchors(clamped);
  }

  public setMuted(muted: boolean): void {
    this.isMuted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 0.42, this.ctx.currentTime, 0.02);
    }
    if (this.customAudioEl) {
      this.customAudioEl.muted = muted;
    }
  }

  public async loadCustomAudioFile(file: File): Promise<{ durationSec: number }> {
    this.stopLookaheadScheduler();
    this.clearCustomAudio();

    const ctx = this.ensureAudioContext();
    if (ctx && ctx.state === 'suspended') {
      await ctx.resume().catch(() => {});
    }

    const url = URL.createObjectURL(file);
    this.customObjectUrl = url;

    const audioEl = new Audio(url);
    audioEl.crossOrigin = 'anonymous';
    audioEl.loop = true;
    audioEl.muted = this.isMuted;

    await new Promise<void>((resolve) => {
      const done = () => resolve();
      audioEl.addEventListener('loadedmetadata', done, { once: true });
      audioEl.addEventListener('error', done, { once: true });
      setTimeout(done, 1500);
    });

    if (ctx && this.masterGain) {
      this.customSourceNode = ctx.createMediaElementSource(audioEl);
      this.customSourceNode.connect(this.masterGain);
    }

    this.customAudioEl = audioEl;
    this.isCustomFile = true;
    this.pausedAtSec = 0;
    this.isPlaying = true;
    await audioEl.play().catch(() => {});

    return {
      durationSec: Number.isFinite(audioEl.duration) && audioEl.duration > 0 ? audioEl.duration : 180,
    };
  }

  public async loadStreamUrl(streamUrl: string): Promise<{ durationSec: number }> {
    this.stopLookaheadScheduler();
    this.clearCustomAudio();

    const ctx = this.ensureAudioContext();
    if (ctx && ctx.state === 'suspended') {
      await ctx.resume().catch(() => {});
    }

    const audioEl = new Audio(streamUrl);
    audioEl.crossOrigin = 'anonymous';
    audioEl.loop = false;
    audioEl.muted = this.isMuted;

    await new Promise<void>((resolve) => {
      const done = () => resolve();
      audioEl.addEventListener('loadedmetadata', done, { once: true });
      audioEl.addEventListener('error', done, { once: true });
      setTimeout(done, 1500);
    });

    if (ctx && this.masterGain) {
      try {
        this.customSourceNode = ctx.createMediaElementSource(audioEl);
        this.customSourceNode.connect(this.masterGain);
      } catch {
        // Fall back to regular element playback if CORS prevents node attach
      }
    }

    this.customAudioEl = audioEl;
    this.isCustomFile = true;
    this.pausedAtSec = 0;
    this.isPlaying = true;
    await audioEl.play().catch(() => {});

    return {
      durationSec: Number.isFinite(audioEl.duration) && audioEl.duration > 0 ? audioEl.duration : 30,
    };
  }

  public clearCustomAudio(): void {
    if (this.customAudioEl) {
      this.customAudioEl.pause();
      this.customAudioEl.src = '';
      this.customAudioEl = null;
    }
    if (this.customSourceNode) {
      try {
        this.customSourceNode.disconnect();
      } catch {
        // Ignore disconnect errors
      }
      this.customSourceNode = null;
    }
    if (this.customObjectUrl) {
      URL.revokeObjectURL(this.customObjectUrl);
      this.customObjectUrl = null;
    }
    this.isCustomFile = false;
  }

  private resyncClockAnchors(positionSec: number): void {
    const sixteenthSec = 60 / this.profile.bpm / 4;
    this.playStartPerfMs = performance.now() - positionSec * 1000;
    if (this.ctx) {
      this.playStartCtxTime = this.ctx.currentTime - positionSec;
    }
    this.nextStepIndex = Math.floor(positionSec / sixteenthSec);
  }

  private startLookaheadScheduler(): void {
    this.stopLookaheadScheduler();
    this.schedulerTimer = window.setInterval(() => this.scheduleAhead(), LOOKAHEAD_MS);
    this.scheduleAhead();
  }

  private stopLookaheadScheduler(): void {
    if (this.schedulerTimer !== null) {
      window.clearInterval(this.schedulerTimer);
      this.schedulerTimer = null;
    }
  }

  private scheduleAhead(): void {
    if (!this.isPlaying || this.isCustomFile || !this.ctx || !this.masterGain) return;
    if (this.ctx.state !== 'running') return;

    const sixteenthSec = 60 / this.profile.bpm / 4;
    const horizon = this.ctx.currentTime + SCHEDULE_AHEAD_SEC;

    while (this.playStartCtxTime + this.nextStepIndex * sixteenthSec < horizon) {
      const stepTime = this.playStartCtxTime + this.nextStepIndex * sixteenthSec;
      if (stepTime >= this.ctx.currentTime - 0.04) {
        this.triggerStepAt(this.nextStepIndex % 16, Math.max(this.ctx.currentTime, stepTime), sixteenthSec);
      }
      this.nextStepIndex++;
    }
  }

  private triggerStepAt(stepInBar: number, time: number, sixteenthSec: number): void {
    if (!this.ctx || !this.masterGain) return;

    // Punchy analog sub-kick synchronized to exact beat grid
    if (this.profile.kickSteps.includes(stepInBar)) {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(142, time);
      osc.frequency.exponentialRampToValueAtTime(44, time + 0.09);

      gain.gain.setValueAtTime(0.0001, time);
      gain.gain.linearRampToValueAtTime(0.88, time + 0.005);
      gain.gain.exponentialRampToValueAtTime(0.0001, time + 0.28);

      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(time);
      osc.stop(time + 0.3);
    }

    // Sub/bass groove note
    const semi = this.profile.bassPattern[stepInBar] ?? -1;
    if (semi >= 0) {
      const osc = this.ctx.createOscillator();
      const filter = this.ctx.createBiquadFilter();
      const gain = this.ctx.createGain();

      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(midiToHz(this.profile.rootMidi + semi), time);

      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(320, time);
      filter.frequency.exponentialRampToValueAtTime(115, time + sixteenthSec * 1.4);

      gain.gain.setValueAtTime(0.0001, time);
      gain.gain.linearRampToValueAtTime(0.32, time + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, time + sixteenthSec * 1.65);

      osc.connect(filter);
      filter.connect(gain);
      gain.connect(this.masterGain);
      osc.start(time);
      osc.stop(time + sixteenthSec * 1.7);
    }

    // Warm ambient pad swell on bar downbeat
    if (stepInBar === 0) {
      const chordDur = sixteenthSec * 15.5;
      for (const interval of this.profile.chordIntervals) {
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(midiToHz(this.profile.rootMidi + 12 + interval), time);

        gain.gain.setValueAtTime(0.0001, time);
        gain.gain.linearRampToValueAtTime(0.06, time + 0.25);
        gain.gain.exponentialRampToValueAtTime(0.0001, time + chordDur);

        osc.connect(gain);
        gain.connect(this.masterGain);
        osc.start(time);
        osc.stop(time + chordDur + 0.05);
      }
    }

    // Subtle crisp snare/clap texture on backbeats
    if (this.profile.snareSteps.includes(stepInBar)) {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(210, time);
      osc.frequency.exponentialRampToValueAtTime(95, time + 0.07);
      gain.gain.setValueAtTime(0.0001, time);
      gain.gain.linearRampToValueAtTime(0.16, time + 0.004);
      gain.gain.exponentialRampToValueAtTime(0.0001, time + 0.11);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(time);
      osc.stop(time + 0.12);
    }
  }

  /**
   * Samples the real-time FFT and beat onset detector on each animation frame.
   * When Web Audio is active (unmuted or custom file), analyzes live AnalyserNode PCM.
   * When browser autoplay blocks AudioContext before first click, synthesizes phase-locked
   * PCM at the exact same BPM beat grid so lights and lyrics remain 100% beat-synchronized.
   */
  public sampleSpectrum(sensitivity: number): AudioAnalysisFrame {
    const posSec = this.getCurrentTimeSec();
    const beatSec = 60 / this.profile.bpm;
    const beatPhase = (posSec % beatSec) / beatSec;

    if (!this.isPlaying) {
      this.smoother = stepBassSmoother(this.smoother, 0, sensitivity);
      for (let i = 0; i < BAR_COUNT; i++) {
        this.spectrumBars[i] *= 0.84;
      }
      return {
        bass: this.smoother.smoothed,
        beatPulse: this.smoother.beatPulse,
        beatPhase,
        bars: this.spectrumBars,
        sourceMode: this.isCustomFile ? 'custom-file' : 'clock-locked',
      };
    }

    let sampleRate = 48000;
    let usedLiveWebAudio = false;

    if (this.analyser && this.ctx && this.ctx.state === 'running' && !this.isMuted) {
      this.analyser.getFloatTimeDomainData(this.timeDomainBuffer);
      let peak = 0;
      for (let i = 0; i < FFT_SIZE; i++) {
        const a = Math.abs(this.timeDomainBuffer[i]);
        if (a > peak) peak = a;
      }
      if (peak > 0.001) {
        sampleRate = this.ctx.sampleRate;
        usedLiveWebAudio = true;
      }
    }

    const pcm = usedLiveWebAudio
      ? this.timeDomainBuffer
      : this.synthesizeClockLockedPcm(posSec, sampleRate);

    const magnitudes = computeMagnitudeSpectrum(pcm);
    const rawBass = extractBassEnergy(magnitudes, sampleRate, FFT_SIZE);
    this.smoother = stepBassSmoother(this.smoother, rawBass, sensitivity);

    // Map FFT bins logarithmically across 28 visualizer bars (25 Hz - 8 kHz)
    for (let i = 0; i < BAR_COUNT; i++) {
      const fStart = 25 * Math.pow(320, i / BAR_COUNT);
      const fEnd = 25 * Math.pow(320, (i + 1) / BAR_COUNT);
      const bStart = Math.max(1, Math.floor((fStart * FFT_SIZE) / sampleRate));
      const bEnd = Math.min(magnitudes.length - 1, Math.max(bStart, Math.ceil((fEnd * FFT_SIZE) / sampleRate)));

      let sum = 0;
      for (let b = bStart; b <= bEnd; b++) sum += magnitudes[b];
      const avg = sum / (bEnd - bStart + 1);
      const target = Math.min(1, avg * (i < 6 ? 4.2 : 8.5) * sensitivity);
      this.spectrumBars[i] = this.spectrumBars[i] * 0.58 + target * 0.42;
    }

    return {
      bass: this.smoother.smoothed,
      beatPulse: this.smoother.beatPulse,
      beatPhase,
      bars: this.spectrumBars,
      sourceMode: this.isCustomFile
        ? 'custom-file'
        : usedLiveWebAudio
          ? 'webaudio'
          : 'clock-locked',
    };
  }

  private synthesizeClockLockedPcm(posSec: number, sampleRate: number): Float32Array {
    const sixteenthSec = 60 / this.profile.bpm / 4;
    const exactStep = posSec / sixteenthSec;
    const stepInBar = Math.floor(exactStep) % 16;
    const stepFrac = exactStep - Math.floor(exactStep);

    // Compute exact kick envelope aligned to kickSteps
    let kickEnv = 0;
    for (const ks of this.profile.kickSteps) {
      let distSteps = stepInBar + stepFrac - ks;
      if (distSteps < 0) distSteps += 16;
      const distSec = distSteps * sixteenthSec;
      if (distSec < 0.26) {
        kickEnv = Math.max(kickEnv, Math.exp(-distSec * 14.5));
      }
    }

    const semi = this.profile.bassPattern[stepInBar] ?? -1;
    const bassFreq = semi >= 0 ? midiToHz(this.profile.rootMidi + semi) : 65;
    const bassEnv = semi >= 0 ? Math.exp(-stepFrac * 2.8) * 0.42 : 0.08;
    const midFreq = midiToHz(this.profile.rootMidi + 19);

    for (let i = 0; i < FFT_SIZE; i++) {
      const t = posSec + i / sampleRate;
      const kickWave = Math.sin(2 * Math.PI * (52 + kickEnv * 58) * t) * kickEnv * 0.85;
      const bassWave = Math.sin(2 * Math.PI * bassFreq * t) * bassEnv;
      const padWave = Math.sin(2 * Math.PI * midFreq * t) * 0.09;
      this.fallbackPcmBuffer[i] = kickWave + bassWave + padWave;
    }

    return this.fallbackPcmBuffer;
  }

  public dispose(): void {
    this.stopLookaheadScheduler();
    this.clearCustomAudio();
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
  }
}
