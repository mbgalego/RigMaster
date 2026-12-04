/**
 * Catalog, manifest parser, and virtual automatic gearbox math for RigMaster's
 * hybrid custom-sample + Web Audio API fallback sound engine.
 *
 * Pure TypeScript module (no Phaser/DOM dependencies) so it can be unit-tested in Node.
 */

export type EngineIgnitionState = 'off' | 'starting' | 'on';

export type AudioSoundId =
  | 'engine_idle'
  | 'engine_low'
  | 'engine_high'
  | 'engine_exhaust_idle'
  | 'engine_rpm_500'
  | 'engine_rpm_1000'
  | 'engine_rpm_1500'
  | 'engine_rpm_2000'
  | 'engine_rpm_2500'
  | 'engine_rpm_3000'
  | 'engine_rpm_3700'
  | 'engine_start'
  | 'engine_stop'
  | 'gear_shift_up'
  | 'gear_shift_down'
  | 'air_brake_release'
  | 'reverse_beep'
  | 'trailer_couple'
  | 'trailer_decouple'
  | 'refuel_loop'
  | 'ui_success'
  | 'repair_wrench'
  | 'collision_impact'
  | 'fragile_break'
  | 'horn_truck'
  | 'horn_car'
  | 'horn_van'
  | 'siren_police'
  | 'siren_ambulance'
  | 'weather_thunder'
  | 'weather_rain_loop';

export type AudioCategory =
  | 'engine'
  | 'drivetrain'
  | 'coupling'
  | 'workshop'
  | 'traffic'
  | 'weather';

export interface AudioSoundSpec {
  id: AudioSoundId;
  category: AudioCategory;
  suggestedPath: string;
  loop: boolean;
  defaultGain: number;
  labelPt: string;
}

export interface EngineRpmBandSpec {
  id: AudioSoundId;
  rpm: number;
}

export interface RpmBandMixEntry {
  id: AudioSoundId;
  rpm: number;
  weight: number;
  playbackRate: number;
}

export const ENGINE_RPM_BANDS: readonly EngineRpmBandSpec[] = [
  { id: 'engine_rpm_500', rpm: 500 },
  { id: 'engine_rpm_1000', rpm: 1000 },
  { id: 'engine_rpm_1500', rpm: 1500 },
  { id: 'engine_rpm_2000', rpm: 2000 },
  { id: 'engine_rpm_2500', rpm: 2500 },
  { id: 'engine_rpm_3000', rpm: 3000 },
  { id: 'engine_rpm_3700', rpm: 3700 },
] as const;

export const AUDIO_BASE_URL = '/assets/audio/';
export const AUDIO_MANIFEST_URL = '/assets/audio/audio-manifest.json';

