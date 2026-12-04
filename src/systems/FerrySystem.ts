/**
 * Pure Ro-Ro Ferry Crossing System for RigMaster.
 *
 * Defines maritime terminals, sea routes, ticket pricing, boarding alignment
 * validation (supporting solo tractors, rigid trucks, single trailers and Bitrems),
 * and disembarkation poses on arrival — with zero Phaser/DOM dependencies so
 * every rule is deterministically unit-testable in Node.
 */

import ferryRoutesData from '../data/ferryRoutes.json';
import { getOffshoreIslandAt } from '../world/WorldGeographyConfig';

export type FerryTerminalId =
  | 'shipyard_north'
  | 'downtown_south'
  | 'atlantic_island'
  | 'arctic_fjord'
  | 'desert_fjord'
  | 'frost_island'
  | 'dunes_island'
  | 'emerald_island'
  | 'south_island';

export interface FerryTerminalSpec {
  id: FerryTerminalId;
  name: string;
  shortName: string;
  subtitle: string;
  regionLabel: string;
  biomeLabel: string;
  color: string;
  colorHex: number;
  isOffshoreIsland?: boolean;
  /** Associated island hub ID when this terminal serves an offshore island. */
  islandHubId?: string;
}

export interface FerryRouteSpec {
  id: string;
  from: FerryTerminalId;
  to: FerryTerminalId;
  name: string;
  distanceNm: number;
  crossingMinutes: number;
  baseFareEur: number;
  scenicNote: string;
}

export interface FerryBerthZone {
  objectId: string;
  terminalId: FerryTerminalId;
  name: string;
  color: string;
  x: number;
  y: number;
  w: number;
  h: number;
  /** World rotation in degrees (local +X = ship bow toward sea, local -X = stern ramp toward shore). */
  angleDeg: number;
  /** Landside GPS approach target (stern-ward of the boarding ramp). */
  approachX?: number;
  approachY?: number;
}

export interface FerryBoardingEvalInput {
  berth: FerryBerthZone;
  truckX: number;
  truckY: number;
  truckAngleRad: number;
  speedKmh: number;
  hasTrailer: boolean;
  trailerX?: number;
  trailerY?: number;
  hasPupTrailer?: boolean;
  pupX?: number;
  pupY?: number;
}

export interface FerryBoardingStatus {
  /** True when the truck is near or inside the ferry boarding deck (within ~260 px of deck). */
  inProximity: boolean;
  /** True when the tractor is physically inside the ship car deck. */
  truckOnDeck: boolean;
  /** True when all coupled trailers (if any) are also inside the car deck. */
  trailerOnDeck: boolean;
  /** True when aligned within ±24° of the ship's deck lane (facing bow or stern). */
  aligned: boolean;
  /** True when stopped cleanly (|speed| <= 6 km/h). */
  stopped: boolean;
  /** True when ready to open/trigger maritime departure. */
  readyToBoard: boolean;
  /** Distance from truck center to deck center (px). */
  distPx: number;
  /** Short Portuguese guidance hint for the HUD prompt. */
  hint: string;
}

export interface FerryDisembarkPose {
  truckX: number;
  truckY: number;
  /** Matter/Truck heading angle in radians (`0` = North, `fwd = (sin a, -cos a)`), pointing OUT the ramp. */
  truckAngleRad: number;
  /** Optional center position for lead trailer straight behind the tractor inside the car deck. */
  trailerX: number;
  trailerY: number;
  /** Optional center position for pup trailer straight behind the lead trailer inside the car deck. */
  pupX: number;
  pupY: number;
}

export interface FerryRouteOption {
  route: FerryRouteSpec;
  destination: FerryTerminalSpec;
  destBerth: FerryBerthZone;
  fareEur: number;
  canAfford: boolean;
  isSandbox: boolean;
}

