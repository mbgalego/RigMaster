/**
 * Pure traffic signal timing, stop-line geometry, red-light crossing detection,
 * and progressive fine / license-points math for RigMaster.
 *
 * Kept completely free of Phaser / DOM imports so all enforcement rules,
 * 2-second grace windows, anti-abuse progressive escalation, and recovery logic
 * can be deterministically unit-tested in Node.
 */

export const TL_GREEN_MS = 6500;
export const TL_YELLOW_MS = 1500;
export const TL_ALL_RED_MS = 1000;
export const TL_HALF_CYCLE_MS = TL_GREEN_MS + TL_YELLOW_MS + TL_ALL_RED_MS; // 9000ms per axis
export const TL_FULL_CYCLE_MS = TL_HALF_CYCLE_MS * 2;                     // 18000ms full cycle
export const TL_RED_START_OFFSET_MS = TL_GREEN_MS + TL_YELLOW_MS;         // 8000ms
export const RED_LIGHT_GRACE_MS = 2000;

export const MAX_DRIVER_POINTS = 12;
export const POINTS_LOST_PER_RED_LIGHT = 2;
export const MAX_TRAFFIC_OFFENSE_TIER = 3;
export const BASE_RED_LIGHT_FINE_EUR = 400;
export const TRAFFIC_OFFENSE_MULTIPLIERS = [1.0, 1.5, 2.25, 3.0] as const;
export const CLEAN_KM_FOR_POINT_RECOVERY = 5.0;

export interface TrafficSignalEval {
  red: boolean;
  amber: boolean;
  green: boolean;
  /** Milliseconds elapsed inside the current red phase (0 when not red). */
  redElapsedMs: number;
  /** True strictly when red has been active longer than the 2s grace window (> 2000ms). */
  isPunishableRed: boolean;
  /** Monotonic cycle epoch index so a red phase spanning clock wrap is never double-counted. */
  cycleEpoch: number;
}

export interface StopLineGeometry {
  lightId: string;
  group: 0 | 1;
  cx: number;
  cy: number;
  cosA: number;
  sinA: number;
  perpX: number;
  perpY: number;
  stopLineWidth: number;
}

export interface TrafficLightEntityLike {
  id: string;
  x: number;
  y: number;
  params?: Record<string, unknown>;
}

export interface RedLightViolationEvent {
  lightId: string;
  violationKey: string;
  redElapsedMs: number;
  speedKmh: number;
  stopLineX: number;
  stopLineY: number;
}

export interface ProgressiveTrafficFineEval {
  tierUsed: number;
  nextTier: number;
  multiplier: number;
  fineEur: number;
  pointsLost: number;
}

/**
 * Evaluates a traffic light's exact signal phase, elapsed red time, 2s grace window,
 * and wrap-immune cycle epoch from total elapsed simulation clock (`totalClockMs >= 0`).
 */
export function evaluateTrafficSignalTiming(
  totalClockMs: number,
  group: 0 | 1,
): TrafficSignalEval {
  const safeClock = Number.isFinite(totalClockMs) ? Math.max(0, totalClockMs) : 0;
  const shifted = safeClock + (group === 1 ? TL_HALF_CYCLE_MS : 0);
  const cycleEpoch = Math.floor(shifted / TL_FULL_CYCLE_MS);
  const t = ((shifted % TL_FULL_CYCLE_MS) + TL_FULL_CYCLE_MS) % TL_FULL_CYCLE_MS;

  if (t < TL_GREEN_MS) {
    return {
      red: false,
      amber: false,
      green: true,
      redElapsedMs: 0,
      isPunishableRed: false,
      cycleEpoch,
    };
  }
  if (t < TL_RED_START_OFFSET_MS) {
    return {
      red: false,
      amber: true,
      green: false,
      redElapsedMs: 0,
      isPunishableRed: false,
      cycleEpoch,
    };
  }

  const redElapsedMs = t - TL_RED_START_OFFSET_MS;
  return {
    red: true,
    amber: false,
    green: false,
    redElapsedMs,
    isPunishableRed: redElapsedMs > RED_LIGHT_GRACE_MS,
    cycleEpoch,
  };
}

