/**
 * Hybrid Custom-Sample + Procedural Web Audio Engine for RigMaster.
 *
 * Reads `/assets/audio/audio-manifest.json` once on AudioContext initialization
 * and decodes every configured custom sound file (`.ogg`, `.mp3`, `.wav`).
 * Any sound whose manifest entry is `null` or fails to load falls back
 * transparently per-sound to the built-in Web Audio API procedural synthesizer
 * with zero 404 console spam.
 *
 * Includes a 6-speed virtual automatic truck gearbox with RPM crossfading,
 * gear-shift transients, fifth-wheel coupling/decoupling audio, pneumatic
 * air-brake release, spatial traffic horns & emergency sirens, and weather audio.
 */

import {
  AUDIO_CATALOG_MAP,
  AUDIO_MANIFEST_URL,
  ENGINE_RPM_BANDS,
  MAX_CONCURRENT_AUDIO_LOADS,
  computeDieselRpm,
  computeGearRpmNorm,
  computeRpmBandWeights,
  computeVirtualGear,
  parseAudioManifest,
  runBoundedAudioQueue,
  type AudioSoundId,
  type EngineIgnitionState,
} from './AudioCatalog';

export type TrafficHornKind = 'car' | 'van' | 'truck' | 'short_tap';
export type EmergencySirenKind = 'police' | 'ambulance' | 'fire_truck';

export interface EngineAudioState {
  timeMs: number;
  speedKmh: number;
  isAccelerating: boolean;
  isReversing: boolean;
  isOutOfFuel: boolean;
  engineHealth: number;
  engineState?: EngineIgnitionState;
  isBraking?: boolean;
  rainIntensity?: number;
}

interface LoopingLayerNode {
  source: AudioBufferSourceNode;
  gain: GainNode;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

const GESTURE_UNLOCK_EVENTS: ReadonlyArray<keyof WindowEventMap> = [
  'pointerdown',
  'pointerup',
  'touchstart',
  'touchend',
  'mousedown',
  'click',
  'keydown',
];

const ENGINE_LAYER_IDS: readonly AudioSoundId[] = [
  'engine_idle',
  'engine_low',
  'engine_high',
  'engine_exhaust_idle',
  'engine_rpm_500',
  'engine_rpm_1000',
  'engine_rpm_1500',
  'engine_rpm_2000',
  'engine_rpm_2500',
  'engine_rpm_3000',
  'engine_rpm_3700',
];

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private engineOsc: OscillatorNode | null = null;
  private engineGain: GainNode | null = null;
  private sirenOsc: OscillatorNode | null = null;
  private sirenGain: GainNode | null = null;
  private sirenFilter: BiquadFilterNode | null = null;
  private airBrakeNoiseBuffer: AudioBuffer | null = null;
  private thunderNoiseBuffer: AudioBuffer | null = null;

  // Custom sample cache & looping sample channels
  private customBuffers: Map<AudioSoundId, AudioBuffer> = new Map();
  private manifestLoadStarted: boolean = false;
  private manifestLoadPromise: Promise<void> | null = null;
  private engineLayers: Map<AudioSoundId, LoopingLayerNode> = new Map();
  private activeIgnitionNode: { source: AudioBufferSourceNode; gain: GainNode } | null = null;
  private reverseLoopNode: LoopingLayerNode | null = null;
  private playerHornNode: { startedAt: number; stop: () => void } | null = null;
  private playerHornHeld: boolean = false;
  private activeSirenSample: (LoopingLayerNode & { kind: EmergencySirenKind }) | null = null;
  private rainLoopNode: LoopingLayerNode | null = null;

  // Dynamic drivetrain & timing state
  private enabled: boolean = true;
  private currentGear: number = 0;
  private smoothedRpm: number = 540;
  private engineStartCtxTime: number = -10;
  private shiftDipUntilMs: number = 0;
  private lastGearShiftAt: number = -2000;
  private wasBraking: boolean = false;
  private lastAutoBrakeHissAt: number = -4000;
  private lastReverseBeepTime: number = 0;
  private lastResumeAttemptTime: number = 0;
  private lastTrafficHornAt: number = -1000;
  private disposed: boolean = false;
  private gestureUnlockHandler: (() => void) | null = null;
  private visibilityHandler: (() => void) | null = null;

  /**
   * Attaches capture-phase window listeners so ANY user interaction — including
   * React TouchControls, HUD buttons, modals, keyboard, or Phaser canvas —
   * initializes and unlocks the AudioContext (and re-resumes it if suspended by
   * mobile autoplay rules or OS backgrounding).
   */
  public attachGestureUnlock(): void {
    this.detachGestureUnlock();
    this.disposed = false;
    if (typeof window === 'undefined') return;

    this.gestureUnlockHandler = () => {
      if (this.disposed) return;
      if (this.ctx && this.ctx.state === 'running') return;
      this.init();
    };
    for (const evt of GESTURE_UNLOCK_EVENTS) {
      window.addEventListener(evt, this.gestureUnlockHandler, { capture: true, passive: true });
    }

    if (typeof document !== 'undefined') {
      this.visibilityHandler = () => {
        if (this.disposed) return;
        if (
          document.visibilityState === 'visible' &&
          this.ctx &&
          this.ctx.state !== 'running' &&
          this.ctx.state !== 'closed'
        ) {
          this.ctx.resume().catch(() => {});
        }
      };
      document.addEventListener('visibilitychange', this.visibilityHandler);
    }

    // If the user already interacted while the scene/assets were loading, unlock immediately
    const hasActivation =
      typeof navigator !== 'undefined' &&
      (navigator as Navigator & { userActivation?: { hasBeenActive?: boolean } }).userActivation
        ?.hasBeenActive;
    if (hasActivation) {
      this.init();
    }
  }