export const FERRY_TERMINAL_CATALOG: Record<FerryTerminalId, FerryTerminalSpec> = {
  shipyard_north: {
    id: 'shipyard_north',
    name: 'Terminal Ferry — Estaleiro Norte',
    shortName: 'Estaleiro Norte',
    subtitle: 'Cais Ro-Ro Costa Norte · Ligação Ilha Glacial, Atlântica, Esmeralda e Ártico',
    regionLabel: 'Estaleiro Logístico',
    biomeLabel: 'Costa Temperada',
    color: '#06b6d4',
    colorHex: 0x06b6d4,
  },
  downtown_south: {
    id: 'downtown_south',
    name: 'Terminal Ferry — Downtown Sul (Battery)',
    shortName: 'Downtown Sul',
    subtitle: 'Cais Ro-Ro Sul · Ligação Ilha Sul, Atlântica, Saara, Esmeralda e Deserto',
    regionLabel: 'Downtown Sul',
    biomeLabel: 'Baía Metropolitana',
    color: '#38bdf8',
    colorHex: 0x38bdf8,
  },
  atlantic_island: {
    id: 'atlantic_island',
    name: 'Terminal Ferry — Ilha Atlântica',
    shortName: 'Ilha Atlântica',
    subtitle: 'Ilha do Farol · Acesso exclusivo por via marítima',
    regionLabel: 'Ilha Atlântica',
    biomeLabel: 'Ilha Oceânica',
    color: '#10b981',
    colorHex: 0x10b981,
    isOffshoreIsland: true,
    islandHubId: 'island_atlantic',
  },
  arctic_fjord: {
    id: 'arctic_fjord',
    name: 'Terminal Ferry — Fiorde Ártico',
    shortName: 'Fiorde Ártico',
    subtitle: 'Margem Norte do Fiorde Leste · Ligação Ilha Glacial e Deserto',
    regionLabel: 'Base Ártica',
    biomeLabel: 'Ártico / Neve',
    color: '#60a5fa',
    colorHex: 0x60a5fa,
  },
  desert_fjord: {
    id: 'desert_fjord',
    name: 'Terminal Ferry — Fiorde do Deserto',
    shortName: 'Fiorde Deserto',
    subtitle: 'Margem Sul do Fiorde Leste · Ligação Ilha do Saara e Ártico',
    regionLabel: 'Oásis do Deserto',
    biomeLabel: 'Deserto Dourado',
    color: '#f59e0b',
    colorHex: 0xf59e0b,
  },
  frost_island: {
    id: 'frost_island',
    name: 'Terminal Ferry — Ilha Glacial',
    shortName: 'Ilha Glacial',
    subtitle: 'Porto Polar do Norte · Neve, Lago Gelado e Estação Ártica Insular',
    regionLabel: 'Ilha Glacial',
    biomeLabel: 'Ilha de Neve & Gelo',
    color: '#7dd3fc',
    colorHex: 0x7dd3fc,
    isOffshoreIsland: true,
    islandHubId: 'island_frost',
  },
  dunes_island: {
    id: 'dunes_island',
    name: 'Terminal Ferry — Ilha do Saara',
    shortName: 'Ilha do Saara',
    subtitle: 'Porto das Dunas Douradas · Deserto, Cânion Vermelho e Oásis Insular',
    regionLabel: 'Ilha do Saara',
    biomeLabel: 'Ilha de Deserto',
    color: '#fbbf24',
    colorHex: 0xfbbf24,
    isOffshoreIsland: true,
    islandHubId: 'island_dunes',
  },
  emerald_island: {
    id: 'emerald_island',
    name: 'Terminal Ferry — Ilha Esmeralda',
    shortName: 'Ilha Esmeralda',
    subtitle: 'Porto Florestal Oeste · Serras Verdes, Madeireiros e Parque Eólico',
    regionLabel: 'Ilha Esmeralda',
    biomeLabel: 'Ilha Florestal & Serra',
    color: '#34d399',
    colorHex: 0x34d399,
    isOffshoreIsland: true,
    islandHubId: 'island_emerald',
  },
  south_island: {
    id: 'south_island',
    name: 'Terminal Ferry — Ilha Sul',
    shortName: 'Ilha Sul',
    subtitle: 'Grande Porto do Arquipélago Sul · Indústria, Cidade e Vale Agrícola',
    regionLabel: 'Ilha Sul',
    biomeLabel: 'Ilha Industrial & Urbana',
    color: '#a78bfa',
    colorHex: 0xa78bfa,
    isOffshoreIsland: true,
    islandHubId: 'island_south',
  },
};

