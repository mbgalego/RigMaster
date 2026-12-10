export type TimePeriod = 'dawn' | 'day' | 'dusk' | 'night';

/** Official night-operations schedule window (22:00–06:00). */
export const NIGHT_WINDOW_START_HOUR = 22;
export const NIGHT_WINDOW_END_HOUR = 6;

export function isHourInNightWindow(hour: number): boolean {
  const normalized = ((hour % 24) + 24) % 24;
  return normalized >= NIGHT_WINDOW_START_HOUR || normalized < NIGHT_WINDOW_END_HOUR;
}

interface TimeKeyframe {
  t: number; // 0..1 (0 = 00:00, 0.5 = 12:00)
  r: number;
  g: number;
  b: number;
  lamp: number; // 0..1 artificial light intensity factor
}

const KEYFRAMES: TimeKeyframe[] = [
  { t: 0.00, r: 34, g: 48, b: 78, lamp: 1.0 },    // 00:00 Noite
  { t: 0.20, r: 44, g: 58, b: 92, lamp: 0.95 },   // 04:48 Madrugada
  { t: 0.26, r: 230, g: 164, b: 132, lamp: 0.55 }, // 06:15 Amanhecer
  { t: 0.34, r: 248, g: 245, b: 238, lamp: 0.0 },  // 08:10 Manhã
  { t: 0.50, r: 255, g: 255, b: 255, lamp: 0.0 },  // 12:00 Meio-dia
  { t: 0.65, r: 255, g: 242, b: 214, lamp: 0.0 },  // 15:36 Tarde quente
  { t: 0.73, r: 246, g: 198, b: 148, lamp: 0.30 }, // 17:31 Hora dourada
  { t: 0.79, r: 214, g: 126, b: 108, lamp: 0.85 }, // 19:00 Entardecer
  { t: 0.85, r: 68, g: 72, b: 112, lamp: 1.0 },   // 20:24 Crepúsculo
  { t: 0.94, r: 34, g: 48, b: 78, lamp: 1.0 },    // 22:34 Noite
  { t: 1.00, r: 34, g: 48, b: 78, lamp: 1.0 },    // Wrap 24:00
];

const PERIOD_TARGETS: Record<TimePeriod, number> = {
  dawn: 0.26,
  day: 0.50,
  dusk: 0.79,
  night: 0.95,
};

export interface TimeOfDaySnapshot {
  period: TimePeriod;
  dayProgress: number;
  clockText: string;
  autoCycle: boolean;
  realTime: boolean;
  ambientColor: number;
  ambientRgb: { r: number; g: number; b: number };
  lampFactor: number;
  /** True when in-game clock is within the 22:00–06:00 night operations window (or forced night). */
  isNightWindow: boolean;
}

export class TimeOfDaySystem {
  private static instance: TimeOfDaySystem;

  private dayProgress: number = 0.46;
  private targetProgress: number | null = null;
  // In-game 24h day/night cycle is the default mode.
  private autoCycle: boolean = true;
  private realTime: boolean = false;
  // 1 full 24h in-game cycle in 12 real minutes (720s -> 30 real sec = 1 in-game hour)
  private cycleSpeedPerSec: number = 1 / 720;
  private listeners: Array<() => void> = [];
  private lastNotifiedPeriod: TimePeriod = 'day';
  private lastNotifiedMinute: number = -1;
  private lastNotifiedNightWindow: boolean = false;

  private constructor() {}

  public static getInstance(): TimeOfDaySystem {
    if (!TimeOfDaySystem.instance) {
      TimeOfDaySystem.instance = new TimeOfDaySystem();
    }
    return TimeOfDaySystem.instance;
  }

  public setPeriod(period: TimePeriod, immediate = false) {
    const target = PERIOD_TARGETS[period];
    this.autoCycle = false;
    this.realTime = false;
    if (immediate) {
      this.dayProgress = target;
      this.targetProgress = null;
    } else {
      this.targetProgress = target;
    }
    this.notify();
  }

