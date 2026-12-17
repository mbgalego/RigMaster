import Phaser from 'phaser';
import { WorldTerrain } from './WorldTerrain';
import { WorldObjects } from './WorldObjects';
import { RoadNetwork, RoadData } from '../systems/RoadNetwork';
import { GarageSystem } from '../systems/GarageSystem';
import { MissionSystem } from '../systems/MissionSystem';
import { BaseSystem } from '../systems/BaseSystem';
import { ReputationSystem } from '../systems/ReputationSystem';
import {
  DEFAULT_BASE_GATE_ANCHOR,
  PLAYER_BASE_OBJECT_ID,
  buildPlayerBaseCompoundSpec,
  computeBaseCenterFromGateAnchor,
  extractGateAnchorFromBaseObject,
} from './BaseLayout';
import { DEFAULT_WORLD_LAND_PATCHES } from './worldOverviewMath';
// The authored world, versioned as data (edited in-game, exported, committed).
import worldData from './rigworld.json';

/**
 * The single, bounded world — a giant island. One terrain (procedural,
 * seeded), one vector road network, one prefab object layer. No tiles.
 *
 * The world content (roads + objects + spawn) is authored as data in
 * `rigworld.json` — edited in-game, exported and committed. The
 * procedural seed remains as a dev fallback / reset-to-default tool.
 */
export class World {
  public static readonly WORLD_MIN_X = WorldTerrain.WORLD_MIN_X;
  public static readonly WORLD_MIN_Y = WorldTerrain.WORLD_MIN_Y;
  public static readonly WORLD_W = WorldTerrain.WORLD_W;
  public static readonly WORLD_H = WorldTerrain.WORLD_H;
  public static readonly WORLD_SPAN_W = WorldTerrain.WORLD_SPAN_W;
  public static readonly WORLD_SPAN_H = WorldTerrain.WORLD_SPAN_H;

  public terrain!: WorldTerrain;
  public objects!: WorldObjects;
  public roads!: RoadNetwork;

  public name: string = 'RigWorld';
  public version: number = 0; // bumped on any edit → minimap refresh
  public spawnPoint: { x: number; y: number; angle: number } = { x: 5760, y: 4700, angle: 0 };

  // --- Draft autosave (localStorage) — protege as edições do editor ---
  private static readonly DRAFT_KEY = 'rigmaster_world_draft';
  private static readonly OFFICIAL_VERSION = 22;
  private lastSavedVersion = -1;

  /** Snapshot do mundo no início da sessão de editor (para o botão Cancelar). */
  private sessionSnapshot: string | null = null;
  /** True quando o mundo foi restaurado automaticamente do draft em localStorage. */
  public restoredFromDraft: boolean = false;

  constructor(private scene: Phaser.Scene) {
    this.terrain = new WorldTerrain(scene);
    this.terrain.setLandPatches(DEFAULT_WORLD_LAND_PATCHES.map((p) => ({ ...p })));
    this.terrain.ensureOverview();
    this.objects = new WorldObjects(scene);
    this.roads = RoadNetwork.getInstance();
    this.terrain.setTreeClearanceFn((wx, wy, pad) => {
      // Keep overhead procedural trees clear of all road splines, wide highways, bridges & authored world objects
      if (!this.roads.isPointClearOfRoads(wx, wy, pad + 20)) return false;
      if (this.objects.hasTreeBlockerAt(wx, wy, pad + 12)) return false;
      return true;
    });
    // Se houver rascunho guardado em browser storage, restaura-o automaticamente;
    // caso contrário carrega rigworld.json (ou seed() como fallback).
    if (this.restoreDraft()) {
      this.restoredFromDraft = true;
    } else {
      if (World.hasDraft()) World.clearDraft();
      if (!this.loadData(worldData)) this.seed();
    }
    this.lastSavedVersion = this.version; // baseline: don't autosave the loaded state
  }

  /** Deterministic default island: road grid + hubs + parks + furniture (dev fallback). */
  public seed() {
    this.seedRoads();
    this.objects.seedWorld(this.terrain);
    this.objects.syncRoadMarkingsFromNetwork(this.roads);
    this.syncPlayerBaseFromSystem(false);
    this.terrain.fromPaintJSON([]);
    GarageSystem.getInstance().syncFromWorld(this.objects);
    MissionSystem.getInstance().setCustomMissions([]);
    MissionSystem.getInstance().refreshActiveMissionDock();
    this.terrain.invalidateChunks();
    this.version++;
  }