export const FERRY_TERMINAL_IDS: readonly FerryTerminalId[] = [
  'shipyard_north',
  'downtown_south',
  'atlantic_island',
  'arctic_fjord',
  'desert_fjord',
  'frost_island',
  'dunes_island',
  'emerald_island',
  'south_island',
];

/** Canonical center-to-center spacing (px) between lead and pup trailers in a Bitrem rig. */
export const BITREM_PUP_OFFSET_PX = 112;

/**
 * Validates that every endpoint in a ferry route list exists in `FERRY_TERMINAL_CATALOG`
 * so typos or missing terminal definitions fail loudly instead of being silently ignored.
 */
export function validateFerryRoutes(routes: readonly FerryRouteSpec[]): void {
  for (const r of routes) {
    if (!(r.from in FERRY_TERMINAL_CATALOG)) {
      throw new Error(`[FerrySystem] Route "${r.id}" references unknown terminal "${String(r.from)}".`);
    }
    if (!(r.to in FERRY_TERMINAL_CATALOG)) {
      throw new Error(`[FerrySystem] Route "${r.id}" references unknown terminal "${String(r.to)}".`);
    }
  }
}

export const FERRY_ROUTES: readonly FerryRouteSpec[] = ferryRoutesData as FerryRouteSpec[];
validateFerryRoutes(FERRY_ROUTES);

/**
 * Named Ro-Ro ferry boarding geometry ratios, alignment/speed thresholds,
 * deck-length fare surcharges, and disembarkation offsets.
 */
export const FERRY_BOARDING_CONFIG = {
  /** Career-mode EUR surcharges for coupled trailers occupying extra car-deck length. */
  fareSurchargesEur: {
    leadTrailer: 65,
    pupTrailer: 55,
  },
  /** Distance (px) stern-ward (-X local) from berth center to the landside GPS staging apron. */
  approachOffsetPx: 460,
  /** Tractor usable car-deck bounds as fractions of berth width/height (+X bow, -X stern ramp). */
  truckDeckBounds: {
    minXRatio: -0.48,
    maxXRatio: 0.36,
    maxAbsYRatio: 0.36,
  },
  /** Proximity detection envelope covering the ramp throat through the car deck. */
  proximityBounds: {
    minXRatio: -0.78,
    maxXRatio: 0.45,
    maxAbsYRatio: 0.68,
  },
  /** Lead trailer car-deck bounds (allows slight overhang over the stern ramp joint). */
  leadTrailerDeckBounds: {
    minXRatio: -0.56,
    maxXRatio: 0.38,
    maxAbsYRatio: 0.40,
  },
  /** Bitrem pup trailer car-deck bounds. */
  pupTrailerDeckBounds: {
    minXRatio: -0.62,
    maxXRatio: 0.38,
    maxAbsYRatio: 0.42,
  },
  /** Maximum angular deviation from the berth centerline (degrees, nose-in or tail-in). */
  maxAlignmentDeviationDeg: 24,
  /** Maximum tractor speed (km/h) considered safely stopped on the car deck. */
  maxBoardingSpeedKmh: 6,
  /** Default disembarkation pose parameters (tractor faces stern ramp `-X` to drive straight off). */
  disembark: {
    defaultLeadSpacingPx: 138,
    defaultPupSpacingPx: BITREM_PUP_OFFSET_PX,
    soloTruckLocalXRatio: -0.08,
    trailerTruckLocalXRatio: -0.24,
    pupTruckLocalXRatio: -0.34,
  },
} as const;