  public setAutoCycle(enabled: boolean) {
    this.autoCycle = enabled;
    if (enabled) {
      this.targetProgress = null;
      // Simulated cycle and real-time clock are mutually exclusive.
      this.realTime = false;
    }
    this.notify();
  }

  public isAutoCycle(): boolean {
    return this.autoCycle;
  }

  /**
   * Real-time mode: the in-game time mirrors the real clock of the
   * device/browser where the game is running (00:00–24:00 mapped to 0..1).
   */
  public setRealTime(enabled: boolean) {
    this.realTime = enabled;
    if (enabled) {
      this.autoCycle = false;
      this.targetProgress = null;
      this.dayProgress = TimeOfDaySystem.getRealTimeProgress();
    }
    this.notify();
  }

  public isRealTime(): boolean {
    return this.realTime;
  }

  /** Progress (0..1) derived from the real device/browser clock. */
  private static getRealTimeProgress(): number {
    const now = new Date();
    return (now.getHours() * 3600 + now.getMinutes() * 60 + now.getSeconds()) / 86400;
  }

  public getHourOfDay(): number {
    return (((this.dayProgress % 1) + 1) % 1) * 24;
  }

  /** Sets the exact in-game clock hour (0..24) immediately and notifies listeners. */
  public setHourOfDay(hour: number): void {
    const normalized = ((hour % 24) + 24) % 24;
    this.autoCycle = false;
    this.realTime = false;
    this.targetProgress = null;
    this.dayProgress = normalized / 24;
    this.notify();
  }

  /** Advances the simulated 24h world clock by `minutes` (e.g. during a maritime ferry crossing). */
  public advanceMinutes(minutes: number): void {
    if (this.realTime || !Number.isFinite(minutes) || minutes <= 0) return;
    this.dayProgress = (this.dayProgress + minutes / (24 * 60)) % 1;
    this.targetProgress = null;
    this.notify();
  }

  /** Returns true when clock is inside 22:00–06:00 (or forced night modifier is active). */
  public isWithinNightWindow(forceNight = false): boolean {
    if (forceNight) return true;
    return isHourInNightWindow(this.getHourOfDay());
  }

  public getPeriod(): TimePeriod {
    const p = this.dayProgress;
    if (p >= 0.21 && p < 0.34) return 'dawn';
    if (p >= 0.34 && p < 0.73) return 'day';
    if (p >= 0.73 && p < 0.85) return 'dusk';
    return 'night';
  }

  public update(deltaMs: number) {
    const dt = Math.min(deltaMs / 1000, 0.1);
    let changed = false;

    if (this.realTime) {
      // Follow the real device/browser clock exactly.
      this.dayProgress = TimeOfDaySystem.getRealTimeProgress();
      changed = true;
    } else if (this.autoCycle) {
      this.dayProgress = (this.dayProgress + this.cycleSpeedPerSec * dt) % 1;
      changed = true;
    } else if (this.targetProgress !== null) {
      let diff = this.targetProgress - this.dayProgress;
      if (diff > 0.5) diff -= 1;
      if (diff < -0.5) diff += 1;

      const transDt = Math.min(deltaMs / 1000, 0.25);
      const step = 1.4 * transDt;
      if (Math.abs(diff) <= step) {
        this.dayProgress = this.targetProgress;
        this.targetProgress = null;
      } else {
        this.dayProgress = (this.dayProgress + Math.sign(diff) * step + 1) % 1;
      }
      changed = true;
    }

    if (changed) {
      const period = this.getPeriod();
      const nightWin = this.isWithinNightWindow(false);
      const totalMinutes = Math.floor(this.dayProgress * 24 * 60);
      const rounded15 = Math.floor(totalMinutes / 15);
      if (
        period !== this.lastNotifiedPeriod ||
        rounded15 !== this.lastNotifiedMinute ||
        nightWin !== this.lastNotifiedNightWindow
      ) {
        this.lastNotifiedPeriod = period;
        this.lastNotifiedMinute = rounded15;
        this.lastNotifiedNightWindow = nightWin;
        this.notify();
      }
    }
  }