  public reseed() {
    World.clearDraft();
    if (!this.loadData(worldData)) {
      this.spawnPoint = { x: 5760, y: 4700, angle: 0 };
      this.seed();
    }
    this.restoredFromDraft = false;
    this.lastSavedVersion = this.version; // a reseed is an explicit reset, not a draft
  }

  private seedRoads() {
    const rn = this.roads;
    rn.clear();

    // Arterial grid (replaces the old tile arterials)
    const vCols = [1152, 3456, 5760, 8064, 10368, 12672];
    const hRows = [1024, 3072, 5120, 7168, 9216];
    for (const x of vCols) rn.addRoad('asphalt', [{ x, y: 620, w: 128 }, { x, y: 9620, w: 128 }]);
    for (const y of hRows) rn.addRoad('asphalt', [{ x: 620, y, w: 128 }, { x: 13204, y, w: 128 }]);

    // Urban S-curves (replaces the old wave tiles)
    rn.addRoad('asphalt', [
      { x: 3584, y: 4096, w: 128 }, { x: 4100, y: 4210, w: 128 }, { x: 4620, y: 4020, w: 128 },
      { x: 5120, y: 4200, w: 128 }, { x: 5632, y: 4096, w: 128 },
    ]);
    rn.addRoad('asphalt', [
      { x: 4608, y: 3200, w: 128 }, { x: 4712, y: 3660, w: 128 }, { x: 4510, y: 4120, w: 128 },
      { x: 4608, y: 4640, w: 128 },
    ]);

    // Rural demo route (asphalt wide → degraded dirt)
    rn.addRoad('asphalt', [
      { x: 5824, y: 4160, w: 150 }, { x: 5700, y: 4700, w: 140 }, { x: 5960, y: 5320, w: 130 },
      { x: 5480, y: 5920, w: 120 }, { x: 5080, y: 6420, w: 110 }, { x: 5340, y: 7010, w: 100 },
      { x: 4940, y: 7600, w: 96 },
    ]);
    rn.addRoad('dirt', [
      { x: 4940, y: 7600, w: 92 }, { x: 5420, y: 8120, w: 84 }, { x: 5820, y: 8520, w: 72 },
      { x: 6330, y: 8680, w: 64 }, { x: 6840, y: 9010, w: 56 },
    ]);

    // Viadutos (Piso 1) sobre vias arteriais
    rn.addRoad('asphalt', [
      { x: 5760, y: 2048, w: 128 }, { x: 8064, y: 2048, w: 128 }, { x: 10368, y: 2048, w: 128 },
    ], false, false, 1);
    rn.addRoad('asphalt', [
      { x: 8064, y: 8220, w: 128 }, { x: 10368, y: 8220, w: 128 }, { x: 12672, y: 8220, w: 128 },
    ], false, false, 1);
  }

  public get dockZones() { return this.objects.dockZones; }
  public get repairBays() { return this.objects.repairBays; }
  public get drivingSchoolZones() { return this.objects.drivingSchoolZones; }
  public get hubDispatchZones() { return this.objects.hubDispatchZones; }
  public get dealershipZones() { return this.objects.dealershipZones; }
  public get ferryBerths() { return this.objects.ferryBerths; }
  public get parkingPads() { return this.objects.parkingPads; }

  public update(delta: number) {
    this.objects.update(delta);
    // Nota: o draft só é gravado no final da sessão de editor (veja
    // World.endEditorSession), nunca aqui a cada 2s.
  }

  // ======================================================================
  // EDITOR SESSION (undo / cancel / auto-save on exit)
  // ======================================================================

  /** Grava um snapshot do mundo atual como ponto de partida da sessão de editor. */
  public beginEditorSession(): void {
    this.sessionSnapshot = this.exportJSON(false);
    // A versão de referência para o save final passa a ser a de entrada,
    // para sabermos se houve alterações na sessão.
    this.lastSavedVersion = this.version;
  }