/**
 * Resolves exact pavement stop-bar coordinates and approach unit vectors for both
 * modern `approachAngle`-aligned signals and legacy `dir` ('n'|'s'|'e'|'w') signals.
 * Mirrors `WorldObjects.drawApproachRoadMarking` 1:1.
 */
export function resolveTrafficLightStopLine(
  obj: TrafficLightEntityLike,
): StopLineGeometry | null {
  const dir = obj.params?.dir as 'n' | 's' | 'e' | 'w' | undefined;
  const rawApproach = obj.params?.approachAngle;
  const approachAngle =
    typeof rawApproach === 'number' && Number.isFinite(rawApproach)
      ? rawApproach
      : undefined;

  if (!dir && approachAngle === undefined) return null;

  const group: 0 | 1 = obj.params?.group === 1 ? 1 : 0;
  const inset = 4;
  const gap = 6;
  let cosA: number;
  let sinA: number;
  let perpX: number;
  let perpY: number;
  let cx: number;
  let cy: number;
  let stopLineWidth: number;

  if (approachAngle !== undefined) {
    cosA = Math.cos(approachAngle);
    sinA = Math.sin(approachAngle);
    perpX = -sinA;
    perpY = cosA;

    const rawRoadW = Number(obj.params?.roadWidth);
    const roadHalf = (Number.isFinite(rawRoadW) && rawRoadW > 0 ? rawRoadW : 128) / 2;
    const rawShoulder = Number(obj.params?.shoulderMargin);
    const shoulderMargin = Number.isFinite(rawShoulder) ? rawShoulder : 28;
    const rawStopOffset = Number(obj.params?.stopLineOffset);
    const stopLineOffset = Number.isFinite(rawStopOffset) ? rawStopOffset : roadHalf / 2;
    const rawStopWidth = Number(obj.params?.stopLineWidth);
    stopLineWidth = Number.isFinite(rawStopWidth)
      ? rawStopWidth
      : Math.max(12, roadHalf - inset * 2);

    const offsetFromPost = roadHalf + shoulderMargin - stopLineOffset;
    cx = obj.x - perpX * offsetFromPost - cosA * gap;
    cy = obj.y - perpY * offsetFromPost - sinA * gap;
  } else {
    const halfRoad = 64;
    stopLineWidth = halfRoad - inset * 2;
    const jcx = obj.x + (dir === 'n' ? -92 : dir === 's' ? 92 : dir === 'e' ? 132 : -132);
    const jcy = obj.y + (dir === 'n' ? -132 : dir === 's' ? 132 : dir === 'e' ? -92 : 92);

    if (dir === 'n') {
      cosA = 0; sinA = -1; perpX = 1; perpY = 0;
      cx = jcx + halfRoad / 2;
      cy = obj.y + gap;
    } else if (dir === 's') {
      cosA = 0; sinA = 1; perpX = -1; perpY = 0;
      cx = jcx - halfRoad / 2;
      cy = obj.y - gap;
    } else if (dir === 'e') {
      cosA = 1; sinA = 0; perpX = 0; perpY = 1;
      cx = obj.x - gap;
      cy = jcy + halfRoad / 2;
    } else {
      cosA = -1; sinA = 0; perpX = 0; perpY = -1;
      cx = obj.x + gap;
      cy = jcy - halfRoad / 2;
    }
  }

  return {
    lightId: obj.id,
    group,
    cx,
    cy,
    cosA,
    sinA,
    perpX,
    perpY,
    stopLineWidth,
  };
}

/** Computes world coordinates of the truck's front bumper probe for stop-bar crossing checks. */
export function computeTruckFrontProbe(
  x: number,
  y: number,
  angleRad: number,
  truckLengthPx: number,
): { x: number; y: number } {
  const fx = Math.sin(angleRad);
  const fy = -Math.cos(angleRad);
  const reach = Math.max(12, truckLengthPx * 0.44);
  return {
    x: x + fx * reach,
    y: y + fy * reach,
  };
}