  public getAmbientInfo(forceNight = false): {
    ambientColor: number;
    ambientRgb: { r: number; g: number; b: number };
    lampFactor: number;
  } {
    if (forceNight) {
      const r = 34;
      const g = 48;
      const b = 78;
      return {
        ambientColor: (r << 16) | (g << 8) | b,
        ambientRgb: { r, g, b },
        lampFactor: 1.0,
      };
    }

    const p = this.dayProgress;
    let a = KEYFRAMES[0];
    let bKf = KEYFRAMES[KEYFRAMES.length - 1];
    for (let i = 0; i < KEYFRAMES.length - 1; i++) {
      if (p >= KEYFRAMES[i].t && p <= KEYFRAMES[i + 1].t) {
        a = KEYFRAMES[i];
        bKf = KEYFRAMES[i + 1];
        break;
      }
    }

    const span = Math.max(0.0001, bKf.t - a.t);
    const u = Math.max(0, Math.min(1, (p - a.t) / span));
    const smooth = u * u * (3 - 2 * u);

    const r = Math.round(a.r + (bKf.r - a.r) * smooth);
    const g = Math.round(a.g + (bKf.g - a.g) * smooth);
    const b = Math.round(a.b + (bKf.b - a.b) * smooth);
    const lampFactor = a.lamp + (bKf.lamp - a.lamp) * smooth;

    return {
      ambientColor: (r << 16) | (g << 8) | b,
      ambientRgb: { r, g, b },
      lampFactor,
    };
  }

  public getClockText(): string {
    const totalMinutes = Math.floor(((this.dayProgress % 1) + 1) % 1 * 24 * 60);
    const h = Math.floor(totalMinutes / 60) % 24;
    const m = totalMinutes % 60;
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  }

  public getSnapshot(forceNight = false): TimeOfDaySnapshot {
    const info = this.getAmbientInfo(forceNight);
    return {
      period: forceNight ? 'night' : this.getPeriod(),
      dayProgress: this.dayProgress,
      clockText: this.getClockText(),
      autoCycle: this.autoCycle,
      realTime: this.realTime,
      ambientColor: info.ambientColor,
      ambientRgb: info.ambientRgb,
      lampFactor: info.lampFactor,
      isNightWindow: this.isWithinNightWindow(forceNight),
    };
  }

  /** Exports time-of-day state for live session autosave. */
  public exportSessionState(): { dayProgress: number; autoCycle: boolean; realTime: boolean } {
    return {
      dayProgress: (((this.dayProgress % 1) + 1) % 1),
      autoCycle: this.autoCycle,
      realTime: this.realTime,
    };
  }

  /** Restores time-of-day state cleanly from a persisted session snapshot. */
  public restoreSessionState(state: {
    dayProgress: number;
    autoCycle: boolean;
    realTime: boolean;
  }): void {
    const progress = Number.isFinite(state.dayProgress)
      ? (((state.dayProgress % 1) + 1) % 1)
      : 0.46;
    this.targetProgress = null;
    if (state.realTime) {
      this.realTime = true;
      this.autoCycle = false;
      this.dayProgress = TimeOfDaySystem.getRealTimeProgress();
    } else {
      this.realTime = false;
      this.autoCycle = Boolean(state.autoCycle);
      this.dayProgress = progress;
    }
    this.lastNotifiedPeriod = this.getPeriod();
    this.lastNotifiedNightWindow = this.isWithinNightWindow(false);
    const totalMinutes = Math.floor(this.dayProgress * 24 * 60);
    this.lastNotifiedMinute = Math.floor(totalMinutes / 15);
    this.notify();
  }

  public subscribe(listener: () => void): () => void {
    this.listeners.push(listener);
    return () => {
      this.listeners = this.listeners.filter((l) => l !== listener);
    };
  }

  private notify() {
    this.listeners.forEach((l) => l());
  }
}
