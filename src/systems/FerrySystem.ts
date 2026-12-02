/**
 * Pure Ro-Ro Ferry Crossing System for RigMaster.
 *
 * Defines maritime terminals, sea routes, ticket pricing, boarding alignment
 * validation (supporting solo tractors, rigid trucks, single trailers and Bitrems),
 * and disembarkation poses on arrival — with zero Phaser/DOM dependencies so
 * every rule is deterministically unit-testable in Node.
 */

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

export const FERRY_ROUTES: readonly FerryRouteSpec[] = [
  // Mainland <-> Ilha Atlântica
  {
    id: 'downtown_atlantic',
    from: 'downtown_south',
    to: 'atlantic_island',
    name: 'Travessia da Baía — Ilha Atlântica',
    distanceNm: 22,
    crossingMinutes: 55,
    baseFareEur: 110,
    scenicNote: 'Acesso marítimo direto à Ilha Atlântica e ao Farol do Cabo.',
  },
  {
    id: 'shipyard_atlantic',
    from: 'shipyard_north',
    to: 'atlantic_island',
    name: 'Linha Atlântica Oeste',
    distanceNm: 46,
    crossingMinutes: 105,
    baseFareEur: 210,
    scenicNote: 'Ligação costeira direta entre o Estaleiro Norte e a Ilha Atlântica.',
  },
  // Mainland <-> Ilha Glacial (Snow Mega-Island)
  {
    id: 'shipyard_frost',
    from: 'shipyard_north',
    to: 'frost_island',
    name: 'Linha Polar Norte — Ilha Glacial',
    distanceNm: 28,
    crossingMinutes: 65,
    baseFareEur: 135,
    scenicNote: 'Travessia direta pelo Mar do Norte até ao grande porto polar da Ilha Glacial.',
  },
  {
    id: 'arctic_frost',
    from: 'arctic_fjord',
    to: 'frost_island',
    name: 'Expresso Ártico — Ilha Glacial',
    distanceNm: 38,
    crossingMinutes: 85,
    baseFareEur: 175,
    scenicNote: 'Ligação polar entre a Base Ártica e as estradas geladas da Ilha Glacial.',
  },
  // Mainland <-> Ilha do Saara (Desert Mega-Island)
  {
    id: 'desert_dunes',
    from: 'desert_fjord',
    to: 'dunes_island',
    name: 'Linha Dourada — Ilha do Saara',
    distanceNm: 34,
    crossingMinutes: 75,
    baseFareEur: 160,
    scenicNote: 'Travessia oceânica até às dunas, cânions e oásis da Ilha do Saara.',
  },
  {
    id: 'downtown_dunes',
    from: 'downtown_south',
    to: 'dunes_island',
    name: 'Expresso Sul — Ilha do Saara',
    distanceNm: 45,
    crossingMinutes: 100,
    baseFareEur: 205,
    scenicNote: 'Rota direta de longo curso entre Downtown Sul e a Ilha do Saara.',
  },
  // Mainland <-> Ilha Esmeralda (Forest/Highlands Mega-Island)
  {
    id: 'shipyard_emerald',
    from: 'shipyard_north',
    to: 'emerald_island',
    name: 'Linha Atlântico Noroeste — Ilha Esmeralda',
    distanceNm: 44,
    crossingMinutes: 95,
    baseFareEur: 195,
    scenicNote: 'Acesso marítimo às serras verdes e serrarias da Ilha Esmeralda.',
  },
  {
    id: 'downtown_emerald',
    from: 'downtown_south',
    to: 'emerald_island',
    name: 'Linha Oceano Oeste — Ilha Esmeralda',
    distanceNm: 42,
    crossingMinutes: 90,
    baseFareEur: 185,
    scenicNote: 'Travessia direta de Downtown Sul até ao porto da Ilha Esmeralda.',
  },
  // Mainland <-> Ilha Sul (Industrial/Urban Mega-Island)
  {
    id: 'downtown_south_island',
    from: 'downtown_south',
    to: 'south_island',
    name: 'Shuttle Sul — Grande Ilha Sul',
    distanceNm: 18,
    crossingMinutes: 45,
    baseFareEur: 95,
    scenicNote: 'Travessia frequente para o porto industrial e vale agrícola da Ilha Sul.',
  },
  // Mainland coastal express routes
  {
    id: 'shipyard_arctic',
    from: 'shipyard_north',
    to: 'arctic_fjord',
    name: 'Expresso Marítimo do Norte',
    distanceNm: 42,
    crossingMinutes: 95,
    baseFareEur: 195,
    scenicNote: 'Atalho marítimo rápido evitando a longa estrada de montanha até ao Ártico.',
  },
  {
    id: 'downtown_desert',
    from: 'downtown_south',
    to: 'desert_fjord',
    name: 'Linha Costa Sul — Deserto',
    distanceNm: 48,
    crossingMinutes: 110,
    baseFareEur: 225,
    scenicNote: 'Ligação rápida pelo oceano sul diretamente para o Fiorde do Deserto.',
  },
  {
    id: 'arctic_desert_fjord',
    from: 'arctic_fjord',
    to: 'desert_fjord',
    name: 'Shuttle do Fiorde Leste',
    distanceNm: 14,
    crossingMinutes: 35,
    baseFareEur: 85,
    scenicNote: 'Travessia curta sobre o Fiorde Leste ligando o Ártico ao Deserto.',
  },
  // Inter-island maritime connections (direct island-hopping across the Archipelago!)
  {
    id: 'atlantic_emerald',
    from: 'atlantic_island',
    to: 'emerald_island',
    name: 'Rota Insular Oeste (Atlântica ↔ Esmeralda)',
    distanceNm: 28,
    crossingMinutes: 65,
    baseFareEur: 130,
    scenicNote: 'Ligação direta entre a Ilha Atlântica e a Ilha Esmeralda.',
  },
  {
    id: 'atlantic_south_island',
    from: 'atlantic_island',
    to: 'south_island',
    name: 'Rota Insular Sul (Atlântica ↔ Ilha Sul)',
    distanceNm: 32,
    crossingMinutes: 75,
    baseFareEur: 145,
    scenicNote: 'Travessia inter-ilhas ligando a Ilha Atlântica ao grande porto da Ilha Sul.',
  },
  {
    id: 'south_island_dunes',
    from: 'south_island',
    to: 'dunes_island',
    name: 'Corredor Marítimo Austral (Ilha Sul ↔ Saara)',
    distanceNm: 44,
    crossingMinutes: 95,
    baseFareEur: 195,
    scenicNote: 'Rota oceânica sul entre o polo industrial da Ilha Sul e a Ilha do Saara.',
  },
  {
    id: 'emerald_frost',
    from: 'emerald_island',
    to: 'frost_island',
    name: 'Travessia Polar Oeste (Esmeralda ↔ Glacial)',
    distanceNm: 54,
    crossingMinutes: 120,
    baseFareEur: 240,
    scenicNote: 'Grande travessia marítima norte entre a Ilha Esmeralda e a Ilha Glacial.',
  },
];