/** Computes the landside GPS approach coordinates stern-ward of a ferry berth. */
export function computeFerryApproachCoords(
  berth: Pick<FerryBerthZone, 'x' | 'y' | 'angleDeg'>,
): { x: number; y: number } {
  const rad = (berth.angleDeg * Math.PI) / 180;
  const dist = FERRY_BOARDING_CONFIG.approachOffsetPx;
  return {
    x: Math.round(berth.x - Math.cos(rad) * dist),
    y: Math.round(berth.y - Math.sin(rad) * dist),
  };
}

export type WorldLandmassId =
  | 'mainland'
  | 'atlantic_island'
  | 'frost_island'
  | 'dunes_island'
  | 'emerald_island'
  | 'south_island';

/** Classifies any world coordinate (x, y) into its disconnected landmass for Ferry-aware GPS routing. */
export function getLandmassIdAt(x: number, y: number): WorldLandmassId {
  return getOffshoreIslandAt(x, y)?.id ?? 'mainland';
}

export function getTerminalLandmass(terminalId: FerryTerminalId): WorldLandmassId {
  switch (terminalId) {
    case 'atlantic_island':
    case 'frost_island':
    case 'dunes_island':
    case 'emerald_island':
    case 'south_island':
      return terminalId;
    default:
      return 'mainland';
  }
}

export function isFerryTerminalId(value: unknown): value is FerryTerminalId {
  return typeof value === 'string' && value in FERRY_TERMINAL_CATALOG;
}

/**
 * Calculates the maritime crossing fare in EUR.
 * Free in Sandbox; in Career includes a realistic trailer/bitrem deck-length surcharge.
 */
export function computeFerryFareEur(
  route: Pick<FerryRouteSpec, 'baseFareEur'>,
  hasTrailer: boolean,
  hasPupTrailer: boolean,
  isSandbox: boolean,
): number {
  if (isSandbox) return 0;
  let fare = route.baseFareEur;
  if (hasTrailer) fare += FERRY_BOARDING_CONFIG.fareSurchargesEur.leadTrailer;
  if (hasPupTrailer) fare += FERRY_BOARDING_CONFIG.fareSurchargesEur.pupTrailer;
  return Math.round(fare);
}

/**
 * Returns all bidirectional routes departing from `originId` that have an active
 * destination berth in the current world.
 */
export function getRoutesFromTerminal(
  originId: FerryTerminalId,
  berths: readonly FerryBerthZone[],
  options: {
    hasTrailer: boolean;
    hasPupTrailer: boolean;
    moneyEur: number;
    isSandbox: boolean;
  },
): FerryRouteOption[] {
  const berthById = new Map<FerryTerminalId, FerryBerthZone>();
  for (const b of berths) {
    if (!berthById.has(b.terminalId)) {
      berthById.set(b.terminalId, b);
    }
  }

  const out: FerryRouteOption[] = [];
  for (const r of FERRY_ROUTES) {
    let destId: FerryTerminalId | null = null;
    if (r.from === originId) destId = r.to;
    else if (r.to === originId) destId = r.from;
    if (!destId) continue;

    const destBerth = berthById.get(destId);
    const destination = FERRY_TERMINAL_CATALOG[destId];
    if (!destBerth || !destination) continue;

    const fareEur = computeFerryFareEur(
      r,
      options.hasTrailer,
      options.hasPupTrailer,
      options.isSandbox,
    );
    out.push({
      route: r,
      destination,
      destBerth,
      fareEur,
      canAfford: options.isSandbox || options.moneyEur >= fareEur,
      isSandbox: options.isSandbox,
    });
  }
  return out;
}