  /**
   * Termina a sessão de editor.
   * @param commit — true: grava as alterações (auto-save ao sair);
   *                 false: cancela tudo e restaura o snapshot de entrada.
   */
  public endEditorSession(commit: boolean): void {
    if (commit) {
      // Só grava draft quando o utilizador efetivamente alterou o mapa na sessão,
      // evitando fixar snapshots obsoletos só por abrir/fechar o Editor.
      if (this.version !== this.lastSavedVersion) {
        this.saveDraft();
        this.terrain.invalidateChunks();
      }
    } else if (this.sessionSnapshot) {
      this.importJSON(this.sessionSnapshot);
      this.sessionSnapshot = null;
      return;
    }
    this.sessionSnapshot = null;
  }

  /** Grava imediatamente o estado atual para o slot de draft (localStorage). */
  public saveDraft(): void {
    try {
      localStorage.setItem(World.DRAFT_KEY, this.exportJSON());
      this.lastSavedVersion = this.version;
    } catch { /* storage unavailable/full — best-effort only */ }
  }

  /** True quando há um draft de editor à espera em localStorage. */
  public static hasDraft(): boolean {
    try { return !!localStorage.getItem(World.DRAFT_KEY); } catch { return false; }
  }

  /** Remove o draft slot sem tocar no mundo em execução. */
  public static clearDraft() {
    try { localStorage.removeItem(World.DRAFT_KEY); } catch { /* noop */ }
  }