export const AUDIO_CATALOG: readonly AudioSoundSpec[] = [
  // Motor (3-band legado + 7-band multi-RPM diesel + escape ralenti + ignição ON/OFF)
  { id: 'engine_idle', category: 'engine', suggestedPath: 'engine/engine_idle.ogg', loop: true, defaultGain: 0.11, labelPt: 'Motor Diesel — Ralenti (Idle Legado)' },
  { id: 'engine_low', category: 'engine', suggestedPath: 'engine/engine_low.ogg', loop: true, defaultGain: 0.12, labelPt: 'Motor Diesel — Baixas RPM (Legado)' },
  { id: 'engine_high', category: 'engine', suggestedPath: 'engine/engine_high.ogg', loop: true, defaultGain: 0.13, labelPt: 'Motor Diesel — Altas RPM (Legado)' },
  { id: 'engine_exhaust_idle', category: 'engine', suggestedPath: 'engine/engine_exhaust_idle.mp3', loop: true, defaultGain: 0.065, labelPt: 'Escape Diesel — Ralenti (Exhaust Idle)' },
  { id: 'engine_rpm_500', category: 'engine', suggestedPath: 'engine/500rpm.mp3', loop: true, defaultGain: 0.105, labelPt: 'Motor Diesel — 500 RPM (Ralenti)' },
  { id: 'engine_rpm_1000', category: 'engine', suggestedPath: 'engine/1000rpm.mp3', loop: true, defaultGain: 0.11, labelPt: 'Motor Diesel — 1000 RPM' },
  { id: 'engine_rpm_1500', category: 'engine', suggestedPath: 'engine/1500rpm.mp3', loop: true, defaultGain: 0.115, labelPt: 'Motor Diesel — 1500 RPM' },
  { id: 'engine_rpm_2000', category: 'engine', suggestedPath: 'engine/2000rpm.mp3', loop: true, defaultGain: 0.12, labelPt: 'Motor Diesel — 2000 RPM' },
  { id: 'engine_rpm_2500', category: 'engine', suggestedPath: 'engine/2500rpm.mp3', loop: true, defaultGain: 0.125, labelPt: 'Motor Diesel — 2500 RPM' },
  { id: 'engine_rpm_3000', category: 'engine', suggestedPath: 'engine/3000rpm.mp3', loop: true, defaultGain: 0.13, labelPt: 'Motor Diesel — 3000 RPM' },
  { id: 'engine_rpm_3700', category: 'engine', suggestedPath: 'engine/3700rpm.mp3', loop: true, defaultGain: 0.135, labelPt: 'Motor Diesel — 3700 RPM (Carga Máxima)' },
  { id: 'engine_start', category: 'engine', suggestedPath: 'engine/engine_start.mp3', loop: false, defaultGain: 0.19, labelPt: 'Ignição / Arranque do Motor (ON)' },
  { id: 'engine_stop', category: 'engine', suggestedPath: 'engine/engine_stop.mp3', loop: false, defaultGain: 0.19, labelPt: 'Desligar Motor (OFF)' },
  // Caixa & Travões
  { id: 'gear_shift_up', category: 'drivetrain', suggestedPath: 'sfx/gear_shift_up.ogg', loop: false, defaultGain: 0.24, labelPt: 'Engate de Mudança (Subir)' },
  { id: 'gear_shift_down', category: 'drivetrain', suggestedPath: 'sfx/gear_shift_down.ogg', loop: false, defaultGain: 0.22, labelPt: 'Engate de Mudança (Reduzir)' },
  { id: 'air_brake_release', category: 'drivetrain', suggestedPath: 'sfx/air_brake_release.ogg', loop: false, defaultGain: 0.26, labelPt: 'Descarga Travão Pneumático (Ar)' },
  { id: 'reverse_beep', category: 'drivetrain', suggestedPath: 'sfx/reverse_beep.mp3', loop: true, defaultGain: 0.14, labelPt: 'Sinal Sonoro de Marcha-Atrás' },
  // Engate / Atrelado
  { id: 'trailer_couple', category: 'coupling', suggestedPath: 'sfx/trailer_couple.ogg', loop: false, defaultGain: 0.34, labelPt: 'Engate de Atrelado (5.ª Roda + Ar)' },
  { id: 'trailer_decouple', category: 'coupling', suggestedPath: 'sfx/trailer_decouple.ogg', loop: false, defaultGain: 0.30, labelPt: 'Desengate de Atrelado (Destrancar + Ar)' },
  // Oficina, Combustível & Impactos
  { id: 'refuel_loop', category: 'workshop', suggestedPath: 'sfx/refuel_pump.ogg', loop: false, defaultGain: 0.24, labelPt: 'Bomba de Abastecimento (Gasóleo)' },
  { id: 'ui_success', category: 'workshop', suggestedPath: 'sfx/ui_success.ogg', loop: false, defaultGain: 0.26, labelPt: 'Confirmação (Entrega / Abastecimento / GPS)' },
  { id: 'repair_wrench', category: 'workshop', suggestedPath: 'sfx/repair_wrench.ogg', loop: false, defaultGain: 0.28, labelPt: 'Reparação Oficina (Chave Pneumática)' },
  { id: 'collision_impact', category: 'workshop', suggestedPath: 'sfx/collision_impact.ogg', loop: false, defaultGain: 0.36, labelPt: 'Impacto / Colisão Pesada' },
  { id: 'fragile_break', category: 'workshop', suggestedPath: 'sfx/fragile_break.ogg', loop: false, defaultGain: 0.30, labelPt: 'Dano em Carga Frágil (Vidro)' },
  // Trânsito & Emergência
  { id: 'horn_truck', category: 'traffic', suggestedPath: 'traffic/horn_truck.mp3', loop: false, defaultGain: 0.24, labelPt: 'Buzina de Ar (Camião)' },
  { id: 'horn_car', category: 'traffic', suggestedPath: 'traffic/horn_car.ogg', loop: false, defaultGain: 0.38, labelPt: 'Buzina de Carro Ligeiro' },
  { id: 'horn_van', category: 'traffic', suggestedPath: 'traffic/horn_van.ogg', loop: false, defaultGain: 0.40, labelPt: 'Buzina de Carrinha / Furgão' },
  { id: 'siren_police', category: 'traffic', suggestedPath: 'traffic/siren_police.ogg', loop: true, defaultGain: 0.32, labelPt: 'Sirene Polícia Europeia (Loop)' },
  { id: 'siren_ambulance', category: 'traffic', suggestedPath: 'traffic/siren_ambulance.ogg', loop: true, defaultGain: 0.32, labelPt: 'Sirene Ambulância Europeia (Loop)' },
  // Clima & Ambiente
  { id: 'weather_thunder', category: 'weather', suggestedPath: 'weather/thunder.ogg', loop: false, defaultGain: 0.58, labelPt: 'Trovão / Trovoada' },
  { id: 'weather_rain_loop', category: 'weather', suggestedPath: 'weather/rain_loop.ogg', loop: true, defaultGain: 0.24, labelPt: 'Chuva na Cabina (Loop)' },
] as const;