  private detachGestureUnlock(): void {
    if (this.gestureUnlockHandler && typeof window !== 'undefined') {
      for (const evt of GESTURE_UNLOCK_EVENTS) {
        window.removeEventListener(evt, this.gestureUnlockHandler, { capture: true });
      }
      this.gestureUnlockHandler = null;
    }
    if (this.visibilityHandler && typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.visibilityHandler);
      this.visibilityHandler = null;
    }
  }

  /** Returns the list of custom sound IDs currently decoded and active. */
  public getLoadedSampleIds(): AudioSoundId[] {
    return Array.from(this.customBuffers.keys());
  }

  /** Lazily initializes or resumes the AudioContext on user gesture. */
  public init(): void {
    this.disposed = false;
    if (this.ctx) {
      if (this.ctx.state === 'closed') {
        this.ctx = null;
        this.engineOsc = null;
        this.engineGain = null;
        this.airBrakeNoiseBuffer = null;
        this.thunderNoiseBuffer = null;
        this.engineLayers.clear();
        this.activeSirenSample = null;
        this.rainLoopNode = null;
        this.manifestLoadStarted = false;
      } else {
        if (this.ctx.state !== 'running') {
          this.ctx.resume().catch(() => {});
        }
        return;
      }
    }
    try {
      const AudioClass =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioClass) return;
      this.ctx = new AudioClass();

      // Master engine oscillator fallback (low diesel rumble)
      this.engineOsc = this.ctx.createOscillator();
      this.engineOsc.type = 'sawtooth';
      this.engineOsc.frequency.setValueAtTime(38, this.ctx.currentTime);

      this.engineGain = this.ctx.createGain();
      this.engineGain.gain.setValueAtTime(this.enabled ? 0.04 : 0, this.ctx.currentTime);

      // Lowpass filter for deep diesel engine body
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(140, this.ctx.currentTime);

      this.engineOsc.connect(filter);
      filter.connect(this.engineGain);
      this.engineGain.connect(this.ctx.destination);

      this.engineOsc.start();
      this.buildNoiseBuffers();
      this.manifestLoadPromise = this.loadCustomManifest();

      if (this.ctx.state !== 'running') {
        this.ctx.resume().catch(() => {});
      }
    } catch {
      // Ignore browser autoplay or WebAudio restrictions
    }
  }

  /** Fetches `/assets/audio/audio-manifest.json` once and decodes only non-null custom files. */
  private async loadCustomManifest(): Promise<void> {
    if (this.manifestLoadStarted || this.disposed || typeof fetch === 'undefined') return;
    this.manifestLoadStarted = true;
    const ctxRef = this.ctx;
    if (!ctxRef) return;

    try {
      const res = await fetch(AUDIO_MANIFEST_URL, { cache: 'no-cache' });
      if (!res.ok || this.disposed || this.ctx !== ctxRef) return;
      const raw: unknown = await res.json();
      const entries = parseAudioManifest(raw);

      const manifestEntries = Object.entries(entries) as Array<[AudioSoundId, string]>;
      const isAborted = () => this.disposed || this.ctx !== ctxRef;

      await runBoundedAudioQueue(
        manifestEntries,
        MAX_CONCURRENT_AUDIO_LOADS,
        isAborted,
        async ([id, url]) => {
          try {
            if (isAborted()) return;
            const audioRes = await fetch(url);
            if (!audioRes.ok || isAborted()) return;
            const arrayBuf = await audioRes.arrayBuffer();
            if (isAborted()) return;
            const decoded = await ctxRef.decodeAudioData(arrayBuf.slice(0));
            if (isAborted()) return;
            this.customBuffers.set(id, decoded);
            if (ENGINE_LAYER_IDS.includes(id)) {
              this.syncCustomEngineLayers();
            }
          } catch {
            // Missing/corrupt custom file silently keeps its Web Audio API procedural fallback
          }
        },
      );
    } catch {
      // Absent or invalid manifest silently falls back to procedural Web Audio synthesis
    }
  }

  private hasMultiBandRpmSamples(): boolean {
    return ENGINE_RPM_BANDS.some((b) => this.customBuffers.has(b.id));
  }

  private hasCustomEngineSamples(): boolean {
    return (
      this.hasMultiBandRpmSamples() ||
      this.customBuffers.has('engine_idle') ||
      this.customBuffers.has('engine_low') ||
      this.customBuffers.has('engine_high')
    );
  }

  /** Starts looping buffer sources for any loaded custom engine layer and mutes the fallback oscillator. */
  private syncCustomEngineLayers(): void {
    if (!this.ctx || this.ctx.state === 'closed' || this.disposed) return;
    const now = this.ctx.currentTime;

    for (const id of ENGINE_LAYER_IDS) {
      if (this.engineLayers.has(id)) continue;
      const buf = this.customBuffers.get(id);
      if (!buf) continue;
      try {
        const source = this.ctx.createBufferSource();
        source.buffer = buf;
        source.loop = true;

        const gain = this.ctx.createGain();
        gain.gain.setValueAtTime(0, now);

        source.connect(gain);
        gain.connect(this.ctx.destination);
        source.start(now);
        this.engineLayers.set(id, { source, gain });
      } catch {
        // Ignore start failure
      }
    }

    if (this.engineLayers.size > 0 && this.engineGain) {
      this.engineGain.gain.setTargetAtTime(0, now, 0.08);
    }
  }

  /**
   * Plays a decoded custom one-shot buffer if present.
   * Returns `true` when played, or `false` so the caller executes Web Audio fallback.
   */
  private playCustomOneShot(
    id: AudioSoundId,
    gainScale: number = 1,
    playbackRate: number = 1,
    delaySec: number = 0,
    maxDurationSec?: number,
  ): boolean {
    if (!this.ctx || !this.enabled || this.ctx.state !== 'running') return false;
    const buf = this.customBuffers.get(id);
    if (!buf) return false;
    try {
      const spec = AUDIO_CATALOG_MAP[id];
      const now = this.ctx.currentTime + Math.max(0, delaySec);
      const rate = clamp(playbackRate, 0.5, 2.0);
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      src.playbackRate.setValueAtTime(rate, now);

      const peakGain = clamp(spec.defaultGain * gainScale, 0.001, 1.0);
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(peakGain, now);

      src.connect(gain);
      gain.connect(this.ctx.destination);
      src.start(now);

      if (maxDurationSec !== undefined && maxDurationSec > 0.08 && maxDurationSec < buf.duration / rate) {
        const fadeStart = now + Math.max(0.03, maxDurationSec - 0.08);
        const stopAt = now + maxDurationSec;
        gain.gain.setValueAtTime(peakGain, fadeStart);
        gain.gain.exponentialRampToValueAtTime(0.0005, stopAt);
        src.stop(stopAt + 0.02);
      }
      return true;
    } catch {
      return false;
    }
  }

  private buildNoiseBuffers(): void {
    if (!this.ctx) return;
    const sr = this.ctx.sampleRate;

    // Reusable 0.35s white-noise buffer for pneumatic air-brake hiss
    const airLen = Math.max(1, Math.floor(sr * 0.35));
    const airBuf = this.ctx.createBuffer(1, airLen, sr);
    const airData = airBuf.getChannelData(0);
    for (let i = 0; i < airLen; i++) {
      airData[i] = Math.random() * 2 - 1;
    }
    this.airBrakeNoiseBuffer = airBuf;

    // Reusable 3.8s rolling brown-noise buffer for thunder rumbles
    const thunderLen = Math.max(1, Math.floor(sr * 3.8));
    const thunderBuf = this.ctx.createBuffer(1, thunderLen, sr);
    const thunderData = thunderBuf.getChannelData(0);
    let lastOut = 0;
    for (let i = 0; i < thunderLen; i++) {
      const white = Math.random() * 2 - 1;
      lastOut = (lastOut + 0.045 * white) / 1.045;
      const tNorm = i / thunderLen;
      const rumble = 0.68 + 0.32 * Math.sin(tNorm * 22 + 0.7) * Math.cos(tNorm * 9.5);
      thunderData[i] = clamp(lastOut * 4.8 * rumble, -1, 1);
    }
    this.thunderNoiseBuffer = thunderBuf;
  }

  /** Updates engine RPM/gearbox, layered engine samples (or synth fallback), brake hiss, rain & reverse beep. */
  public updateEngine(state: EngineAudioState): void {
    if (!this.ctx || !this.engineOsc || !this.engineGain || !this.enabled) return;

    if (this.ctx.state !== 'running') {
      const hasActivation =
        typeof navigator !== 'undefined' &&
        (navigator as Navigator & { userActivation?: { hasBeenActive?: boolean } }).userActivation
          ?.hasBeenActive;
      if (
        hasActivation &&
        this.ctx.state === 'suspended' &&
        state.timeMs - this.lastResumeAttemptTime > 500
      ) {
        this.lastResumeAttemptTime = state.timeMs;
        this.ctx.resume().catch(() => {});
      }
      return;
    }

    const now = this.ctx.currentTime;

    // Optional continuous rain loop (active only if custom `weather_rain_loop` file is configured)
    this.updateRainLoop(state.rainIntensity ?? 0);

    const engineState: EngineIgnitionState = state.isOutOfFuel ? 'off' : (state.engineState ?? 'on');

    // Engine OFF (or out of fuel) — smoothly silence engine & reverse beep while coasting
    if (engineState === 'off') {
      this.engineGain.gain.setTargetAtTime(0, now, 0.05);
      for (const layer of this.engineLayers.values()) {
        layer.gain.gain.setTargetAtTime(0, now, 0.05);
      }
      this.stopReverseLoop();
      this.smoothedRpm += (520 - this.smoothedRpm) * 0.15;
      this.currentGear = 0;
      this.wasBraking = Boolean(state.isBraking);
      return;
    }

    // Smooth startup envelope while `engine_ON` starter motor cranks & catches (~1.3s crank -> bloom to idle by ~2.55s)
    const elapsedSinceStart = now - this.engineStartCtxTime;
    const startupEnvelope =
      engineState === 'starting'
        ? elapsedSinceStart < 1.3
          ? 0
          : clamp((elapsedSinceStart - 1.3) / 1.15, 0, 0.85)
        : elapsedSinceStart >= 0 && elapsedSinceStart < 2.65
          ? clamp((elapsedSinceStart - 1.25) / 1.2, 0, 1)
          : 1;

    // Automatic 6-speed gearbox transition detection + gear-shift sound & RPM dip
    const nextGear =
      engineState === 'starting'
        ? 0
        : computeVirtualGear(
            state.speedKmh,
            state.isReversing,
            state.isAccelerating,
            this.currentGear,
          );
    if (
      engineState === 'on' &&
      nextGear !== this.currentGear &&
      this.currentGear >= 1 &&
      nextGear >= 1 &&
      state.timeMs - this.lastGearShiftAt > 650
    ) {
      this.lastGearShiftAt = state.timeMs;
      this.shiftDipUntilMs = state.timeMs + 220;
      this.playGearShift(nextGear > this.currentGear ? 'up' : 'down');
    }
    this.currentGear = nextGear;

    // Pneumatic air-brake release puff when releasing brakes near standstill
    const brakingNow = Boolean(state.isBraking);
    if (
      this.wasBraking &&
      !brakingNow &&
      state.speedKmh < 14 &&
      state.timeMs - this.lastAutoBrakeHissAt > 2800
    ) {
      this.lastAutoBrakeHissAt = state.timeMs;
      this.playAirBrakeHiss();
    }
    this.wasBraking = brakingNow;

    const rpmNorm =
      engineState === 'starting'
        ? 0
        : computeGearRpmNorm(state.speedKmh, this.currentGear, state.isAccelerating);
    const shiftDip = state.timeMs < this.shiftDipUntilMs ? 0.24 : 0;
    const effectiveRpm = clamp(rpmNorm - shiftDip, 0, 1);

    const targetDieselRpm =
      engineState === 'starting'
        ? 540
        : computeDieselRpm(effectiveRpm, state.speedKmh, this.currentGear, state.isAccelerating);
    const rpmTrackAlpha = targetDieselRpm > this.smoothedRpm ? 0.2 : 0.11;
    this.smoothedRpm += (targetDieselRpm - this.smoothedRpm) * rpmTrackAlpha;

    if (this.hasCustomEngineSamples()) {
      this.syncCustomEngineLayers();
      this.engineGain.gain.setTargetAtTime(0, now, 0.06);

      const sputterScale =
        state.engineHealth < 35
          ? 1 - (1 - state.engineHealth / 35) * 0.25 * Math.abs(Math.sin(state.timeMs * 0.025))
          : 1;
      const loadBoost = state.isAccelerating ? 1.12 : 0.9;

      if (this.hasMultiBandRpmSamples()) {
        // Silence any legacy 3-band layers if somehow present alongside multi-band RPM samples
        for (const legacyId of ['engine_idle', 'engine_low', 'engine_high'] as const) {
          const legacyNode = this.engineLayers.get(legacyId);
          if (legacyNode) {
            legacyNode.gain.gain.setTargetAtTime(0, now, 0.06);
          }
        }

        const loadedBands = ENGINE_RPM_BANDS.filter((b) => this.engineLayers.has(b.id));
        const mixEntries = computeRpmBandWeights(this.smoothedRpm, loadedBands);
        for (const entry of mixEntries) {
          const node = this.engineLayers.get(entry.id);
          if (!node) continue;
          const spec = AUDIO_CATALOG_MAP[entry.id];
          const bandLoad = entry.rpm <= 600 ? (state.isAccelerating ? 1.05 : 0.96) : loadBoost;
          const targetGain = spec.defaultGain * entry.weight * bandLoad * sputterScale * startupEnvelope;
          node.source.playbackRate.setTargetAtTime(entry.playbackRate, now, 0.055);
          node.gain.gain.setTargetAtTime(targetGain, now, 0.055);
        }

        // Rich diesel exhaust rumble strongest at idle (~500–750 RPM), tapering smoothly out by ~1500 RPM
        const exhaustNode = this.engineLayers.get('engine_exhaust_idle');
        if (exhaustNode) {
          const exhaustWeight = clamp(1 - (this.smoothedRpm - 650) / 850, 0, 1);
          const exhaustRate = clamp(this.smoothedRpm / 550, 0.85, 1.32);
          const exhaustGain =
            AUDIO_CATALOG_MAP.engine_exhaust_idle.defaultGain *
            exhaustWeight *
            sputterScale *
            startupEnvelope;
          exhaustNode.source.playbackRate.setTargetAtTime(exhaustRate, now, 0.06);
          exhaustNode.gain.gain.setTargetAtTime(exhaustGain, now, 0.06);
        }
      } else {
        const hasIdle = this.engineLayers.has('engine_idle');
        const hasLow = this.engineLayers.has('engine_low');
        const hasHigh = this.engineLayers.has('engine_high');

        if (hasIdle) {
          const node = this.engineLayers.get('engine_idle')!;
          const wIdle = hasLow || hasHigh ? clamp(1 - effectiveRpm * 1.45, 0.14, 1) : 1;
          const rate = hasLow || hasHigh ? 0.92 + effectiveRpm * 0.34 : 0.85 + effectiveRpm * 0.65;
          node.source.playbackRate.setTargetAtTime(rate, now, 0.08);
          node.gain.gain.setTargetAtTime(
            AUDIO_CATALOG_MAP.engine_idle.defaultGain * wIdle * sputterScale * startupEnvelope,
            now,
            0.08,
          );
        }
        if (hasLow) {
          const node = this.engineLayers.get('engine_low')!;
          const wLow = hasHigh
            ? clamp(1 - Math.abs(effectiveRpm - 0.48) * 2.1, 0, 1)
            : clamp(effectiveRpm * 1.35, 0, 1);
          const rate = 0.82 + effectiveRpm * 0.56;
          node.source.playbackRate.setTargetAtTime(rate, now, 0.08);
          node.gain.gain.setTargetAtTime(
            AUDIO_CATALOG_MAP.engine_low.defaultGain * wLow * loadBoost * sputterScale * startupEnvelope,
            now,
            0.08,
          );
        }
        if (hasHigh) {
          const node = this.engineLayers.get('engine_high')!;
          const wHigh = clamp((effectiveRpm - 0.42) * 1.75, 0, 1);
          const rate = 0.86 + effectiveRpm * 0.44;
          node.source.playbackRate.setTargetAtTime(rate, now, 0.08);
          node.gain.gain.setTargetAtTime(
            AUDIO_CATALOG_MAP.engine_high.defaultGain * wHigh * loadBoost * sputterScale * startupEnvelope,
            now,
            0.08,
          );
        }
      }
    } else {
      // Procedural Web Audio API diesel fallback (enhanced with virtual gearbox RPM sweeps)
      this.engineGain.gain.setTargetAtTime(0.04 * startupEnvelope, now, 0.06);
      const speedRatio = Math.min(state.speedKmh / 90, 1.0);
      const engineSputter =
        state.engineHealth < 35
          ? Math.sin(state.timeMs * 0.025) * (1 - state.engineHealth / 35) * 6
          : 0;
      const targetFreq = Math.max(
        22,
        34 + speedRatio * 24 + effectiveRpm * 34 + (state.isAccelerating ? 8 : 0) + engineSputter,
      );
      this.engineOsc.frequency.setTargetAtTime(targetFreq, now, 0.09);
    }

    // Reverse beep warning (only while engine is running)
    this.updateReverseAudio(engineState === 'on' && state.isReversing, state.timeMs);
  }

  private stopReverseLoop(): void {
    if (!this.reverseLoopNode) return;
    const { source, gain } = this.reverseLoopNode;
    this.reverseLoopNode = null;
    try {
      if (this.ctx && this.ctx.state !== 'closed') {
        const now = this.ctx.currentTime;
        gain.gain.cancelScheduledValues(now);
        gain.gain.setTargetAtTime(0.0001, now, 0.03);
        source.stop(now + 0.12);
      } else {
        source.stop();
      }
    } catch {
      // Ignore already stopped
    }
  }

  private updateReverseAudio(active: boolean, timeMs: number): void {
    if (!active || !this.ctx || !this.enabled || this.ctx.state !== 'running') {
      this.stopReverseLoop();
      return;
    }

    const buf = this.customBuffers.get('reverse_beep');
    // Multi-second reverse warning recording (e.g. REVERSE_54ff7c8b.mp3) loops seamlessly without stacking
    if (buf && buf.duration > 1.0) {
      if (!this.reverseLoopNode) {
        try {
          const now = this.ctx.currentTime;
          const source = this.ctx.createBufferSource();
          source.buffer = buf;
          source.loop = true;

          const gain = this.ctx.createGain();
          gain.gain.setValueAtTime(0.001, now);
          gain.gain.linearRampToValueAtTime(AUDIO_CATALOG_MAP.reverse_beep.defaultGain, now + 0.04);

          source.connect(gain);
          gain.connect(this.ctx.destination);
          source.start(now);
          this.reverseLoopNode = { source, gain };
        } catch {
          // Ignore reverse loop start errors
        }
      }
      return;
    }

    // Short single-beep sample or procedural fallback
    if (timeMs - this.lastReverseBeepTime > 650) {
      this.lastReverseBeepTime = timeMs;
      this.playReverseBeep();
    }
  }

  private updateRainLoop(rainIntensity: number): void {
    if (!this.ctx || !this.enabled || this.ctx.state !== 'running') return;
    const buf = this.customBuffers.get('weather_rain_loop');
    if (!buf) return;

    const now = this.ctx.currentTime;
    const clamped = clamp(rainIntensity, 0, 1);
    if (clamped <= 0.03) {
      if (this.rainLoopNode) {
        this.rainLoopNode.gain.gain.setTargetAtTime(0, now, 0.18);
      }
      return;
    }

    try {
      if (!this.rainLoopNode) {
        const source = this.ctx.createBufferSource();
        source.buffer = buf;
        source.loop = true;
        const gain = this.ctx.createGain();
        gain.gain.setValueAtTime(0, now);
        source.connect(gain);
        gain.connect(this.ctx.destination);
        source.start(now);
        this.rainLoopNode = { source, gain };
      }
      const targetGain = AUDIO_CATALOG_MAP.weather_rain_loop.defaultGain * clamped;
      this.rainLoopNode.gain.gain.setTargetAtTime(targetGain, now, 0.2);
    } catch {
      // Ignore rain loop errors
    }
  }

  private stopActiveIgnitionOneShot(): void {
    if (!this.activeIgnitionNode) return;
    const { source, gain } = this.activeIgnitionNode;
    this.activeIgnitionNode = null;
    try {
      if (this.ctx) {
        const now = this.ctx.currentTime;
        gain.gain.cancelScheduledValues(now);
        gain.gain.setTargetAtTime(0.0001, now, 0.03);
        source.stop(now + 0.12);
      } else {
        source.stop();
      }
    } catch {
      // Ignore already stopped
    }
  }

  private playIgnitionBuffer(id: 'engine_start' | 'engine_stop'): boolean {
    if (!this.ctx || !this.enabled || this.ctx.state !== 'running') return false;
    const buf = this.customBuffers.get(id);
    if (!buf) return false;
    this.stopActiveIgnitionOneShot();
    try {
      const spec = AUDIO_CATALOG_MAP[id];
      const now = this.ctx.currentTime;
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(clamp(spec.defaultGain, 0.001, 1.0), now);
      src.connect(gain);
      gain.connect(this.ctx.destination);
      const handle = { source: src, gain };
      this.activeIgnitionNode = handle;
      src.onended = () => {
        if (this.activeIgnitionNode === handle) {
          this.activeIgnitionNode = null;
        }
      };
      src.start(now);
      return true;
    } catch {
      return false;
    }
  }

  /** Plays diesel ignition/starter sound (custom `engine_start` or subtle procedural crank). */
  public playEngineStart(): void {
    if (!this.enabled) return;
    if (!this.ctx) this.init();
    if (!this.ctx) return;

    const trigger = () => {
      if (!this.ctx || !this.enabled || this.disposed) return;
      this.engineStartCtxTime = this.ctx.currentTime;
      this.smoothedRpm = 540;
      if (this.playIgnitionBuffer('engine_start')) return;

      // If custom manifest is still decoding on the very first click, wait briefly for the real MP3
      if (this.manifestLoadPromise && !this.customBuffers.has('engine_start')) {
        const pending = this.manifestLoadPromise;
        void pending.then(() => {
          if (this.disposed || !this.enabled || !this.ctx || this.ctx.state !== 'running') return;
          if (this.ctx.currentTime - this.engineStartCtxTime < 0.7) {
            this.playIgnitionBuffer('engine_start');
          }
        });
        return;
      }

      try {
        const now = this.ctx.currentTime;
        const osc = this.ctx.createOscillator();
        const filter = this.ctx.createBiquadFilter();
        const gain = this.ctx.createGain();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(28, now);
        osc.frequency.linearRampToValueAtTime(54, now + 0.28);
        osc.frequency.exponentialRampToValueAtTime(36, now + 0.65);

        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(160, now);

        gain.gain.setValueAtTime(0.001, now);
        gain.gain.linearRampToValueAtTime(0.06, now + 0.14);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.7);

        osc.connect(filter);
        filter.connect(gain);
        gain.connect(this.ctx.destination);
        osc.start(now);
        osc.stop(now + 0.72);
      } catch {
        // Ignore audio errors
      }
    };

    if (this.ctx.state === 'running') {
      trigger();
    } else if (this.ctx.state === 'suspended') {
      this.ctx.resume().then(trigger).catch(() => {});
    }
  }

  /** Plays diesel engine shutdown rattle & spool-down (custom `engine_stop` or procedural fallback). */
  public playEngineStop(): void {
    if (!this.enabled) return;
    if (!this.ctx) this.init();
    if (!this.ctx) return;

    const trigger = () => {
      if (!this.ctx || !this.enabled || this.disposed) return;
      const now = this.ctx.currentTime;
      this.engineStartCtxTime = -10;
      if (this.engineGain) {
        this.engineGain.gain.setTargetAtTime(0, now, 0.04);
      }
      for (const layer of this.engineLayers.values()) {
        layer.gain.gain.setTargetAtTime(0, now, 0.04);
      }

      if (this.playIgnitionBuffer('engine_stop')) return;

      if (this.manifestLoadPromise && !this.customBuffers.has('engine_stop')) {
        const pending = this.manifestLoadPromise;
        const calledAt = now;
        void pending.then(() => {
          if (this.disposed || !this.enabled || !this.ctx || this.ctx.state !== 'running') return;
          if (this.ctx.currentTime - calledAt < 0.7) {
            this.playIgnitionBuffer('engine_stop');
          }
        });
        return;
      }

      try {
        const osc = this.ctx.createOscillator();
        const filter = this.ctx.createBiquadFilter();
        const gain = this.ctx.createGain();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(42, now);
        osc.frequency.exponentialRampToValueAtTime(16, now + 0.65);

        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(140, now);
        filter.frequency.exponentialRampToValueAtTime(55, now + 0.65);

        gain.gain.setValueAtTime(0.055, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.7);

        osc.connect(filter);
        filter.connect(gain);
        gain.connect(this.ctx.destination);
        osc.start(now);
        osc.stop(now + 0.72);
      } catch {
        // Ignore audio errors
      }
    };

    if (this.ctx.state === 'running') {
      trigger();
    } else if (this.ctx.state === 'suspended') {
      this.ctx.resume().then(trigger).catch(() => {});
    }
  }

  /** Plays gearbox shift mechanical clunk + brief pneumatic puff (custom or procedural fallback). */
  public playGearShift(direction: 'up' | 'down'): void {
    if (!this.ctx || !this.enabled || this.ctx.state !== 'running') return;
    const sampleId: AudioSoundId = direction === 'up' ? 'gear_shift_up' : 'gear_shift_down';
    if (this.playCustomOneShot(sampleId)) return;

    try {
      const now = this.ctx.currentTime;
      // Short mechanical gearbox latch thud
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      const startFreq = direction === 'up' ? 145 : 118;
      osc.frequency.setValueAtTime(startFreq, now);
      osc.frequency.exponentialRampToValueAtTime(48, now + 0.085);
      gain.gain.setValueAtTime(0.045, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.095);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + 0.1);

      // Subtle pneumatic range-splitter puff
      if (!this.airBrakeNoiseBuffer) this.buildNoiseBuffers();
      if (this.airBrakeNoiseBuffer) {
        const puff = this.ctx.createBufferSource();
        puff.buffer = this.airBrakeNoiseBuffer;
        const filter = this.ctx.createBiquadFilter();
        filter.type = 'bandpass';
        filter.frequency.setValueAtTime(direction === 'up' ? 2100 : 1550, now + 0.02);
        const nGain = this.ctx.createGain();
        nGain.gain.setValueAtTime(0.022, now + 0.02);
        nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
        puff.connect(filter);
        filter.connect(nGain);
        nGain.connect(this.ctx.destination);
        puff.start(now + 0.02, 0, 0.1);
      }
    } catch {
      // Ignore audio errors
    }
  }

  /** Plays fifth-wheel trailer coupling lock clunk + air-line connection hiss. */
  public playTrailerCouple(): void {
    if (!this.enabled) return;
    if (!this.ctx) this.init();
    if (!this.ctx || this.ctx.state !== 'running') return;
    if (this.playCustomOneShot('trailer_couple')) return;

    try {
      const now = this.ctx.currentTime;
      // Heavy steel kingpin jaw lock impact
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(190, now);
      osc.frequency.exponentialRampToValueAtTime(52, now + 0.14);
      gain.gain.setValueAtTime(0.11, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + 0.17);

      // Metallic locking click harmonic
      const click = this.ctx.createOscillator();
      const clickGain = this.ctx.createGain();
      click.type = 'square';
      click.frequency.setValueAtTime(620, now + 0.03);
      click.frequency.exponentialRampToValueAtTime(240, now + 0.09);
      clickGain.gain.setValueAtTime(0.04, now + 0.03);
      clickGain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
      click.connect(clickGain);
      clickGain.connect(this.ctx.destination);
      click.start(now + 0.03);
      click.stop(now + 0.11);

      // Air-line coupling hiss
      if (!this.airBrakeNoiseBuffer) this.buildNoiseBuffers();
      if (this.airBrakeNoiseBuffer) {
        const hiss = this.ctx.createBufferSource();
        hiss.buffer = this.airBrakeNoiseBuffer;
        const filter = this.ctx.createBiquadFilter();
        filter.type = 'bandpass';
        filter.frequency.setValueAtTime(2200, now + 0.12);
        const hGain = this.ctx.createGain();
        hGain.gain.setValueAtTime(0.055, now + 0.12);
        hGain.gain.exponentialRampToValueAtTime(0.001, now + 0.34);
        hiss.connect(filter);
        filter.connect(hGain);
        hGain.connect(this.ctx.destination);
        hiss.start(now + 0.12, 0, 0.24);
      }
    } catch {
      // Ignore audio errors
    }
  }

  /** Plays fifth-wheel trailer decoupling air-release + jaw unlock sound. */
  public playTrailerDecouple(): void {
    if (!this.enabled) return;
    if (!this.ctx) this.init();
    if (!this.ctx || this.ctx.state !== 'running') return;
    if (this.playCustomOneShot('trailer_decouple')) return;

    try {
      const now = this.ctx.currentTime;
      if (!this.airBrakeNoiseBuffer) this.buildNoiseBuffers();
      if (this.airBrakeNoiseBuffer) {
        const hiss = this.ctx.createBufferSource();
        hiss.buffer = this.airBrakeNoiseBuffer;
        const filter = this.ctx.createBiquadFilter();
        filter.type = 'bandpass';
        filter.frequency.setValueAtTime(1950, now);
        const hGain = this.ctx.createGain();
        hGain.gain.setValueAtTime(0.075, now);
        hGain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
        hiss.connect(filter);
        filter.connect(hGain);
        hGain.connect(this.ctx.destination);
        hiss.start(now, 0, 0.29);
      }

      // Metallic latch unclip
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(280, now + 0.05);
      osc.frequency.exponentialRampToValueAtTime(95, now + 0.16);
      gain.gain.setValueAtTime(0.065, now + 0.05);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.17);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(now + 0.05);
      osc.stop(now + 0.18);
    } catch {
      // Ignore audio errors
    }
  }

  private playReverseBeep(): void {
    if (!this.ctx || !this.enabled || this.ctx.state !== 'running') return;
    if (this.playCustomOneShot('reverse_beep')) return;
    try {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(1050, this.ctx.currentTime);
      gain.gain.setValueAtTime(0.06, this.ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, this.ctx.currentTime + 0.18);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start();
      osc.stop(this.ctx.currentTime + 0.2);
    } catch {
      // Ignore audio errors
    }
  }

  /** Short refuel pump sound (fuel flowing). */
  public playRefuel(): void {
    if (!this.enabled) return;
    if (!this.ctx) this.init();
    if (!this.ctx || this.ctx.state === 'closed') return;
    if (this.ctx.state !== 'running') this.ctx.resume().catch(() => {});
    if (this.playCustomOneShot('refuel_loop')) return;
    try {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(600, this.ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(900, this.ctx.currentTime + 0.3);
      gain.gain.setValueAtTime(0.05, this.ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, this.ctx.currentTime + 0.3);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start();
      osc.stop(this.ctx.currentTime + 0.3);
    } catch {
      // Ignore audio errors
    }
  }

  /** Short completion chime when refuelling, delivery, or GPS arrival finishes. */
  public playRefuelEnd(): void {
    if (!this.ctx || !this.enabled || this.ctx.state !== 'running') return;
    if (this.playCustomOneShot('ui_success')) return;
    try {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'square';
      osc.frequency.setValueAtTime(440, this.ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(880, this.ctx.currentTime + 0.15);
      gain.gain.setValueAtTime(0.08, this.ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, this.ctx.currentTime + 0.25);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start();
      osc.stop(this.ctx.currentTime + 0.25);
    } catch {
      // Ignore audio errors
    }
  }

  /** Pneumatic wrench / garage repair sound (custom or procedural fallback). */
  public playRepair(): void {
    if (!this.enabled) return;
    if (!this.ctx) this.init();
    if (!this.ctx || this.ctx.state === 'closed') return;
    if (this.ctx.state !== 'running') this.ctx.resume().catch(() => {});
    if (this.playCustomOneShot('repair_wrench')) return;
    try {
      const now = this.ctx.currentTime;
      for (let i = 0; i < 3; i++) {
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = 'triangle';
        const t0 = now + i * 0.14;
        osc.frequency.setValueAtTime(320 + i * 90, t0);
        osc.frequency.exponentialRampToValueAtTime(520 + i * 110, t0 + 0.09);
        gain.gain.setValueAtTime(0.06, t0);
        gain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.11);
        osc.connect(gain);
        gain.connect(this.ctx.destination);
        osc.start(t0);
        osc.stop(t0 + 0.12);
      }
    } catch {
      // Ignore audio errors
    }
  }

  /** Impact thud + optional fragile glass chime (custom samples or procedural fallback). */
  public playImpact(speedPxS: number, withFragileChime: boolean): void {
    if (!this.ctx || !this.enabled || this.ctx.state !== 'running') return;
    const strength = clamp((speedPxS - 18) / 140, 0.15, 1.0);
    const playedImpact = this.playCustomOneShot('collision_impact', strength, 0.92 + Math.random() * 0.16);
    const playedFragile = withFragileChime
      ? this.playCustomOneShot('fragile_break', strength, 0.95 + Math.random() * 0.1, 0.02)
      : true;

    try {
      const now = this.ctx.currentTime;
      if (!playedImpact) {
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(125 + strength * 40, now);
        osc.frequency.exponentialRampToValueAtTime(38, now + 0.18);
        gain.gain.setValueAtTime(0.1 * strength, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
        osc.connect(gain);
        gain.connect(this.ctx.destination);
        osc.start(now);
        osc.stop(now + 0.21);
      }

      if (withFragileChime && !playedFragile) {
        const gOsc = this.ctx.createOscillator();
        const gGain = this.ctx.createGain();
        gOsc.type = 'sine';
        gOsc.frequency.setValueAtTime(1950, now + 0.02);
        gOsc.frequency.exponentialRampToValueAtTime(1180, now + 0.16);
        gGain.gain.setValueAtTime(0.045 * strength, now + 0.02);
        gGain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
        gOsc.connect(gGain);
        gGain.connect(this.ctx.destination);
        gOsc.start(now + 0.02);
        gOsc.stop(now + 0.19);
      }
    } catch {
      // Ignore audio errors
    }
  }

  /** Pneumatic air-brake release hiss (custom `air_brake_release` or cached noise buffer). */
  public playAirBrakeHiss(): void {
    if (!this.ctx || !this.enabled || this.ctx.state !== 'running') return;
    if (this.playCustomOneShot('air_brake_release')) return;
    try {
      if (!this.airBrakeNoiseBuffer) this.buildNoiseBuffers();
      if (!this.airBrakeNoiseBuffer) return;
      const noise = this.ctx.createBufferSource();
      noise.buffer = this.airBrakeNoiseBuffer;

      const filter = this.ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(1800, this.ctx.currentTime);

      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.08, this.ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, this.ctx.currentTime + 0.35);

      noise.connect(filter);
      filter.connect(gain);
      gain.connect(this.ctx.destination);
      noise.start();
    } catch {
      // Ignore audio errors
    }
  }

  /** Rolling thunder rumble (custom `weather_thunder` or brown-noise rumble + sub-bass boom). */
  public playThunder(distanceNorm: number = 0.35): void {
    if (!this.ctx || !this.enabled || this.ctx.state !== 'running') return;
    const prox = clamp(1 - distanceNorm * 0.68, 0.22, 1.0);
    if (this.playCustomOneShot('weather_thunder', prox, 0.92 + Math.random() * 0.16)) return;
    try {
      if (!this.thunderNoiseBuffer) this.buildNoiseBuffers();
      if (!this.thunderNoiseBuffer) return;
      const now = this.ctx.currentTime;
      const duration = 2.4 + distanceNorm * 1.4;

      const noise = this.ctx.createBufferSource();
      noise.buffer = this.thunderNoiseBuffer;
      const rate = 0.88 + Math.random() * 0.24;
      noise.playbackRate.setValueAtTime(rate, now);

      const lowpass = this.ctx.createBiquadFilter();
      lowpass.type = 'lowpass';
      lowpass.frequency.setValueAtTime(220 + prox * 280, now);
      lowpass.frequency.exponentialRampToValueAtTime(58, now + duration);
      lowpass.Q.setValueAtTime(1.4, now);

      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.32 * prox, now + 0.06 + distanceNorm * 0.14);
      gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

      noise.connect(lowpass);
      lowpass.connect(gain);
      gain.connect(this.ctx.destination);
      noise.start(now, 0, duration);

      if (distanceNorm < 0.7) {
        const sub = this.ctx.createOscillator();
        const subGain = this.ctx.createGain();
        sub.type = 'sine';
        sub.frequency.setValueAtTime(62, now);
        sub.frequency.exponentialRampToValueAtTime(30, now + 0.95);
        subGain.gain.setValueAtTime(0.2 * prox, now);
        subGain.gain.exponentialRampToValueAtTime(0.001, now + 1.05);
        sub.connect(subGain);
        subGain.connect(this.ctx.destination);
        sub.start(now);
        sub.stop(now + 1.08);
      }
    } catch {
      // Ignore audio failures
    }
  }

  /** Deep dual-tone maritime Ro-Ro ship foghorn played when a ferry departs port. */
  public playFerryHorn(): void {
    if (!this.enabled) return;
    if (!this.ctx) this.init();
    if (!this.ctx || this.ctx.state !== 'running') return;
    try {
      const now = this.ctx.currentTime;
      const duration = 2.35;

      const master = this.ctx.createGain();
      master.gain.setValueAtTime(0.001, now);
      master.gain.linearRampToValueAtTime(0.24, now + 0.16);
      master.gain.setValueAtTime(0.22, now + 1.45);
      master.gain.exponentialRampToValueAtTime(0.001, now + duration);

      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(420, now);
      filter.frequency.linearRampToValueAtTime(560, now + 0.25);
      filter.frequency.exponentialRampToValueAtTime(240, now + duration);
      filter.Q.setValueAtTime(2.2, now);

      filter.connect(master);
      master.connect(this.ctx.destination);

      const freqs = [108, 136, 216];
      const types: OscillatorType[] = ['sawtooth', 'sawtooth', 'triangle'];
      const gains = [0.55, 0.45, 0.18];

      for (let i = 0; i < freqs.length; i++) {
        const osc = this.ctx.createOscillator();
        const og = this.ctx.createGain();
        osc.type = types[i];
        osc.frequency.setValueAtTime(freqs[i] * 0.985, now);
        osc.frequency.linearRampToValueAtTime(freqs[i], now + 0.18);
        osc.frequency.setValueAtTime(freqs[i], now + 1.5);
        osc.frequency.linearRampToValueAtTime(freqs[i] * 0.96, now + duration);
        og.gain.setValueAtTime(gains[i], now);
        osc.connect(og);
        og.connect(filter);
        osc.start(now);
        osc.stop(now + duration + 0.04);
      }
    } catch {
      // Ignore audio failures
    }
  }

  /**
   * Starts the player's truck air horn (sustained while held via H key or HUD Horn button).
   * Uses the uploaded `horn_truck` recording with seamless sustain looping, or dual-tone synth fallback.
   */
  public startPlayerHorn(): void {
    if (!this.enabled) return;
    this.playerHornHeld = true;
    if (!this.ctx) this.init();
    if (!this.ctx) return;

    const trigger = () => {
      if (!this.playerHornHeld || !this.enabled || this.disposed || !this.ctx || this.ctx.state !== 'running') {
        return;
      }
      if (this.playerHornNode) return;

      const now = this.ctx.currentTime;
      const buf = this.customBuffers.get('horn_truck');
      if (buf) {
        try {
          const src = this.ctx.createBufferSource();
          src.buffer = buf;
          src.loop = true;
          if (buf.duration > 1.2) {
            src.loopStart = 0.35;
            src.loopEnd = Math.max(0.85, buf.duration - 0.45);
          }
          const gain = this.ctx.createGain();
          const targetGain = AUDIO_CATALOG_MAP.horn_truck.defaultGain;
          gain.gain.setValueAtTime(0.001, now);
          gain.gain.linearRampToValueAtTime(targetGain, now + 0.025);

          src.connect(gain);
          gain.connect(this.ctx.destination);
          src.start(now);

          this.playerHornNode = {
            startedAt: now,
            stop: () => {
              try {
                if (this.ctx && this.ctx.state !== 'closed') {
                  const t = this.ctx.currentTime;
                  gain.gain.cancelScheduledValues(t);
                  gain.gain.setValueAtTime(Math.max(0.001, gain.gain.value), t);
                  gain.gain.exponentialRampToValueAtTime(0.0005, t + 0.09);
                  src.stop(t + 0.11);
                } else {
                  src.stop();
                }
              } catch {
                // Ignore already stopped
              }
            },
          };
          return;
        } catch {
          // Fall through to procedural air horn
        }
      }

      // Procedural dual-tone pneumatic truck air horn fallback
      try {
        const osc1 = this.ctx.createOscillator();
        const osc2 = this.ctx.createOscillator();
        const filter = this.ctx.createBiquadFilter();
        const gain = this.ctx.createGain();
        osc1.type = 'sawtooth';
        osc2.type = 'triangle';
        osc1.frequency.setValueAtTime(185, now);
        osc2.frequency.setValueAtTime(233, now);
        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(940, now);
        filter.Q.setValueAtTime(2.2, now);

        gain.gain.setValueAtTime(0.001, now);
        gain.gain.linearRampToValueAtTime(0.11, now + 0.025);

        osc1.connect(filter);
        osc2.connect(filter);
        filter.connect(gain);
        gain.connect(this.ctx.destination);
        osc1.start(now);
        osc2.start(now);

        this.playerHornNode = {
          startedAt: now,
          stop: () => {
            try {
              if (this.ctx && this.ctx.state !== 'closed') {
                const t = this.ctx.currentTime;
                gain.gain.cancelScheduledValues(t);
                gain.gain.setValueAtTime(Math.max(0.001, gain.gain.value), t);
                gain.gain.exponentialRampToValueAtTime(0.0005, t + 0.08);
                osc1.stop(t + 0.1);
                osc2.stop(t + 0.1);
              } else {
                osc1.stop();
                osc2.stop();
              }
            } catch {
              // Ignore already stopped
            }
          },
        };
      } catch {
        // Ignore audio errors
      }
    };

    if (this.ctx.state === 'running') {
      trigger();
    } else if (this.ctx.state === 'suspended') {
      this.ctx.resume().then(trigger).catch(() => {});
    }
  }

  /** Releases the player's sustained truck air horn smoothly. */
  public stopPlayerHorn(): void {
    this.playerHornHeld = false;
    if (!this.playerHornNode) return;
    const node = this.playerHornNode;
    this.playerHornNode = null;
    if (this.ctx && this.ctx.state === 'running') {
      const heldSec = this.ctx.currentTime - node.startedAt;
      if (heldSec < 0.18) {
        const remainMs = Math.round((0.18 - heldSec) * 1000);
        window.setTimeout(() => node.stop(), remainMs);
        return;
      }
    }
    node.stop();
  }

  /**
   * Distance-attenuated AI traffic horn (custom `horn_truck`/`horn_van`/`horn_car` or dual-tone synth).
   * `distanceNorm` in [0, 1]: 0 = right next to player, 1 = audible edge.
   */
  public playTrafficHorn(
    kind: TrafficHornKind,
    distanceNorm: number,
    doubleTap: boolean = false,
  ): void {
    if (!this.ctx || !this.enabled || this.ctx.state !== 'running') return;
    if (distanceNorm >= 1) return;
    const nowMs = performance.now();
    if (nowMs - this.lastTrafficHornAt < 240) return;
    this.lastTrafficHornAt = nowMs;

    const prox = clamp(1 - distanceNorm, 0, 1);
    const customId: AudioSoundId =
      kind === 'truck' ? 'horn_truck' : kind === 'van' ? 'horn_van' : 'horn_car';
    if (this.customBuffers.has(customId)) {
      const gainScale = clamp(0.18 + 0.82 * prox * prox, 0.1, 1);
      const rate = kind === 'short_tap' ? 1.08 : 0.97 + Math.random() * 0.06;
      const firstDur = kind === 'truck' ? (doubleTap ? 0.34 : 0.72) : undefined;
      this.playCustomOneShot(customId, gainScale, rate, 0, firstDur);
      if (doubleTap) {
        const secondDur = kind === 'truck' ? 0.56 : undefined;
        this.playCustomOneShot(customId, gainScale * 0.95, rate, kind === 'truck' ? 0.42 : 0.28, secondDur);
      }
      return;
    }

    try {
      const now = this.ctx.currentTime;
      const vol = (0.015 + 0.085 * prox * prox) * (kind === 'truck' ? 1.25 : 1.0);

      let f1 = 415;
      let f2 = 523;
      let cutoff = 1650;
      let dur = 0.28;
      if (kind === 'van') {
        f1 = 349;
        f2 = 440;
        cutoff = 1380;
        dur = 0.3;
      } else if (kind === 'truck') {
        f1 = 185;
        f2 = 233;
        cutoff = 920;
        dur = 0.42;
      } else if (kind === 'short_tap') {
        f1 = 440;
        f2 = 554;
        cutoff = 1750;
        dur = 0.14;
      }

      const bursts = doubleTap ? [0, dur + 0.09] : [0];
      for (const offset of bursts) {
        const t0 = now + offset;
        const bDur = doubleTap && offset === 0 ? Math.min(dur, 0.16) : dur;

        const osc1 = this.ctx.createOscillator();
        const osc2 = this.ctx.createOscillator();
        const filter = this.ctx.createBiquadFilter();
        const gain = this.ctx.createGain();

        osc1.type = 'sawtooth';
        osc2.type = 'triangle';
        osc1.frequency.setValueAtTime(f1, t0);
        osc2.frequency.setValueAtTime(f2, t0);

        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(cutoff, t0);
        filter.Q.setValueAtTime(2.2, t0);

        gain.gain.setValueAtTime(0.0005, t0);
        gain.gain.linearRampToValueAtTime(vol, t0 + 0.018);
        gain.gain.setValueAtTime(vol * 0.92, t0 + Math.max(0.03, bDur - 0.045));
        gain.gain.exponentialRampToValueAtTime(0.0005, t0 + bDur);

        osc1.connect(filter);
        osc2.connect(filter);
        filter.connect(gain);
        gain.connect(this.ctx.destination);

        osc1.start(t0);
        osc2.start(t0);
        osc1.stop(t0 + bDur + 0.02);
        osc2.stop(t0 + bDur + 0.02);
      }
    } catch {
      // Ignore audio errors
    }
  }

  private stopCustomSirenSample(): void {
    if (!this.activeSirenSample) return;
    try {
      this.activeSirenSample.source.stop();
      this.activeSirenSample.source.disconnect();
      this.activeSirenSample.gain.disconnect();
    } catch {
      // Ignore already stopped
    }
    this.activeSirenSample = null;
  }

  /**
   * Updates continuous spatial European two-tone emergency siren (police / ambulance).
   * Uses custom looping `siren_police` / `siren_ambulance` sample when loaded, or procedural fallback.
   */
  public updateEmergencySiren(
    active: boolean,
    kind: EmergencySirenKind,
    distanceNorm: number,
    timeMs: number,
  ): void {
    if (!this.ctx || !this.enabled || this.ctx.state !== 'running') {
      if (this.ctx && this.ctx.state !== 'closed') {
        if (this.sirenGain) this.sirenGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.04);
        if (this.activeSirenSample) {
          this.activeSirenSample.gain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.04);
        }
      }
      return;
    }

    const now = this.ctx.currentTime;
    if (!active || distanceNorm >= 1) {
      if (this.sirenGain) this.sirenGain.gain.setTargetAtTime(0, now, 0.06);
      if (this.activeSirenSample) {
        this.activeSirenSample.gain.gain.setTargetAtTime(0, now, 0.06);
      }
      return;
    }

    const sampleId: AudioSoundId = kind === 'police' ? 'siren_police' : 'siren_ambulance';
    const customSirenBuf = this.customBuffers.get(sampleId);
    const prox = clamp(1 - distanceNorm, 0, 1);

    if (customSirenBuf) {
      if (this.sirenGain) this.sirenGain.gain.setTargetAtTime(0, now, 0.04);
      try {
        if (!this.activeSirenSample || this.activeSirenSample.kind !== kind) {
          this.stopCustomSirenSample();
          const source = this.ctx.createBufferSource();
          source.buffer = customSirenBuf;
          source.loop = true;
          const gain = this.ctx.createGain();
          gain.gain.setValueAtTime(0, now);
          source.connect(gain);
          gain.connect(this.ctx.destination);
          source.start(now);
          this.activeSirenSample = { source, gain, kind };
        }
        const targetGain = AUDIO_CATALOG_MAP[sampleId].defaultGain * (0.14 + 0.86 * prox * prox);
        this.activeSirenSample.gain.gain.setTargetAtTime(targetGain, now, 0.06);
      } catch {
        // Ignore custom siren playback errors
      }
      return;
    }

    // Procedural European two-tone fallback
    if (this.activeSirenSample) {
      this.activeSirenSample.gain.gain.setTargetAtTime(0, now, 0.05);
    }
    try {
      if (!this.sirenOsc || !this.sirenGain || !this.sirenFilter) {
        this.sirenOsc = this.ctx.createOscillator();
        this.sirenOsc.type = 'triangle';
        this.sirenOsc.frequency.setValueAtTime(587, now);

        this.sirenFilter = this.ctx.createBiquadFilter();
        this.sirenFilter.type = 'bandpass';
        this.sirenFilter.frequency.setValueAtTime(860, now);
        this.sirenFilter.Q.setValueAtTime(1.6, now);

        this.sirenGain = this.ctx.createGain();
        this.sirenGain.gain.setValueAtTime(0, now);

        this.sirenOsc.connect(this.sirenFilter);
        this.sirenFilter.connect(this.sirenGain);
        this.sirenGain.connect(this.ctx.destination);
        this.sirenOsc.start(now);
      }

      const targetGain = 0.008 + 0.048 * prox * prox;

      if (kind === 'police') {
        const hi = Math.floor(timeMs / 310) % 2 === 0;
        const baseFreq = hi ? 880 : 659;
        this.sirenOsc.frequency.setTargetAtTime(baseFreq, now, 0.02);
        this.sirenFilter.frequency.setTargetAtTime(hi ? 1100 : 820, now, 0.03);
      } else if (kind === 'fire_truck') {
        // Deeper Portuguese Bombeiros two-tone horn cadence (C5 / G4)
        const hi = Math.floor(timeMs / 480) % 2 === 0;
        const baseFreq = hi ? 523 : 392;
        this.sirenOsc.frequency.setTargetAtTime(baseFreq, now, 0.025);
        this.sirenFilter.frequency.setTargetAtTime(hi ? 740 : 540, now, 0.03);
      } else {
        const hi = Math.floor(timeMs / 460) % 2 === 0;
        const baseFreq = hi ? 587 : 440;
        this.sirenOsc.frequency.setTargetAtTime(baseFreq, now, 0.025);
        this.sirenFilter.frequency.setTargetAtTime(hi ? 820 : 620, now, 0.03);
      }
      this.sirenGain.gain.setTargetAtTime(targetGain, now, 0.05);
    } catch {
      // Ignore audio errors
    }
  }

  /** Enables or mutes all custom and procedural audio. */
  public setEnabled(enabled: boolean, isOutOfFuel: boolean = false): void {
    this.enabled = enabled;
    if (enabled) {
      this.init();
    }
    if (this.ctx && this.ctx.state !== 'closed') {
      const now = this.ctx.currentTime;
      if (this.engineGain) {
        const targetGain = enabled && !isOutOfFuel && !this.hasCustomEngineSamples() ? 0.04 : 0;
        this.engineGain.gain.cancelScheduledValues(now);
        this.engineGain.gain.setValueAtTime(targetGain, now);
      }
      if (!enabled) {
        this.stopActiveIgnitionOneShot();
        this.stopReverseLoop();
        this.stopPlayerHorn();
        for (const layer of this.engineLayers.values()) {
          layer.gain.gain.cancelScheduledValues(now);
          layer.gain.gain.setValueAtTime(0, now);
        }
        if (this.sirenGain) {
          this.sirenGain.gain.cancelScheduledValues(now);
          this.sirenGain.gain.setValueAtTime(0, now);
        }
        if (this.activeSirenSample) {
          this.activeSirenSample.gain.gain.cancelScheduledValues(now);
          this.activeSirenSample.gain.gain.setValueAtTime(0, now);
        }
        if (this.rainLoopNode) {
          this.rainLoopNode.gain.gain.cancelScheduledValues(now);
          this.rainLoopNode.gain.gain.setValueAtTime(0, now);
        }
      }
    }
  }

  /** Crisp two-tone enforcement alert chime when running a red traffic light. */
  public playTrafficFineAlert(): void {
    if (!this.enabled) return;
    if (!this.ctx) this.init();
    if (!this.ctx || this.ctx.state !== 'running') return;
    try {
      const now = this.ctx.currentTime;
      const notes = [880, 660];
      notes.forEach((freq, idx) => {
        if (!this.ctx) return;
        const t0 = now + idx * 0.14;
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freq, t0);
        gain.gain.setValueAtTime(0.001, t0);
        gain.gain.linearRampToValueAtTime(0.09, t0 + 0.015);
        gain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.12);
        osc.connect(gain);
        gain.connect(this.ctx.destination);
        osc.start(t0);
        osc.stop(t0 + 0.13);
      });
    } catch {
      // Ignore audio errors
    }
  }

  /** Filtered splash noise burst for entering shallow coastal water or submersion recovery. */
  public playWaterSplash(intensity: number = 0.7): void {
    if (!this.enabled) return;
    if (!this.ctx) this.init();
    if (!this.ctx || this.ctx.state !== 'running') return;
    try {
      if (!this.airBrakeNoiseBuffer) this.buildNoiseBuffers();
      if (!this.airBrakeNoiseBuffer) return;
      const now = this.ctx.currentTime;
      const strength = clamp(intensity, 0.2, 1.0);
      const src = this.ctx.createBufferSource();
      src.buffer = this.airBrakeNoiseBuffer;

      const filter = this.ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(920, now);
      filter.frequency.exponentialRampToValueAtTime(360, now + 0.32);
      filter.Q.setValueAtTime(0.9, now);

      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.11 * strength, now + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.34);

      src.connect(filter);
      filter.connect(gain);
      gain.connect(this.ctx.destination);
      src.start(now, 0, 0.35);
    } catch {
      // Ignore audio errors
    }
  }

  /** Releases oscillators, custom looping sources, buffers, listeners, and closes the AudioContext. */
  public dispose(): void {
    this.disposed = true;
    this.detachGestureUnlock();
    this.stopActiveIgnitionOneShot();
    this.stopReverseLoop();
    this.stopPlayerHorn();

    for (const layer of this.engineLayers.values()) {
      try {
        layer.source.stop();
        layer.source.disconnect();
        layer.gain.disconnect();
      } catch {
        // Ignore already stopped
      }
    }
    this.engineLayers.clear();

    this.stopCustomSirenSample();

    if (this.rainLoopNode) {
      try {
        this.rainLoopNode.source.stop();
        this.rainLoopNode.source.disconnect();
        this.rainLoopNode.gain.disconnect();
      } catch {
        // Ignore already stopped
      }
      this.rainLoopNode = null;
    }

    try {
      this.engineOsc?.stop();
      this.engineOsc?.disconnect();
    } catch {
      // Ignore oscillator already stopped
    }
    try {
      this.engineGain?.disconnect();
    } catch {
      // Ignore disconnect errors
    }
    try {
      this.sirenOsc?.stop();
      this.sirenOsc?.disconnect();
    } catch {
      // Ignore siren oscillator already stopped
    }
    try {
      this.sirenFilter?.disconnect();
      this.sirenGain?.disconnect();
    } catch {
      // Ignore disconnect errors
    }
    if (this.ctx) {
      this.ctx.close().catch(() => {});
    }
    this.engineOsc = null;
    this.engineGain = null;
    this.sirenOsc = null;
    this.sirenFilter = null;
    this.sirenGain = null;
    this.airBrakeNoiseBuffer = null;
    this.thunderNoiseBuffer = null;
    this.customBuffers.clear();
    this.manifestLoadStarted = false;
    this.manifestLoadPromise = null;
    this.ctx = null;
    this.currentGear = 0;
    this.smoothedRpm = 540;
    this.engineStartCtxTime = -10;
    this.shiftDipUntilMs = 0;
    this.lastGearShiftAt = -2000;
    this.wasBraking = false;
    this.lastAutoBrakeHissAt = -4000;
    this.lastReverseBeepTime = 0;
    this.lastResumeAttemptTime = 0;
    this.lastTrafficHornAt = -1000;
  }
}