  /**
   * Carrega o draft guardado em localStorage (IDs preservados).
   * Se o draft for anterior à expansão Noroeste (Serra dos Ventos — version < 4
   * ou sem estradas/objetos no quadrante NW), funde automaticamente as estradas,
   * hub, posto de combustível, serraria e torres eólicas oficiais da Serra sem
   * perder edições que o jogador tenha feito na ilha principal.
   */
  public restoreDraft(): boolean {
    type RawDraftPoint = { x?: unknown; y?: unknown };
    type RawDraftRoad = { id?: unknown; points?: RawDraftPoint[] };
    type RawDraftObject = {
      id?: unknown;
      type?: unknown;
      variant?: unknown;
      x?: unknown;
      y?: unknown;
      w?: unknown;
      h?: unknown;
      angle?: unknown;
      params?: { hubId?: unknown } & Record<string, unknown>;
    };
    type RawDraftPayload = {
      version?: unknown;
      worldMinX?: unknown;
      worldMinY?: unknown;
      roads?: RawDraftRoad[];
      objects?: RawDraftObject[];
      [key: string]: unknown;
    };

    try {
      const raw = localStorage.getItem(World.DRAFT_KEY);
      if (!raw) return false;
      const parsedUnknown: unknown = JSON.parse(raw);
      if (!parsedUnknown || typeof parsedUnknown !== 'object') return false;
      const parsed = parsedUnknown as RawDraftPayload;

      const roads: RawDraftRoad[] = Array.isArray(parsed.roads) ? parsed.roads : [];
      const objects: RawDraftObject[] = Array.isArray(parsed.objects) ? parsed.objects : [];
      const hasNwRoads = roads.some(
        (r) =>
          Array.isArray(r?.points) &&
          r.points.some((p) => Number(p?.x) < -500 && Number(p?.y) < -500),
      );
      const hasNwObjects = objects.some(
        (o) => Number(o?.x) < -500 && Number(o?.y) < -500,
      );
      const hasEastBiomeRoads = roads.some(
        (r) =>
          Array.isArray(r?.points) &&
          r.points.some((p) => Number(p?.x) > 15000),
      );
      const hasEastBiomeObjects = objects.some(
        (o) => Number(o?.x) > 15000,
      );
      const ferryBerthCount = objects.filter((o) => o?.type === 'ferry_berth').length;
      const hasAllFerryBerths = ferryBerthCount >= 9;
      const hasIslandRoads = roads.some(
        (r) => typeof r?.id === 'string' && r.id.startsWith('rd_island_'),
      );
      const hasMegaIslandRoads =
        roads.some((r) => typeof r?.id === 'string' && r.id.startsWith('rd_isl_frost_')) &&
        roads.some((r) => typeof r?.id === 'string' && r.id.startsWith('rd_isl_dunes_')) &&
        roads.some((r) => typeof r?.id === 'string' && r.id.startsWith('rd_isl_emerald_')) &&
        roads.some((r) => typeof r?.id === 'string' && r.id.startsWith('rd_isl_south_'));

      let migrated = false;
      const draftVer = Number(parsed.version) || 0;
      const hasQuarryContinental =
        roads.some((r) => r?.id === 'rd_cont_mato_west') &&
        objects.some((o) => o?.id === 'wo_quarry_sign');
      const hasEastIrregular =
        roads.some((r) => r?.id === 'rd_east_bridge_north') &&
        objects.some((o) => o?.id === 'wo_chemical_sign') &&
        objects.some((o) => o?.id === 'wo_oilfield_sign') &&
        objects.some((o) => o?.id === 'wo_town_ponte_dock');
      const hasNorthCordilheira =
        roads.some((r) => r?.id === 'rd_north_serpentine_ascent') &&
        objects.some((o) => o?.id === 'wo_cordilheira_sign');
      const hasNorthEastSavanna =
        roads.some((r) => r?.id === 'rd_savanna_isthmus_south') &&
        objects.some((o) => o?.id === 'wo_savana_rancho_sign') &&
        objects.some((o) => o?.id === 'wo_savana_reserva_sign') &&
        objects.some((o) => o?.id === 'wo_town_acacia_dock');
      const hasPlayerBase = objects.some(
        (o) => o?.id === PLAYER_BASE_OBJECT_ID || o?.params?.isPlayerBase === true,
      );

      // Migração v17 (expansão continental 5x Mato/Floresta + Pedreira + Ártico Norte + Deserto Sul):
      // remove as antigas estradas/objetos do Leste próximo (rd_50..67, antigos arctic/desert/ferry)
      // mantendo intactas as edições da ilha principal, Serra, Downtown e as 5 Ilhas Oceânicas.
      let workingRoads = roads;
      let workingObjects = objects;
      if (draftVer < 17 || !hasQuarryContinental) {
        const isLegacyEastRoadId = (id: unknown): boolean =>
          typeof id === 'string' &&
          (/^rd_(5\d|6\d)$/.test(id) ||
            id === 'rd_ferry_arctic_fjord' ||
            id === 'rd_ferry_desert_fjord');
        const isOnDunesIsland = (x: number, y: number): boolean =>
          x > 17600 && x < 29500 && y > 17400 && y < 27000;
        const nextRoads = workingRoads.filter((r) => !isLegacyEastRoadId(r?.id));
        const nextObjects = workingObjects.filter((o) => {
          const oid = typeof o?.id === 'string' ? o.id : '';
          if (oid.startsWith('wo_ferry_arctic_fjord_') || oid.startsWith('wo_ferry_desert_fjord_')) {
            return false;
          }
          const ox = Number(o?.x);
          const oy = Number(o?.y);
          if (Number.isFinite(ox) && ox > 13600 && !isOnDunesIsland(ox, oy)) {
            return false;
          }
          return true;
        });
        if (nextRoads.length !== workingRoads.length || nextObjects.length !== workingObjects.length) {
          migrated = true;
        }
        workingRoads = nextRoads;
        workingObjects = nextObjects;
      }

      if (
        !hasNwRoads ||
        !hasNwObjects ||
        !hasEastBiomeRoads ||
        !hasEastBiomeObjects ||
        !hasAllFerryBerths ||
        !hasIslandRoads ||
        !hasMegaIslandRoads ||
        !hasQuarryContinental ||
        !hasEastIrregular ||
        !hasNorthCordilheira ||
        !hasNorthEastSavanna ||
        !hasPlayerBase ||
        draftVer < World.OFFICIAL_VERSION
      ) {
        const official = worldData as RawDraftPayload;
        const existingRoadIds = new Set(workingRoads.map((r) => r?.id));
        const existingObjIds = new Set(workingObjects.map((o) => o?.id));

        if (
          (!hasNwRoads || !hasEastBiomeRoads || !hasAllFerryBerths || !hasIslandRoads || !hasMegaIslandRoads || !hasQuarryContinental || !hasEastIrregular || !hasNorthCordilheira || !hasNorthEastSavanna || draftVer < World.OFFICIAL_VERSION) &&
          Array.isArray(official.roads)
        ) {
          if (!hasNorthCordilheira) {
            const offArctic = official.roads.find((r) => r?.id === 'rd_cont_arctic_main');
            const curArctic = workingRoads.find((r) => r?.id === 'rd_cont_arctic_main');
            if (offArctic?.points && curArctic) {
              curArctic.points = offArctic.points.map((p) => ({ ...p }));
              migrated = true;
            }
          }
          for (const r of official.roads) {
            const touchesExpansion =
              Array.isArray(r?.points) &&
              r.points.some((p) => Number(p?.x) < 0 || Number(p?.y) < 0 || Number(p?.x) > 13400 || Number(p?.y) > 10300);
            const isFerryOrIslandRoad =
              (draftVer < 22 || !hasAllFerryBerths || !hasIslandRoads || !hasMegaIslandRoads || !hasEastIrregular || !hasNorthCordilheira || !hasNorthEastSavanna) &&
              typeof r?.id === 'string' &&
              (r.id.startsWith('rd_ferry_') || r.id.startsWith('rd_island_') || r.id.startsWith('rd_isl_') || r.id.startsWith('rd_cont_') || r.id.startsWith('rd_east_') || r.id.startsWith('rd_north_') || r.id.startsWith('rd_savanna_') ||
              r.id.startsWith('rd_mr_'));
            if ((touchesExpansion || isFerryOrIslandRoad) && !existingRoadIds.has(r.id)) {
              workingRoads.push(r);
              existingRoadIds.add(r.id);
              migrated = true;
            }
          }
        }
        if (
          (!hasNwObjects || !hasEastBiomeObjects || !hasAllFerryBerths || !hasIslandRoads || !hasMegaIslandRoads || !hasQuarryContinental || !hasEastIrregular || !hasNorthCordilheira || !hasNorthEastSavanna || draftVer < World.OFFICIAL_VERSION) &&
          Array.isArray(official.objects)
        ) {
          const existingHubIds = new Set<string>(
            workingObjects
              .filter(
                (o): o is RawDraftObject & { params: { hubId: string } } =>
                  o?.type === 'hub_sign' && typeof o?.params?.hubId === 'string',
              )
              .map((o) => o.params.hubId),
          );
          const hasDrivingSchool = workingObjects.some(
            (o) => o?.type === 'building' && o?.variant === 'driving_school',
          );
          const hasHubDispatchHq = workingObjects.some(
            (o) =>
              o?.type === 'building' &&
              typeof o?.variant === 'string' &&
              o.variant.startsWith('hub_hq_'),
          );
          const hasDealerships = workingObjects.some(
            (o) =>
              o?.type === 'building' &&
              typeof o?.variant === 'string' &&
              o.variant.startsWith('dealership_'),
          );
          const LEGACY_DOCK_IDS = new Set([
            'wo_6', 'wo_17', 'wo_18', 'wo_19', 'wo_24', 'wo_25', 'wo_26', 'wo_31', 'wo_32', 'wo_33',
          ]);
          const objById = new Map<string, RawDraftObject>();
          for (const existing of workingObjects) {
            if (typeof existing?.id === 'string') objById.set(existing.id, existing);
          }

          for (const o of official.objects) {
            const inNw = Number(o?.x) < -100 || Number(o?.y) < -100;
            const inEastBiome =
              Number(o?.x) > 13400 ||
              Number(o?.y) > 10300 ||
              (typeof o?.id === 'string' &&
                (o.id.startsWith('wo_arctic_') ||
                  o.id.startsWith('wo_desert_') ||
                  o.id.startsWith('wo_quarry_') ||
                  o.id.startsWith('wo_floresta_') ||
                  o.id.startsWith('wo_planalto_') ||
                  o.id.startsWith('wo_mato_') ||
                  o.id.startsWith('wo_cabo_leste_') ||
                  o.id.startsWith('wo_passo_artico_') ||
                  o.id.startsWith('wo_canyon_gate_') ||
                  o.id.startsWith('wo_chemical_') ||
                  o.id.startsWith('wo_oilfield_') ||
                  o.id.startsWith('wo_east_cove_') ||
                  o.id.startsWith('wo_ribeira_') ||
                  o.id.startsWith('wo_town_') ||
                  o.id.startsWith('wo_cordilheira_') ||
                  o.id.startsWith('wo_north_') ||
                  o.id.startsWith('wo_savana_') ||
                  o.id.startsWith('wo_mr_')));
            const officialHubId = typeof o?.params?.hubId === 'string' ? o.params.hubId : null;
            const isMissingOfficialHubSign =
              o?.type === 'hub_sign' &&
              officialHubId !== null &&
              !existingHubIds.has(officialHubId);
            const isDrivingSchoolAsset =
              !hasDrivingSchool && typeof o?.id === 'string' && o.id.startsWith('wo_ds_');
            const isHubHqAsset =
              !hasHubDispatchHq && typeof o?.id === 'string' && o.id.startsWith('wo_hq_');
            const isDealershipAsset =
              !hasDealerships && typeof o?.id === 'string' && o.id.startsWith('wo_stand_');
            const isDockPadAsset =
              draftVer < 10 && typeof o?.id === 'string' && o.id.startsWith('wo_dock_pad_');
            const isFerryOrIslandAsset =
              (draftVer < 17 || !hasAllFerryBerths || !hasIslandRoads || !hasMegaIslandRoads) &&
              typeof o?.id === 'string' &&
              (o.id.startsWith('wo_ferry_') || o.id.startsWith('wo_island_') || o.id.startsWith('wo_isl_'));
            const isMissingPlayerBase =
              !hasPlayerBase &&
              (o?.id === PLAYER_BASE_OBJECT_ID || o?.params?.isPlayerBase === true);
            if (
              (inNw || inEastBiome || isMissingOfficialHubSign || isDrivingSchoolAsset || isHubHqAsset || isDealershipAsset || isDockPadAsset || isFerryOrIslandAsset || isMissingPlayerBase) &&
              typeof o?.id === 'string' &&
              !existingObjIds.has(o.id)
            ) {
              workingObjects.push(o);
              existingObjIds.add(o.id);
              objById.set(o.id, o);
              if (isMissingOfficialHubSign && officialHubId !== null) existingHubIds.add(officialHubId);
              migrated = true;
            } else if (draftVer < 10 && typeof o?.id === 'string' && existingObjIds.has(o.id)) {
              const cur = objById.get(o.id);
              if (cur && LEGACY_DOCK_IDS.has(o.id) && cur.type === 'dock' && Number(cur.h) <= 130) {
                cur.x = o.x;
                cur.y = o.y;
                cur.w = o.w;
                cur.h = o.h;
                cur.angle = o.angle ?? 0;
                migrated = true;
              } else if (cur && o.id === 'wo_301' && cur.type === 'dock' && Number(cur.w) === 96) {
                cur.w = o.w;
                migrated = true;
              } else if (cur && o.id === 'wo_304' && cur.type === 'pad_asphalt' && Number(cur.h) === 520) {
                cur.y = o.y;
                cur.h = o.h;
                migrated = true;
              } else if (cur && o.id === 'wo_47' && cur.type === 'jersey_barrier' && Number(cur.w) >= 500) {
                cur.x = o.x;
                cur.w = o.w;
                migrated = true;
              }
            }
          }
        }
        parsed.roads = workingRoads;
        parsed.objects = workingObjects;
        parsed.version = World.OFFICIAL_VERSION;
        parsed.worldMinX = World.WORLD_MIN_X;
        parsed.worldMinY = World.WORLD_MIN_Y;
        parsed.worldW = World.WORLD_W;
        parsed.worldH = World.WORLD_H;
      }

      const ok = this.loadData(parsed);
      if (ok && migrated) {
        this.saveDraft();
      }
      return ok;
    } catch { return false; }
  }