export const AUDIO_CATALOG_MAP: Record<AudioSoundId, AudioSoundSpec> = AUDIO_CATALOG.reduce(
  (acc, item) => {
    acc[item.id] = item;
    return acc;
  },
  {} as Record<AudioSoundId, AudioSoundSpec>,
);

const VALID_AUDIO_IDS = new Set<string>(AUDIO_CATALOG.map((s) => s.id));

/**
 * Safely parses `audio-manifest.json` and returns a map of configured custom
 * audio URLs. Null/empty/unknown entries are ignored cleanly so absent sounds
 * fall back to Web Audio API synthesis without triggering 404 requests.
 */
export function parseAudioManifest(raw: unknown): Partial<Record<AudioSoundId, string>> {
  const resolved: Partial<Record<AudioSoundId, string>> = {};
  if (!raw || typeof raw !== 'object') return resolved;

  const root = raw as Record<string, unknown>;
  const table =
    root.sounds && typeof root.sounds === 'object'
      ? (root.sounds as Record<string, unknown>)
      : root;

  for (const [key, val] of Object.entries(table)) {
    if (!VALID_AUDIO_IDS.has(key)) continue;
    if (typeof val !== 'string') continue;
    const trimmed = val.trim();
    if (!trimmed) continue;

    // Prevent protocol/path traversal anomalies while allowing clean relative or /assets/audio/ paths
    if (trimmed.includes('..') || /^https?:/i.test(trimmed)) continue;
    const url = trimmed.startsWith('/') ? trimmed : `${AUDIO_BASE_URL}${trimmed.replace(/^\.?\//, '')}`;
    resolved[key as AudioSoundId] = url;
  }

  return resolved;
}

/**
 * Speed thresholds (km/h) for a 6-speed heavy truck automatic gearbox with
 * upshift/downshift hysteresis so gears never oscillate around a boundary.
 */
const UPSHIFT_KMH = [0, 14, 27, 41, 56, 72] as const;
const DOWNSHIFT_KMH = [0, 9, 20, 33, 47, 63] as const;

/**
 * Computes the virtual gear (`-1` = Reverse, `0` = Idle/Neutral, `1..6` = Forward)
 * with smooth hysteresis between upshifts and downshifts.
 */
export function computeVirtualGear(
  speedKmh: number,
  isReversing: boolean,
  isAccelerating: boolean,
  prevGear: number,
): number {
  if (isReversing) return -1;
  if (speedKmh < 1.5 && !isAccelerating) return 0;

  let gear = prevGear < 1 ? 1 : Math.min(6, Math.max(1, prevGear));

  // Upshift when crossing upper band threshold
  while (gear < 6 && speedKmh >= UPSHIFT_KMH[gear]) {
    gear++;
  }
  // Downshift only below the lower hysteresis band
  while (gear > 1 && speedKmh < DOWNSHIFT_KMH[gear - 1]) {
    gear--;
  }
  return gear;
}

/**
 * Returns a normalized RPM value in `[0, 1]` inside the current virtual gear,
 * giving natural sawtooth RPM sweeps across shifts instead of a flat linear ramp.
 */
export function computeGearRpmNorm(
  speedKmh: number,
  gear: number,
  isAccelerating: boolean,
): number {
  if (gear === 0) return isAccelerating ? 0.22 : 0.0;
  if (gear === -1) {
    const revNorm = Math.min(1, speedKmh / 24);
    return Math.min(1, revNorm * 0.72 + (isAccelerating ? 0.16 : 0));
  }
  const gIdx = Math.min(6, Math.max(1, gear));
  const lo = gIdx === 1 ? 0 : DOWNSHIFT_KMH[gIdx - 1] * 0.72;
  const hi = gIdx === 6 ? 95 : UPSHIFT_KMH[gIdx] * 1.06;
  const span = Math.max(8, hi - lo);
  const base = Math.max(0, Math.min(1, (speedKmh - lo) / span));
  return Math.max(0, Math.min(1, base * 0.86 + (isAccelerating ? 0.14 : 0)));
}