export type WorldLandmassId =
  | 'mainland'
  | 'atlantic_island'
  | 'frost_island'
  | 'dunes_island'
  | 'emerald_island'
  | 'south_island';

/** Classifies any world coordinate (x, y) into its disconnected landmass for Ferry-aware GPS routing. */
export function getLandmassIdAt(x: number, y: number): WorldLandmassId {
  if (y < -6600 && x > 3600 && x < 14800) return 'frost_island';
  if (y > 17400 && x > 17600) return 'dunes_island';
  if (y > 20200 && x > 1000 && x < 13000) return 'south_island';
  if (x < -5600 && y > 400 && y < 9400) return 'emerald_island';
  if (x < 900 && x > -5200 && y > 11200 && y < 17600) return 'atlantic_island';
  return 'mainland';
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
  if (hasTrailer) fare += 65;
  if (hasPupTrailer) fare += 55;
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

  // Car deck interior usable bounds (bow tapers beyond +0.36*w; stern ramp opens at -0.50*w)
  const minDeckX = -berth.w * 0.48;
  const maxDeckX = berth.w * 0.36;
  const maxDeckY = berth.h * 0.36;

  // Proximity envelope covers the ramp throat (-0.75*w) through the deck
  const inProximity =
    localTruck.lx >= -berth.w * 0.78 &&
    localTruck.lx <= berth.w * 0.45 &&
    Math.abs(localTruck.ly) <= berth.h * 0.68;

  const truckOnDeck =
    localTruck.lx >= minDeckX &&
    localTruck.lx <= maxDeckX &&
    Math.abs(localTruck.ly) <= maxDeckY;

  let trailerOnDeck = true;
  if (input.hasTrailer && input.trailerX !== undefined && input.trailerY !== undefined) {
    const lt = worldToBerthLocal(input.trailerX, input.trailerY, berth);
    // Allow slight overhang over the stern ramp joint for long Bitrems/wind blades
    const trailerMinX = -berth.w * 0.56;
    const trailerMaxX = berth.w * 0.38;
    const trailerMaxY = berth.h * 0.40;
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
      lp.lx >= -berth.w * 0.62 &&
      lp.lx <= berth.w * 0.38 &&
      Math.abs(lp.ly) <= berth.h * 0.42;
  }

  // Truck forward vector: (sin(a), -cos(a)); berth +X vector: (cos(rad), sin(rad))
  const berthRad = (berth.angleDeg * Math.PI) / 180;
  const fwdX = Math.sin(input.truckAngleRad);
  const fwdY = -Math.cos(input.truckAngleRad);
  const dotBow = fwdX * Math.cos(berthRad) + fwdY * Math.sin(berthRad);
  // Accept both nose-in (drove forward onto deck) and tail-in (reversed onto deck) within ±24°
  const aligned = Math.abs(dotBow) >= Math.cos((24 * Math.PI) / 180);

  const stopped = Math.abs(input.speedKmh) <= 6;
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

  const hasTrailer = Boolean(options?.hasTrailer);
  const hasPupTrailer = Boolean(options?.hasPupTrailer);
  const leadSpacing = options?.leadSpacingPx ?? 138;
  const pupSpacing = options?.pupSpacingPx ?? 162;

  // Position tractor closer to the stern ramp when hauling a trailer/bitrem so the entire rig fits inside the deck
  const truckLocalX = hasPupTrailer
    ? -destBerth.w * 0.34
    : hasTrailer
      ? -destBerth.w * 0.24
      : -destBerth.w * 0.08;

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