  public updateActiveChunks(centerX: number, centerY: number, view?: Phaser.Geom.Rectangle) {
    this.objects.updateActiveChunks(centerX, centerY);
    if (view) this.terrain.updateView(view);
    this.terrain.updateTrunkColliders(centerX, centerY);
    this.terrain.updateRockColliders(centerX, centerY);
  }

  // ======================================================================
  // SERIALIZATION (seed + roads + objects — a few KB, no grid)
  // ======================================================================

  public exportJSON(pretty: boolean = true): string {
    const customMissions = MissionSystem.getInstance().getCustomMissions();
    const terrainPaints = this.terrain.toPaintJSON();
    const data: Record<string, any> = {
      version: World.OFFICIAL_VERSION,
      name: this.name,
      worldMinX: World.WORLD_MIN_X,
      worldMinY: World.WORLD_MIN_Y,
      worldW: World.WORLD_W,
      worldH: World.WORLD_H,
      spawn: this.spawnPoint,
      roads: this.roads.toJSON(),
      objects: this.objects.toJSON(),
      customMissions,
      ...(terrainPaints.length > 0 ? { terrainPaints } : {}),
    };
    return pretty ? JSON.stringify(data, null, 2) : JSON.stringify(data);
  }

  /**
   * Loads a parsed world payload (embedded world file, editor import, …).
   * Returns false if the payload is missing or malformed — the caller
   * decides the fallback (seed()).
   */
  public loadData(data: unknown): boolean {
    try {
      if (!data || typeof data !== 'object') return false;
      const d = data as Record<string, any>;
      if (!Array.isArray(d.roads) && !Array.isArray(d.objects)) return false;
      this.roads.fromJSON(d.roads || []);
      this.objects.fromJSON(d.objects || []);
      this.objects.syncRoadMarkingsFromNetwork(this.roads);
      this.terrain.fromPaintJSON(Array.isArray(d.terrainPaints) ? d.terrainPaints : []);
      if (d.spawn && Number.isFinite(d.spawn.x) && Number.isFinite(d.spawn.y)) {
        this.spawnPoint = { x: d.spawn.x, y: d.spawn.y, angle: d.spawn.angle || 0 };
      }
      if (typeof d.name === 'string') {
        this.name = /^ilha\s+atl[aâ]nt/i.test(d.name.trim()) ? 'RigWorld' : d.name;
      }
      this.syncPlayerBaseFromSystem(false);
      GarageSystem.getInstance().syncFromWorld(this.objects);
      MissionSystem.getInstance().setCustomMissions(
        Array.isArray(d.customMissions) ? d.customMissions : [],
      );
      MissionSystem.getInstance().refreshActiveMissionDock();
      this.terrain.invalidateChunks();
      this.version++;
      return true;
    } catch (e) {
      console.error('Failed to load world data:', e);
      return false;
    }
  }