/**
 * Maps virtual gearbox normalized RPM + vehicle speed + load into physical diesel RPM
 * spanning `[520 .. 3700]` so all 7 multi-RPM engine recordings (`500`..`3700`) play
 * naturally from deep idle through crawling, mid-range acceleration, and highway load.
 */
export function computeDieselRpm(
  effectiveRpmNorm: number,
  speedKmh: number,
  gear: number,
  isAccelerating: boolean,
): number {
  const norm = Math.max(0, Math.min(1, effectiveRpmNorm));
  if (gear === 0) {
    return isAccelerating ? 540 + norm * 1050 : 540;
  }
  if (gear === -1) {
    return 620 + norm * 1650 + (isAccelerating ? 180 : 0);
  }
  const speedBlend = Math.max(0, Math.min(1, speedKmh / 85));
  // Lower gears sweep 680 -> ~2750 RPM; top gears and highway load sweep up to 3700 RPM
  const floorRpm = 680 + speedBlend * 520;
  const peakRpm = 2650 + speedBlend * 1050;
  const loadRpm = isAccelerating ? 180 : -110;
  return Math.max(520, Math.min(3700, floorRpm + norm * (peakRpm - floorRpm) + loadRpm));
}

/**
 * Computes equal-power (cosine/sine) crossfade weights and proportional pitch-bend
 * playback rates across the loaded RPM bands so transitions between adjacent recordings
 * stay smooth, natural, and constant-loudness (`sum(weight^2) === 1`).
 */
export function computeRpmBandWeights(
  rpm: number,
  availableBands: readonly EngineRpmBandSpec[] = ENGINE_RPM_BANDS,
): RpmBandMixEntry[] {
  if (availableBands.length === 0) return [];
  const sorted =
    availableBands === ENGINE_RPM_BANDS
      ? availableBands
      : [...availableBands].sort((a, b) => a.rpm - b.rpm);

  const clampedRpm = Math.max(380, Math.min(4200, rpm));
  const rateFor = (bandRpm: number) => Math.max(0.72, Math.min(1.38, clampedRpm / bandRpm));

  if (sorted.length === 1 || clampedRpm <= sorted[0].rpm) {
    return sorted.map((b, idx) => ({
      id: b.id,
      rpm: b.rpm,
      weight: idx === 0 ? 1 : 0,
      playbackRate: rateFor(b.rpm),
    }));
  }

  const lastIdx = sorted.length - 1;
  if (clampedRpm >= sorted[lastIdx].rpm) {
    return sorted.map((b, idx) => ({
      id: b.id,
      rpm: b.rpm,
      weight: idx === lastIdx ? 1 : 0,
      playbackRate: rateFor(b.rpm),
    }));
  }

  let loIdx = 0;
  for (let i = 0; i < lastIdx; i++) {
    if (clampedRpm >= sorted[i].rpm && clampedRpm <= sorted[i + 1].rpm) {
      loIdx = i;
      break;
    }
  }
  const hiIdx = loIdx + 1;
  const loBand = sorted[loIdx];
  const hiBand = sorted[hiIdx];
  const t = Math.max(0, Math.min(1, (clampedRpm - loBand.rpm) / Math.max(1, hiBand.rpm - loBand.rpm)));
  const loWeight = Math.cos(t * Math.PI * 0.5);
  const hiWeight = Math.sin(t * Math.PI * 0.5);

  return sorted.map((b, idx) => ({
    id: b.id,
    rpm: b.rpm,
    weight: idx === loIdx ? loWeight : idx === hiIdx ? hiWeight : 0,
    playbackRate: rateFor(b.rpm),
  }));
}

export const MAX_CONCURRENT_AUDIO_LOADS = 3;

/**
 * Executes async tasks with a fixed concurrency cap (`MAX_CONCURRENT_AUDIO_LOADS`),
 * aborting cleanly before dequeuing further work whenever `shouldAbort()` turns true.
 */
export async function runBoundedAudioQueue<T>(
  items: readonly T[],
  concurrency: number,
  shouldAbort: () => boolean,
  worker: (item: T) => Promise<void>,
): Promise<void> {
  if (items.length === 0 || shouldAbort()) return;
  const workerCount = Math.max(1, Math.min(Math.floor(concurrency) || 1, items.length));
  let cursor = 0;

  const runWorker = async () => {
    while (!shouldAbort()) {
      const idx = cursor++;
      if (idx >= items.length) break;
      await worker(items[idx]);
    }
  };

  await Promise.all(Array.from({ length: workerCount }, () => runWorker()));
}