/** Projects a world point into a berth's local coordinate frame (+X bow, -X stern ramp). */
export function worldToBerthLocal(
  wx: number,
  wy: number,
  berth: Pick<FerryBerthZone, 'x' | 'y' | 'angleDeg'>,
): { lx: number; ly: number } {
  const rad = (berth.angleDeg * Math.PI) / 180;
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  const dx = wx - berth.x;
  const dy = wy - berth.y;
  return {
    lx: dx * c + dy * s,
    ly: -dx * s + dy * c,
  };
}

/**
 * Evaluates whether the player's truck (and any coupled trailer / bitrem) is
 * properly parked inside a Ro-Ro ferry car deck and ready to sail.
 */
export function evaluateFerryBoarding(input: FerryBoardingEvalInput): FerryBoardingStatus {
  const { berth } = input;
  const localTruck = worldToBerthLocal(input.truckX, input.truckY, berth);
  const distPx = Math.hypot(localTruck.lx, localTruck.ly);
  const { truckDeckBounds, proximityBounds, leadTrailerDeckBounds, pupTrailerDeckBounds } =
    FERRY_BOARDING_CONFIG;

  // Car deck interior usable bounds (bow tapers beyond +maxXRatio*w; stern ramp opens at -0.50*w)
  const minDeckX = berth.w * truckDeckBounds.minXRatio;
  const maxDeckX = berth.w * truckDeckBounds.maxXRatio;
  const maxDeckY = berth.h * truckDeckBounds.maxAbsYRatio;

  // Proximity envelope covers the ramp throat through the deck
  const inProximity =
    localTruck.lx >= berth.w * proximityBounds.minXRatio &&
    localTruck.lx <= berth.w * proximityBounds.maxXRatio &&
    Math.abs(localTruck.ly) <= berth.h * proximityBounds.maxAbsYRatio;

  const truckOnDeck =
    localTruck.lx >= minDeckX &&
    localTruck.lx <= maxDeckX &&
    Math.abs(localTruck.ly) <= maxDeckY;

  let trailerOnDeck = true;
  if (input.hasTrailer && input.trailerX !== undefined && input.trailerY !== undefined) {
    const lt = worldToBerthLocal(input.trailerX, input.trailerY, berth);
    // Allow slight overhang over the stern ramp joint for long Bitrems/wind blades
    const trailerMinX = berth.w * leadTrailerDeckBounds.minXRatio;
    const trailerMaxX = berth.w * leadTrailerDeckBounds.maxXRatio;
    const trailerMaxY = berth.h * leadTrailerDeckBounds.maxAbsYRatio;
    trailerOnDeck =
      lt.lx >= trailerMinX &&
      lt.lx <= trailerMaxX &&
      Math.abs(lt.ly) <= trailerMaxY;
  }
  if (
    trailerOnDeck &&
    input.hasPupTrailer &&
    input.pupX !== undefined &&
    input.pupY !== undefined
  ) {
    const lp = worldToBerthLocal(input.pupX, input.pupY, berth);
    trailerOnDeck =
      lp.lx >= berth.w * pupTrailerDeckBounds.minXRatio &&
      lp.lx <= berth.w * pupTrailerDeckBounds.maxXRatio &&
      Math.abs(lp.ly) <= berth.h * pupTrailerDeckBounds.maxAbsYRatio;
  }

  // Truck forward vector: (sin(a), -cos(a)); berth +X vector: (cos(rad), sin(rad))
  const berthRad = (berth.angleDeg * Math.PI) / 180;
  const fwdX = Math.sin(input.truckAngleRad);
  const fwdY = -Math.cos(input.truckAngleRad);
  const dotBow = fwdX * Math.cos(berthRad) + fwdY * Math.sin(berthRad);
  // Accept both nose-in (drove forward onto deck) and tail-in (reversed onto deck) within ±maxAlignmentDeviationDeg
  const aligned =
    Math.abs(dotBow) >= Math.cos((FERRY_BOARDING_CONFIG.maxAlignmentDeviationDeg * Math.PI) / 180);

  const stopped = Math.abs(input.speedKmh) <= FERRY_BOARDING_CONFIG.maxBoardingSpeedKmh;
  const readyToBoard = truckOnDeck && trailerOnDeck && aligned && stopped;

  let hint = 'Avance pela rampa para estacionar no convés do ferry';
  if (!truckOnDeck) {
    hint = 'Conduza o camião para dentro do convés do ferry';
  } else if (!trailerOnDeck) {
    hint = 'Avance mais um pouco até colocar todo o atrelado dentro do barco';
  } else if (!aligned) {
    hint = 'Alinhe o camião com a via central do convés';
  } else if (!stopped) {
    hint = 'Pare totalmente o camião no convés para embarcar';
  } else {
    hint = 'Conjunto pronto a bordo — escolha o destino da travessia';
  }

  return {
    inProximity,
    truckOnDeck,
    trailerOnDeck,
    aligned,
    stopped,
    readyToBoard,
    distPx,
    hint,
  };
}