  /**
   * Synchronizes the physical Base compound (`wo_player_base`) with current BaseSystem progression
   * and company branding, preserving its north-gate world anchor and invalidating static chunks.
   */
  public syncPlayerBaseFromSystem(invalidateTerrain: boolean = true): void {
    const baseSys = BaseSystem.getInstance();
    const existing = this.objects.findPlayerBaseObject(PLAYER_BASE_OBJECT_ID);
    const anchor = existing
      ? extractGateAnchorFromBaseObject(existing)
      : { ...DEFAULT_BASE_GATE_ANCHOR };
    baseSys.setGateAnchor(anchor);
    ReputationSystem.getInstance().syncSandboxFleetAnchor(anchor);

    const baseState = baseSys.getBaseState();
    const company = baseSys.getCompanyProfile();
    const spec = buildPlayerBaseCompoundSpec(baseState, company);
    const center = computeBaseCenterFromGateAnchor(anchor.x, anchor.y, anchor.angle, spec.h);

    this.objects.upsertPlayerBaseObject(
      {
        x: center.x,
        y: center.y,
        w: spec.w,
        h: spec.h,
        angle: anchor.angle,
        parts: spec.parts,
        params: {
          isPlayerBase: true,
          owned: baseState.owned,
          yardLevel: baseState.yardLevel,
          companyName: company.name,
          companyTag: company.tag,
          accentColor: company.accentColor,
        },
      },
      PLAYER_BASE_OBJECT_ID,
    );

    if (invalidateTerrain) {
      this.terrain.invalidateChunks();
      this.version++;
    }
  }

  public importJSON(jsonStr: string): boolean {
    try {
      return this.loadData(JSON.parse(jsonStr));
    } catch (e) {
      console.error('Failed to parse world JSON:', e);
      return false;
    }
  }

  public destroy() {
    this.objects.destroy();
    this.terrain.destroy();
  }
}