/**
 * Evaluates whether the truck's front bumper crossed a red-light stop bar in the
 * controlled approach direction past the 2-second grace period.
 */
export function evaluateRedLightCrossings(input: {
  stopLines: ReadonlyArray<StopLineGeometry>;
  totalClockMs: number;
  prevFront: { x: number; y: number };
  currFront: { x: number; y: number };
  truckAngleRad: number;
  truckLayer: 0 | 1;
  speedKmh: number;
  finedKeys: ReadonlySet<string>;
}): RedLightViolationEvent | null {
  // Ground-level traffic lights never apply to vehicles elevated on viaducts (layer 1)
  if (input.truckLayer !== 0) return null;
  // Require positive forward motion (> 5 km/h) so braking/reversing onto the line isn't penalized
  if (input.speedKmh <= 5) return null;
  // Guard against teleport/spawn jumps
  const stepDist = Math.hypot(
    input.currFront.x - input.prevFront.x,
    input.currFront.y - input.prevFront.y,
  );
  if (stepDist <= 0.05 || stepDist > 120) return null;

  const fx = Math.sin(input.truckAngleRad);
  const fy = -Math.cos(input.truckAngleRad);

  const signalCache: [TrafficSignalEval | null, TrafficSignalEval | null] = [null, null];

  for (const sl of input.stopLines) {
    // Quick radial cull before projections
    const dx = input.currFront.x - sl.cx;
    const dy = input.currFront.y - sl.cy;
    if (dx * dx + dy * dy > 160 * 160) continue;

    // Must be heading along the controlled approach vector (excludes cross traffic & opposing lane)
    const headingDot = fx * sl.cosA + fy * sl.sinA;
    if (headingDot < 0.45) continue;

    let sig = signalCache[sl.group];
    if (!sig) {
      sig = evaluateTrafficSignalTiming(input.totalClockMs, sl.group);
      signalCache[sl.group] = sig;
    }
    if (!sig.isPunishableRed) continue;

    const violationKey = `${sl.lightId}_${sig.cycleEpoch}`;
    if (input.finedKeys.has(violationKey)) continue;

    // Stop-bar plane crossing: upstream (<= 0) -> downstream (> 0)
    const prevAlong =
      (input.prevFront.x - sl.cx) * sl.cosA + (input.prevFront.y - sl.cy) * sl.sinA;
    const currAlong = dx * sl.cosA + dy * sl.sinA;
    if (prevAlong > 0 || currAlong <= 0 || currAlong > 48) continue;

    // Lateral lane containment: stay inside controlled approach lane (ignore oncoming lane)
    const currLat = dx * sl.perpX + dy * sl.perpY;
    const halfLateral = sl.stopLineWidth * 0.5 + 12;
    if (Math.abs(currLat) > halfLateral) continue;

    return {
      lightId: sl.lightId,
      violationKey,
      redElapsedMs: Math.round(sig.redElapsedMs),
      speedKmh: Math.round(input.speedKmh),
      stopLineX: sl.cx,
      stopLineY: sl.cy,
    };
  }

  return null;
}

/**
 * Computes progressive fine escalation and driver license point loss
 * for a red-light infraction (anti-endless-fines system without driving bans).
 */
export function computeProgressiveTrafficFine(
  currentOffenseTier: number,
): ProgressiveTrafficFineEval {
  const tierUsed = Math.max(
    0,
    Math.min(MAX_TRAFFIC_OFFENSE_TIER, Math.floor(Number.isFinite(currentOffenseTier) ? currentOffenseTier : 0)),
  );
  const multiplier = TRAFFIC_OFFENSE_MULTIPLIERS[tierUsed] ?? 1.0;
  const fineEur = Math.round(BASE_RED_LIGHT_FINE_EUR * multiplier);
  const nextTier = Math.min(MAX_TRAFFIC_OFFENSE_TIER, tierUsed + 1);

  return {
    tierUsed,
    nextTier,
    multiplier,
    fineEur,
    pointsLost: POINTS_LOST_PER_RED_LIGHT,
  };
}