/**
 * Computes the exact disembarkation pose inside the destination ferry's car deck:
 * the tractor faces straight OUT toward the stern ramp (`-X` local) so the player
 * simply accelerates forward off the ship, with any coupled trailer & pup lined up
 * straight behind the tractor inside the deck.
 */
export function computeFerryDisembarkPose(
  destBerth: Pick<FerryBerthZone, 'x' | 'y' | 'w' | 'angleDeg'>,
  options?: {
    hasTrailer?: boolean;
    hasPupTrailer?: boolean;
    leadSpacingPx?: number;
    pupSpacingPx?: number;
  },
): FerryDisembarkPose {
  const rad = (destBerth.angleDeg * Math.PI) / 180;
  const bowX = Math.cos(rad);
  const bowY = Math.sin(rad);
  // Exit direction is stern-ward (-bow) so driving forward leaves the ferry directly onto the shore ramp
  const exitX = -bowX;
  const exitY = -bowY;
  const truckAngleRad = Math.atan2(exitX, -exitY);

  const { disembark } = FERRY_BOARDING_CONFIG;
  const hasTrailer = Boolean(options?.hasTrailer);
  const hasPupTrailer = Boolean(options?.hasPupTrailer);
  const leadSpacing = options?.leadSpacingPx ?? disembark.defaultLeadSpacingPx;
  const pupSpacing = options?.pupSpacingPx ?? disembark.defaultPupSpacingPx;

  // Position tractor closer to the stern ramp when hauling a trailer/bitrem so the entire rig fits inside the deck
  const truckLocalX = hasPupTrailer
    ? destBerth.w * disembark.pupTruckLocalXRatio
    : hasTrailer
      ? destBerth.w * disembark.trailerTruckLocalXRatio
      : destBerth.w * disembark.soloTruckLocalXRatio;

  const truckX = destBerth.x + bowX * truckLocalX;
  const truckY = destBerth.y + bowY * truckLocalX;

  // Trailers sit behind the tractor (i.e. further toward +X bow)
  const trailerX = truckX + bowX * leadSpacing;
  const trailerY = truckY + bowY * leadSpacing;
  const pupX = trailerX + bowX * pupSpacing;
  const pupY = trailerY + bowY * pupSpacing;

  return {
    truckX,
    truckY,
    truckAngleRad,
    trailerX,
    trailerY,
    pupX,
    pupY,
  };
}

/** Formats crossing duration in minutes as a clean Portuguese string (e.g. `1h 35m` or `35 min`). */
export function formatCrossingDuration(minutes: number): string {
  const m = Math.max(1, Math.round(minutes));
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  const rem = m % 60;
  return rem === 0 ? `${h}h` : `${h}h ${rem < 10 ? '0' : ''}${rem}m`;
}
