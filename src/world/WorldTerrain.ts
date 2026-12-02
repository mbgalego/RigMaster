import Phaser from 'phaser';
import { SpriteRegistry } from '../systems/SpriteRegistry';
import { COLLISION_CAT, COLLISION_MASK } from '../physics/CollisionLayers';
import { type TreeWindFilterHandle, createTreeWindController } from '../systems/TreeWindFilter';

/**
 * Procedural island terrain — the tile ground is GONE.
 *
 * Deterministic seeded fbm value-noise painted per-chunk into cached canvas
 * textures (rendered at half resolution and scaled — terrain is background
 * detail; the vector road network and prefabs carry the visual precision).
 * The world is a bounded island: ocean surrounds it, a sand beach rings the
 * coast, and biome regions (port, shipyard, industrial, historic, urban
 * centre, farmland, forest) give the land its character.
 */

const CHUNK = 1024; // world px per chunk
const RES = 512;    // internal canvas resolution per chunk (2 world px / texel)
const TRUNK_CELL = 256; // 4×4 sub-cells per terrain chunk for ultra-cheap local Matter trunk streaming
const TRUNK_SUBS_PER_CHUNK = CHUNK / TRUNK_CELL; // 4

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function smoothMax(a: number, b: number, k: number): number {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.max(a, b) + h * h * k * 0.25;
}

export interface TerrainSlopeSample {
  /** Altitude above sea level in metres (0 = coastal plain, ~640 = summit plateau) */
  altitudeM: number;
  /** Partial derivative d(altitudeM)/dx in m / world-px */
  dhdx: number;
  /** Partial derivative d(altitudeM)/dy in m / world-px */
  dhdy: number;
  /** Steepness magnitude in percent grade (e.g. 8.5 means 8.5%) */
  slopePercent: number;
}

export type WorldBiome = 'temperate' | 'alpine' | 'snow' | 'desert';

export type TerrainPaintMaterial =
  | 'water_shallow'
  | 'water'
  | 'water_deep'
  | 'forest'
  | 'forest_alpine'
  | 'forest_floor'
  | 'grass'
  | 'meadow_lush'
  | 'city_garden'
  | 'farmland'
  | 'dirt'
  | 'sand'
  | 'wet_sand'
  | 'coastal_cliff'
  | 'alpine_rock'
  | 'alpine_summit'
  | 'tundra'
  | 'snow'
  | 'glacier_ice'
  | 'savanna'
  | 'desert_dunes'
  | 'desert_mesa'
  | 'concrete'
  | 'concrete_port'
  | 'asphalt'
  | 'cobble';

export function isWaterPaintMaterial(material: TerrainPaintMaterial): boolean {
  return material === 'water' || material === 'water_shallow' || material === 'water_deep';
}

export type TerrainPaintSoftness = 'soft' | 'hard';

export interface TerrainPaintPoint {
  x: number;
  y: number;
}

export interface TerrainPaintStroke {
  id: string;
  material: TerrainPaintMaterial;
  radius: number;
  softness: TerrainPaintSoftness;
  clipWater: boolean;
  points: TerrainPaintPoint[];
}

export interface TerrainPaintMaterialInfo {
  id: TerrainPaintMaterial;
  label: string;
  shortLabel: string;
  swatch: string;
  minimapColor: string;
  grip: number;
  clearsTrees: boolean;
  defaultSoftness: TerrainPaintSoftness;
}

export const TERRAIN_PAINT_CATALOG: readonly TerrainPaintMaterialInfo[] = [
  // Água (gradientes de profundidade)
  { id: 'water_shallow', label: 'Água Rasa / Costa', shortLabel: 'Água Rasa', swatch: '#39a4b8', minimapColor: '#2a869a', grip: 0.45, clearsTrees: true, defaultSoftness: 'soft' },
  { id: 'water', label: 'Água Média / Baía', shortLabel: 'Água Média', swatch: '#1c6384', minimapColor: '#134866', grip: 0.45, clearsTrees: true, defaultSoftness: 'soft' },
  { id: 'water_deep', label: 'Água Profunda / Mar', shortLabel: 'Água Funda', swatch: '#0b2e4a', minimapColor: '#08243b', grip: 0.45, clearsTrees: true, defaultSoftness: 'soft' },
  // Floresta & vegetação
  { id: 'forest', label: 'Floresta (Árvores)', shortLabel: 'Floresta', swatch: '#224529', minimapColor: '#1b3b23', grip: 0.58, clearsTrees: false, defaultSoftness: 'soft' },
  { id: 'forest_alpine', label: 'Pinhal Alpino', shortLabel: 'Pinhal', swatch: '#1a3b2c', minimapColor: '#143023', grip: 0.58, clearsTrees: false, defaultSoftness: 'soft' },
  { id: 'forest_floor', label: 'Chão de Bosque', shortLabel: 'Bosque Limpo', swatch: '#2d4f28', minimapColor: '#22401f', grip: 0.62, clearsTrees: true, defaultSoftness: 'soft' },
  { id: 'grass', label: 'Relva / Prado', shortLabel: 'Relva', swatch: '#3d662e', minimapColor: '#2a4722', grip: 0.60, clearsTrees: false, defaultSoftness: 'soft' },
  { id: 'meadow_lush', label: 'Prado Verdejante', shortLabel: 'Prado Vivo', swatch: '#56883c', minimapColor: '#44732d', grip: 0.64, clearsTrees: false, defaultSoftness: 'soft' },
  { id: 'city_garden', label: 'Relvado de Jardim', shortLabel: 'Relva Jardim', swatch: '#4a8f47', minimapColor: '#3f7d3d', grip: 0.72, clearsTrees: true, defaultSoftness: 'soft' },
  // Solos, costa & serra
  { id: 'farmland', label: 'Terra Agrícola', shortLabel: 'Agrícola', swatch: '#745836', minimapColor: '#634a2d', grip: 0.64, clearsTrees: true, defaultSoftness: 'soft' },
  { id: 'dirt', label: 'Terra Batida', shortLabel: 'Terra', swatch: '#8f673f', minimapColor: '#825d38', grip: 0.68, clearsTrees: true, defaultSoftness: 'soft' },
  { id: 'sand', label: 'Areia Seca / Praia', shortLabel: 'Areia Seca', swatch: '#c9af76', minimapColor: '#b29760', grip: 0.58, clearsTrees: true, defaultSoftness: 'soft' },
  { id: 'wet_sand', label: 'Areia Húmida / Maré', shortLabel: 'Areia Húm.', swatch: '#9c8152', minimapColor: '#866d43', grip: 0.54, clearsTrees: true, defaultSoftness: 'soft' },
  { id: 'coastal_cliff', label: 'Falésia / Rocha Costa', shortLabel: 'Falésia', swatch: '#525c66', minimapColor: '#434c55', grip: 0.64, clearsTrees: true, defaultSoftness: 'soft' },
  { id: 'alpine_rock', label: 'Rocha Alpina', shortLabel: 'Rocha', swatch: '#68737e', minimapColor: '#56626e', grip: 0.64, clearsTrees: true, defaultSoftness: 'soft' },
  { id: 'alpine_summit', label: 'Granito / Cume', shortLabel: 'Cume', swatch: '#9aa8b6', minimapColor: '#8897a6', grip: 0.62, clearsTrees: true, defaultSoftness: 'soft' },
  // Biomas Neve & Deserto
  { id: 'tundra', label: 'Tundra / Transição Neve', shortLabel: 'Tundra', swatch: '#7c958d', minimapColor: '#6d877e', grip: 0.56, clearsTrees: false, defaultSoftness: 'soft' },
  { id: 'snow', label: 'Neve Compacta', shortLabel: 'Neve', swatch: '#dcebf5', minimapColor: '#cfe2ef', grip: 0.50, clearsTrees: false, defaultSoftness: 'soft' },
  { id: 'glacier_ice', label: 'Gelo Glacial (Escorregadio)', shortLabel: 'Gelo', swatch: '#99d6f2', minimapColor: '#7ec5e8', grip: 0.18, clearsTrees: true, defaultSoftness: 'soft' },
  { id: 'savanna', label: 'Estepe / Transição Deserto', shortLabel: 'Estepe', swatch: '#a99457', minimapColor: '#938047', grip: 0.62, clearsTrees: false, defaultSoftness: 'soft' },
  { id: 'desert_dunes', label: 'Dunas de Areia', shortLabel: 'Dunas', swatch: '#d8ae68', minimapColor: '#c99b52', grip: 0.48, clearsTrees: true, defaultSoftness: 'soft' },
  { id: 'desert_mesa', label: 'Cânion / Arenito Vermelho', shortLabel: 'Cânion', swatch: '#b55e3d', minimapColor: '#9e4f31', grip: 0.66, clearsTrees: true, defaultSoftness: 'soft' },
  // Pavimentos & zonas portuárias
  { id: 'concrete', label: 'Betão / Parque', shortLabel: 'Betão', swatch: '#7c8591', minimapColor: '#4a5360', grip: 0.98, clearsTrees: true, defaultSoftness: 'hard' },
  { id: 'concrete_port', label: 'Cais / Betão Portuário', shortLabel: 'Cais Porto', swatch: '#56606d', minimapColor: '#444d59', grip: 0.98, clearsTrees: true, defaultSoftness: 'hard' },
  { id: 'asphalt', label: 'Alcatrão', shortLabel: 'Alcatrão', swatch: '#3d4550', minimapColor: '#363d47', grip: 1.0, clearsTrees: true, defaultSoftness: 'hard' },
  { id: 'cobble', label: 'Calçada', shortLabel: 'Calçada', swatch: '#6d737d', minimapColor: '#5c616b', grip: 0.92, clearsTrees: true, defaultSoftness: 'hard' },
] as const;

export const TERRAIN_PAINT_MAP: Record<TerrainPaintMaterial, TerrainPaintMaterialInfo> =
  TERRAIN_PAINT_CATALOG.reduce((acc, item) => {
    acc[item.id] = item;
    return acc;
  }, {} as Record<TerrainPaintMaterial, TerrainPaintMaterialInfo>);

const VALID_PAINT_MATERIALS = new Set<string>(TERRAIN_PAINT_CATALOG.map((m) => m.id));

function pointToSegmentDistSq(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): number {
  const dx = bx - ax;
  const dy = by - ay;
  const l2 = dx * dx + dy * dy;
  if (l2 <= 1e-6) {
    const ex = px - ax;
    const ey = py - ay;
    return ex * ex + ey * ey;
  }
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l2));
  const ex = px - (ax + t * dx);
  const ey = py - (ay + t * dy);
  return ex * ex + ey * ey;
}

function pointToPolylineDistSq(px: number, py: number, pts: TerrainPaintPoint[]): number {
  if (pts.length === 0) return Infinity;
  if (pts.length === 1) {
    const dx = px - pts[0].x;
    const dy = py - pts[0].y;
    return dx * dx + dy * dy;
  }
  let best = Infinity;
  for (let i = 0; i < pts.length - 1; i++) {
    const d2 = pointToSegmentDistSq(px, py, pts[i].x, pts[i].y, pts[i + 1].x, pts[i + 1].y);
    if (d2 < best) best = d2;
  }
  return best;
}

/** Ramer–Douglas–Peucker polyline simplification keeping terrain paint JSON compact. */
export function simplifyPaintPoints(
  points: TerrainPaintPoint[],
  epsilon: number,
): TerrainPaintPoint[] {
  if (points.length <= 2) {
    return points.map((p) => ({ x: Math.round(p.x), y: Math.round(p.y) }));
  }
  const epsSq = epsilon * epsilon;
  const keep = new Uint8Array(points.length);
  keep[0] = 1;
  keep[points.length - 1] = 1;

  const stack: Array<[number, number]> = [[0, points.length - 1]];
  while (stack.length > 0) {
    const [start, end] = stack.pop()!;
    if (end - start <= 1) continue;
    const a = points[start];
    const b = points[end];
    let maxD2 = -1;
    let maxIdx = -1;
    for (let i = start + 1; i < end; i++) {
      const d2 = pointToSegmentDistSq(points[i].x, points[i].y, a.x, a.y, b.x, b.y);
      if (d2 > maxD2) {
        maxD2 = d2;
        maxIdx = i;
      }
    }
    if (maxD2 > epsSq && maxIdx > start) {
      keep[maxIdx] = 1;
      stack.push([start, maxIdx], [maxIdx, end]);
    }
  }

  const out: TerrainPaintPoint[] = [];
  for (let i = 0; i < points.length; i++) {
    if (keep[i]) out.push({ x: Math.round(points[i].x), y: Math.round(points[i].y) });
  }
  return out;
}

export class WorldTerrain {
  private scene: Phaser.Scene;
  private seed: number;
  private chunks = new Map<string, Phaser.GameObjects.Image>();
  private canopyChunks = new Map<string, Phaser.GameObjects.Image>();
  /** Single screen-space container holding all overhead `terrain_canopy_*` chunk images for 1-pass GPU wind sway. */
  private canopyContainer: Phaser.GameObjects.Container | null = null;
  private canopyWindFilter: TreeWindFilterHandle | null = null;
  /** Procedural tree trunks indexed by 256px sub-cell (`${scx}_${scy}`) for zero-overhead local Matter streaming. */
  private trunkSubCells = new Map<string, Array<{ x: number; y: number; r: number }>>();
  /** Currently active Matter.js static circular trunk bodies around the player vehicle (5×5 sub-cells = 1280px window). */
  private activeTrunkBodies = new Map<string, MatterJS.BodyType[]>();
  private lastTrunkCenterCell: { scx: number; scy: number } | null = null;
  private overviewImg: Phaser.GameObjects.Image | null = null;
  private lightingEnabled: boolean = false;
  private order: string[] = [];
  /** Rects of guaranteed land (coastal hubs: port, shipyard, mountain causeways…) */
  private landPatches: Array<{ x0: number; y0: number; x1: number; y1: number }> = [];
  /** Optional clearance predicate (roads, buildings, yards) so overhead terrain trees never spawn over roadways/roofs. */
  private treeClearanceFn: ((wx: number, wy: number, pad: number) => boolean) | null = null;
  /** User-authored freeform terrain paint strokes (baked into chunks + queried for surface grip & tree clearance). */
  private paintStrokes: TerrainPaintStroke[] = [];
  /** Spatial chunk index: `${cx}_${cy}` -> ordered list of paint strokes overlapping that chunk. */
  private paintGrid = new Map<string, TerrainPaintStroke[]>();
  private nextPaintId = 1;
  /** Reusable offscreen mask canvases & tag buffer for zero-allocation seamless tile & brush baking. */
  private tileMaskCanvas: HTMLCanvasElement | null = null;
  private tileMaskCtx: CanvasRenderingContext2D | null = null;
  private landMaskCanvas: HTMLCanvasElement | null = null;
  private landMaskCtx: CanvasRenderingContext2D | null = null;
  private canopyScratchCanvas: HTMLCanvasElement | null = null;
  private canopyScratchCtx: CanvasRenderingContext2D | null = null;
  private tileCellTags: Uint8Array = new Uint8Array((RES / 8) * (RES / 8));
  private tilePatternsReady = false;
  private waterTilePattern: CanvasPattern | null = null;
  private grassTilePattern: CanvasPattern | null = null;
  private cityGardenTilePattern: CanvasPattern | null = null;
  private forestTilePattern: CanvasPattern | null = null;
  private sandTilePattern: CanvasPattern | null = null;
  private alpineRockTilePattern: CanvasPattern | null = null;
  private alpineSummitTilePattern: CanvasPattern | null = null;
  private padConcreteTilePattern: CanvasPattern | null = null;
  private cobbleTilePattern: CanvasPattern | null = null;
  private asphaltTilePattern: CanvasPattern | null = null;
  private dirtTilePattern: CanvasPattern | null = null;
  private snowTilePattern: CanvasPattern | null = null;
  private iceTilePattern: CanvasPattern | null = null;
  private desertDunesTilePattern: CanvasPattern | null = null;
  private desertMesaTilePattern: CanvasPattern | null = null;
  private detailSpritesReady = false;
  private deciduousTreeImgs: Array<HTMLImageElement | HTMLCanvasElement> = [];
  private alpinePineImgs: Array<HTMLImageElement | HTMLCanvasElement> = [];
  private snowPineImgs: Array<HTMLImageElement | HTMLCanvasElement> = [];
  private desertRockCactusImg: HTMLImageElement | HTMLCanvasElement | null = null;
  private desertOasisPalmsImg: HTMLImageElement | HTMLCanvasElement | null = null;
  private rockOutcropImg: HTMLImageElement | HTMLCanvasElement | null = null;
  private lastViewBoundsKey = '';

  private ambientTint = 0xffffff;

  public setLightingEnabled(enabled: boolean) {
    if (this.lightingEnabled === enabled) return;
    this.lightingEnabled = enabled;
    for (const img of this.chunks.values()) {
      img.setLighting(enabled);
    }
    // Overhead forest canopies sit well above truck headlight height; follow sky ambient tint only
    for (const img of this.canopyChunks.values()) {
      img.setLighting(false).setTint(this.ambientTint);
    }
    if (this.overviewImg) {
      this.overviewImg.setLighting(enabled);
    }
  }

  public setAmbientTint(ambientHex: number) {
    const quantized =
      ambientHex === 0xffffff
        ? 0xffffff
        : ((((ambientHex >> 16) & 0xfc) << 16) | (((ambientHex >> 8) & 0xfc) << 8) | (ambientHex & 0xfc));
    if (this.ambientTint === quantized) return;
    this.ambientTint = quantized;
    for (const img of this.canopyChunks.values()) {
      img.setTint(quantized);
    }
  }

  constructor(scene: Phaser.Scene, seed = 20260111) {
    this.scene = scene;
    this.seed = seed;
  }

  private ensureCanopyContainer(): Phaser.GameObjects.Container {
    if (this.canopyContainer) return this.canopyContainer;
    this.canopyContainer = this.scene.add.container(0, 0).setDepth(13.8);
    const ctrl = createTreeWindController(this.scene, this.scene.cameras.main);
    if (ctrl) {
      this.canopyContainer.enableFilters();
      const filters = this.canopyContainer.filters;
      if (filters?.external) {
        filters.external.add(ctrl);
        this.canopyWindFilter = ctrl;
      }
    }
    return this.canopyContainer;
  }

  /**
   * Updates the single GPU wind-sway pass for all procedural forest canopies.
   * Zero per-tree CPU work; automatically bypassed in Editor mode or low zoom.
   */
  public updateCanopyWind(
    timeSec: number,
    windVx: number,
    windVy: number,
    windSpeedKmh: number,
    rainIntensity: number,
    view: Phaser.Geom.Rectangle,
    zoom: number,
    isEditorMode: boolean,
  ): void {
    // Check whether ANY canopy chunk actually intersects the live camera view
    let anyVisible = false;
    if (this.canopyChunks.size > 0 && view.width > 1 && view.height > 1) {
      const c0x = Math.floor(view.x / CHUNK);
      const c1x = Math.floor((view.x + view.width) / CHUNK);
      const c0y = Math.floor(view.y / CHUNK);
      const c1y = Math.floor((view.y + view.height) / CHUNK);
      outer: for (let cy = c0y; cy <= c1y; cy++) {
        for (let cx = c0x; cx <= c1x; cx++) {
          if (this.canopyChunks.has(`${cx}_${cy}`)) {
            anyVisible = true;
            break outer;
          }
        }
      }
    }

    if (this.canopyContainer) {
      this.canopyContainer.setVisible(anyVisible);
    }

    const f = this.canopyWindFilter;
    if (!f) return;
    if (isEditorMode || zoom < 0.25 || !anyVisible) {
      f.active = false;
      return;
    }
    f.active = true;
    const mag = Math.hypot(windVx, windVy);
    const dirX = mag > 0.01 ? windVx / mag : 0.92;
    const dirY = mag > 0.01 ? windVy / mag : 0.39;
    // Scale sway subtly with wind speed + rain gusts, clamped strictly to 1.6..3.6 world px so canopies stay over trunks
    const windNorm = Phaser.Math.Clamp((windSpeedKmh - 6) / 34, 0, 1);
    const worldAmpPx = Phaser.Math.Clamp(1.6 + windNorm * 1.35 + rainIntensity * 0.75, 1.4, 3.6);
    f.time = timeSec;
    f.windDirX = dirX;
    f.windDirY = dirY;
    f.ampUvX = worldAmpPx / view.width;
    f.ampUvY = worldAmpPx / view.height;
    f.worldOriginX = view.x;
    f.worldOriginY = view.y;
    f.worldSpanX = view.width;
    f.worldSpanY = view.height;
  }

  public getCanopyWindState(): {
    supported: boolean;
    active: boolean;
    canopyChunks: number;
    ampUvX: number;
    ampUvY: number;
  } {
    return {
      supported: !!this.canopyWindFilter,
      active: !!this.canopyWindFilter?.active,
      canopyChunks: this.canopyChunks.size,
      ampUvX: this.canopyWindFilter?.ampUvX ?? 0,
      ampUvY: this.canopyWindFilter?.ampUvY ?? 0,
    };
  }

  public setLandPatches(patches: Array<{ x0: number; y0: number; x1: number; y1: number }>) {
    this.landPatches = patches;
  }

  public setTreeClearanceFn(fn: ((wx: number, wy: number, pad: number) => boolean) | null) {
    this.treeClearanceFn = fn;
  }

  /** Invalidates all baked terrain & overhead canopy chunks (e.g. after world load or editor commit). */
  public invalidateChunks() {
    this.evictAll();
  }

  /**
   * Marks terrain chunks intersecting [minX..maxX, minY..maxY] for rebake.
   * Loaded chunks are coalesced into `dirtyChunks` and atomically swapped in
   * `updateView()` (bounded per frame), eliminating synchronous drag stutter
   * while keeping previous textures on-screen with zero flicker.
   */
  public invalidateRegion(
    minX: number,
    minY: number,
    maxX: number,
    maxY: number,
    immediateVisibleRebake = true,
  ): void {
    const c0x = Math.floor(minX / CHUNK);
    const c1x = Math.floor(maxX / CHUNK);
    const c0y = Math.floor(minY / CHUNK);
    const c1y = Math.floor(maxY / CHUNK);

    for (let cy = c0y; cy <= c1y; cy++) {
      for (let cx = c0x; cx <= c1x; cx++) {
        const key = `${cx}_${cy}`;
        const wasLoaded = this.chunks.has(key);
        if (wasLoaded && immediateVisibleRebake) {
          this.dirtyChunks.add(key);
          this.queue.delete(key);
        } else {
          this.dirtyChunks.delete(key);
          this.evictSingleChunk(key, cx, cy);
        }
      }
    }
  }

  /** Destroys a single loaded terrain chunk, its canopy sprite, textures, and trunk bodies. */
  private evictSingleChunk(key: string, cx: number, cy: number): void {
    const img = this.chunks.get(key);
    if (img) {
      img.destroy();
      this.chunks.delete(key);
      this.scene.textures.remove(`terrain_${key}`);
    }
    const canopy = this.canopyChunks.get(key);
    if (canopy) {
      canopy.destroy();
      this.canopyChunks.delete(key);
      this.scene.textures.remove(`terrain_canopy_${key}`);
    }
    this.clearChunkTrunks(cx, cy);
  }

  /** Removes cached trunk positions & active Matter bodies belonging to terrain chunk (cx, cy). */
  private clearChunkTrunks(cx: number, cy: number): void {
    const baseX = cx * TRUNK_SUBS_PER_CHUNK;
    const baseY = cy * TRUNK_SUBS_PER_CHUNK;
    for (let dy = 0; dy < TRUNK_SUBS_PER_CHUNK; dy++) {
      for (let dx = 0; dx < TRUNK_SUBS_PER_CHUNK; dx++) {
        const subKey = `${baseX + dx}_${baseY + dy}`;
        this.trunkSubCells.delete(subKey);
        const bodies = this.activeTrunkBodies.get(subKey);
        if (bodies) {
          for (const b of bodies) this.scene.matter.world.remove(b);
          this.activeTrunkBodies.delete(subKey);
        }
      }
    }
  }

  /** Stores newly baked trunk positions for terrain chunk (cx, cy) and activates Matter colliders if near the vehicle. */
  private registerChunkTrunks(
    cx: number,
    cy: number,
    trunks: Array<{ x: number; y: number; r: number }>,
  ): void {
    this.clearChunkTrunks(cx, cy);
    if (trunks.length === 0) return;

    const touchedSubs = new Set<string>();
    for (const t of trunks) {
      const scx = Math.floor(t.x / TRUNK_CELL);
      const scy = Math.floor(t.y / TRUNK_CELL);
      const subKey = `${scx}_${scy}`;
      let list = this.trunkSubCells.get(subKey);
      if (!list) {
        list = [];
        this.trunkSubCells.set(subKey, list);
      }
      list.push(t);
      touchedSubs.add(subKey);
    }

    // If any newly populated sub-cell lies inside the player's current 5×5 physics bubble, activate immediately
    if (this.lastTrunkCenterCell) {
      const { scx: ccx, scy: ccy } = this.lastTrunkCenterCell;
      for (const subKey of touchedSubs) {
        const [sx, sy] = subKey.split('_').map(Number);
        if (Math.abs(sx - ccx) <= 2 && Math.abs(sy - ccy) <= 2) {
          this.activateTrunkSubCell(subKey);
        }
      }
    }
  }

  private activateTrunkSubCell(subKey: string): void {
    const existing = this.activeTrunkBodies.get(subKey);
    if (existing) {
      for (const b of existing) this.scene.matter.world.remove(b);
      this.activeTrunkBodies.delete(subKey);
    }
    const list = this.trunkSubCells.get(subKey);
    if (!list || list.length === 0) return;
    const matter = this.scene.matter;
    if (!matter?.add || !matter?.world) return;

    const bodies: MatterJS.BodyType[] = [];
    for (const t of list) {
      const body = matter.add.circle(t.x, t.y, t.r, {
        isStatic: true,
        friction: 0.8,
        restitution: 0.1,
        label: 'obstacle_tree_trunk',
        collisionFilter: { category: COLLISION_CAT.GROUND_OBS, mask: COLLISION_MASK.GROUND_OBS },
      }) as unknown as MatterJS.BodyType;
      if (body) bodies.push(body);
    }
    if (bodies.length > 0) {
      this.activeTrunkBodies.set(subKey, bodies);
    }
  }

  /**
   * Streams static circular Matter.js trunk colliders strictly inside a 5×5 (1280×1280 px)
   * window centered on the player truck so Matter broadphase only ever tracks ~15–45 nearby trunks.
   */
  public updateTrunkColliders(centerX: number, centerY: number): void {
    const scx = Math.floor(centerX / TRUNK_CELL);
    const scy = Math.floor(centerY / TRUNK_CELL);
    if (this.lastTrunkCenterCell && this.lastTrunkCenterCell.scx === scx && this.lastTrunkCenterCell.scy === scy) {
      return;
    }
    this.lastTrunkCenterCell = { scx, scy };

    const keep = new Set<string>();
    for (let dy = -2; dy <= 2; dy++) {
      for (let dx = -2; dx <= 2; dx++) {
        const subKey = `${scx + dx}_${scy + dy}`;
        keep.add(subKey);
        if (!this.activeTrunkBodies.has(subKey) && this.trunkSubCells.has(subKey)) {
          this.activateTrunkSubCell(subKey);
        }
      }
    }

    for (const [subKey, bodies] of Array.from(this.activeTrunkBodies.entries())) {
      if (!keep.has(subKey)) {
        for (const b of bodies) this.scene.matter.world.remove(b);
        this.activeTrunkBodies.delete(subKey);
      }
    }
  }

  /** Diagnostic helper: returns active procedural trunk collider count & nearest trunk. */
  public getTrunkColliderStats(): { activeSubCells: number; activeBodies: number; indexedSubCells: number } {
    let activeBodies = 0;
    for (const list of this.activeTrunkBodies.values()) activeBodies += list.length;
    return {
      activeSubCells: this.activeTrunkBodies.size,
      activeBodies,
      indexedSubCells: this.trunkSubCells.size,
    };
  }

  /** Returns procedural tree trunks stored near (x, y) within maxDist world px. */
  public findNearestProceduralTrunk(x: number, y: number, maxDist = 1200): { x: number; y: number; r: number; dist: number } | null {
    let best: { x: number; y: number; r: number; dist: number } | null = null;
    for (const list of this.trunkSubCells.values()) {
      for (const t of list) {
        const d = Math.hypot(t.x - x, t.y - y);
        if (d <= maxDist && (!best || d < best.dist)) {
          best = { x: t.x, y: t.y, r: t.r, dist: d };
        }
      }
    }
    return best;
  }

  /** Fast spatial-cell lookup of procedural forest tree trunks inside a world-space AABB (for 2D raycast shadows). */
  public getTreeTrunksInAABB(
    minX: number,
    minY: number,
    maxX: number,
    maxY: number,
    options?: {
      originX?: number;
      originY?: number;
      /** Forward unit direction / heading in radians to cull trunks behind headlight cones. */
      heading?: number;
      /** Half-angle in radians (with generous margin) for angular cone culling. */
      halfAngle?: number;
      /** Maximum closest trunks to return in dense forests. */
      maxCount?: number;
      /** Optional reusable output array to avoid per-frame allocations. */
      out?: Array<{ id: string; x: number; y: number; r: number }>;
    },
  ): Array<{ id: string; x: number; y: number; r: number }> {
    const out = options?.out ?? [];
    out.length = 0;

    const hasOrigin = options?.originX !== undefined && options?.originY !== undefined;
    const ox = options?.originX ?? (minX + maxX) * 0.5;
    const oy = options?.originY ?? (minY + maxY) * 0.5;
    const useConeCull = hasOrigin && options?.heading !== undefined && options?.halfAngle !== undefined;
    const dirX = useConeCull ? Math.cos(options!.heading!) : 0;
    const dirY = useConeCull ? Math.sin(options!.heading!) : 0;
    const cosLimit = useConeCull ? Math.cos(Math.min(Math.PI, options!.halfAngle! + 0.18)) : -1;
    const maxCount = options?.maxCount ?? 0;

    const scx0 = Math.floor(minX / TRUNK_CELL);
    const scy0 = Math.floor(minY / TRUNK_CELL);
    const scx1 = Math.floor(maxX / TRUNK_CELL);
    const scy1 = Math.floor(maxY / TRUNK_CELL);
    for (let scy = scy0; scy <= scy1; scy++) {
      for (let scx = scx0; scx <= scx1; scx++) {
        const list = this.trunkSubCells.get(`${scx}_${scy}`);
        if (!list) continue;
        for (let i = 0; i < list.length; i++) {
          const t = list[i];
          if (t.x + t.r < minX || t.x - t.r > maxX || t.y + t.r < minY || t.y - t.r > maxY) continue;
          if (useConeCull) {
            const dx = t.x - ox;
            const dy = t.y - oy;
            const distSq = dx * dx + dy * dy;
            // Keep trunks very close to origin regardless of angle to avoid missing adjacent trees
            if (distSq > 64 * 64) {
              const invDist = 1 / Math.sqrt(distSq);
              if ((dx * dirX + dy * dirY) * invDist < cosLimit) continue;
            }
          }
          out.push({ id: `ptree_${scx}_${scy}_${i}`, x: t.x, y: t.y, r: t.r });
        }
      }
    }

    if (maxCount > 0 && out.length > maxCount) {
      out.sort((a, b) => {
        const da = (a.x - ox) * (a.x - ox) + (a.y - oy) * (a.y - oy);
        const db = (b.x - ox) * (b.x - ox) + (b.y - oy) * (b.y - oy);
        return da - db;
      });
      out.length = maxCount;
    }

    return out;
  }

  // ======================================================================
  // ARBITRARY TERRAIN SURFACE PAINTING (freeform strokes + eraser + grip)
  // ======================================================================

  private strokeBounds(s: TerrainPaintStroke): { minX: number; minY: number; maxX: number; maxY: number } {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const p of s.points) {
      if (p.x < minX) minX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.x > maxX) maxX = p.x;
      if (p.y > maxY) maxY = p.y;
    }
    const pad = s.radius * 1.12 + 24;
    return { minX: minX - pad, minY: minY - pad, maxX: maxX + pad, maxY: maxY + pad };
  }

  private indexStroke(s: TerrainPaintStroke): void {
    if (s.points.length === 0) return;
    const b = this.strokeBounds(s);
    const c0x = Math.floor(b.minX / CHUNK);
    const c1x = Math.floor(b.maxX / CHUNK);
    const c0y = Math.floor(b.minY / CHUNK);
    const c1y = Math.floor(b.maxY / CHUNK);
    for (let cy = c0y; cy <= c1y; cy++) {
      for (let cx = c0x; cx <= c1x; cx++) {
        const key = `${cx}_${cy}`;
        let list = this.paintGrid.get(key);
        if (!list) {
          list = [];
          this.paintGrid.set(key, list);
        }
        list.push(s);
      }
    }
  }

  private rebuildPaintGrid(): void {
    this.paintGrid.clear();
    for (const s of this.paintStrokes) {
      this.indexStroke(s);
    }
  }

  public getPaintStrokes(): readonly TerrainPaintStroke[] {
    return this.paintStrokes;
  }

  public getPaintStrokeCount(): number {
    return this.paintStrokes.length;
  }

  /** Appends a new simplified freeform terrain paint stroke and immediately re-bakes affected chunks. */
  public addPaintStroke(input: {
    material: TerrainPaintMaterial;
    radius: number;
    softness: TerrainPaintSoftness;
    clipWater: boolean;
    points: TerrainPaintPoint[];
    id?: string;
  }): TerrainPaintStroke | null {
    if (!VALID_PAINT_MATERIALS.has(input.material) || !input.points || input.points.length === 0) {
      return null;
    }
    const radius = Phaser.Math.Clamp(Math.round(input.radius), 16, 480);
    const simplified = simplifyPaintPoints(input.points, Math.max(4, radius * 0.08));
    if (simplified.length === 0) return null;

    const stroke: TerrainPaintStroke = {
      id: input.id || `tp_${this.nextPaintId++}`,
      material: input.material,
      radius,
      softness: input.softness === 'hard' ? 'hard' : 'soft',
      clipWater: input.clipWater !== false,
      points: simplified,
    };
    this.paintStrokes.push(stroke);
    this.indexStroke(stroke);
    const b = this.strokeBounds(stroke);
    this.invalidateRegion(b.minX, b.minY, b.maxX, b.maxY, true);
    return stroke;
  }

  /**
   * Erases painted terrain along an eraser path (single click or continuous drag).
   * Splits overlapping polylines cleanly around the erased zone and re-bakes only affected chunks.
   */
  public erasePaintAt(eraserPoints: TerrainPaintPoint[], eraseRadius: number): boolean {
    if (this.paintStrokes.length === 0 || eraserPoints.length === 0) return false;
    const eRadius = Phaser.Math.Clamp(eraseRadius, 16, 480);
    let eMinX = Infinity, eMinY = Infinity, eMaxX = -Infinity, eMaxY = -Infinity;
    for (const p of eraserPoints) {
      if (p.x < eMinX) eMinX = p.x;
      if (p.y < eMinY) eMinY = p.y;
      if (p.x > eMaxX) eMaxX = p.x;
      if (p.y > eMaxY) eMaxY = p.y;
    }

    let changed = false;
    let dirtyMinX = Infinity, dirtyMinY = Infinity, dirtyMaxX = -Infinity, dirtyMaxY = -Infinity;
    const expandDirty = (b: { minX: number; minY: number; maxX: number; maxY: number }) => {
      if (b.minX < dirtyMinX) dirtyMinX = b.minX;
      if (b.minY < dirtyMinY) dirtyMinY = b.minY;
      if (b.maxX > dirtyMaxX) dirtyMaxX = b.maxX;
      if (b.maxY > dirtyMaxY) dirtyMaxY = b.maxY;
    };

    const nextList: TerrainPaintStroke[] = [];
    for (const s of this.paintStrokes) {
      const b = this.strokeBounds(s);
      if (
        b.maxX < eMinX - eRadius ||
        b.minX > eMaxX + eRadius ||
        b.maxY < eMinY - eRadius ||
        b.minY > eMaxY + eRadius
      ) {
        nextList.push(s);
        continue;
      }

      const cutDist = eRadius + s.radius * 0.42;
      const cutDistSq = cutDist * cutDist;

      if (s.points.length === 1) {
        const pt = s.points[0];
        if (pointToPolylineDistSq(pt.x, pt.y, eraserPoints) <= cutDistSq) {
          changed = true;
          expandDirty(b);
          continue; // removed
        }
        nextList.push(s);
        continue;
      }

      // Densify stroke polyline so erasing slices mid-segment cleanly
      const step = Math.max(12, Math.min(s.radius, eRadius) * 0.45);
      const dense: TerrainPaintPoint[] = [];
      for (let i = 0; i < s.points.length - 1; i++) {
        const a = s.points[i];
        const bPt = s.points[i + 1];
        const segLen = Math.hypot(bPt.x - a.x, bPt.y - a.y);
        const n = Math.max(1, Math.ceil(segLen / step));
        for (let k = 0; k < n; k++) {
          const t = k / n;
          dense.push({ x: a.x + (bPt.x - a.x) * t, y: a.y + (bPt.y - a.y) * t });
        }
      }
      dense.push(s.points[s.points.length - 1]);

      let hitAny = false;
      const runs: TerrainPaintPoint[][] = [];
      let current: TerrainPaintPoint[] = [];
      for (const pt of dense) {
        const erased = pointToPolylineDistSq(pt.x, pt.y, eraserPoints) <= cutDistSq;
        if (erased) {
          hitAny = true;
          if (current.length > 0) {
            runs.push(current);
            current = [];
          }
        } else {
          current.push(pt);
        }
      }
      if (current.length > 0) runs.push(current);

      if (!hitAny) {
        nextList.push(s);
        continue;
      }

      changed = true;
      expandDirty(b);
      for (let rIdx = 0; rIdx < runs.length; rIdx++) {
        const run = runs[rIdx];
        if (run.length === 0) continue;
        const simplified = simplifyPaintPoints(run, Math.max(4, s.radius * 0.08));
        nextList.push({
          ...s,
          id: rIdx === 0 ? s.id : `tp_${this.nextPaintId++}`,
          points: simplified,
        });
      }
    }

    if (changed) {
      this.paintStrokes = nextList;
      this.rebuildPaintGrid();
      if (Number.isFinite(dirtyMinX)) {
        this.invalidateRegion(dirtyMinX, dirtyMinY, dirtyMaxX, dirtyMaxY, true);
      }
    }
    return changed;
  }

  /** Removes all user-painted terrain strokes and re-bakes affected chunks. */
  public clearAllPaintStrokes(): boolean {
    if (this.paintStrokes.length === 0) return false;
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const s of this.paintStrokes) {
      const b = this.strokeBounds(s);
      if (b.minX < minX) minX = b.minX;
      if (b.minY < minY) minY = b.minY;
      if (b.maxX > maxX) maxX = b.maxX;
      if (b.maxY > maxY) maxY = b.maxY;
    }
    this.paintStrokes = [];
    this.paintGrid.clear();
    if (Number.isFinite(minX)) {
      this.invalidateRegion(minX, minY, maxX, maxY, true);
    }
    return true;
  }

  public toPaintJSON(): TerrainPaintStroke[] {
    return this.paintStrokes.map((s) => ({
      id: s.id,
      material: s.material,
      radius: s.radius,
      softness: s.softness,
      clipWater: s.clipWater,
      points: s.points.map((p) => ({ x: Math.round(p.x), y: Math.round(p.y) })),
    }));
  }

  public fromPaintJSON(raw: unknown): void {
    this.paintStrokes = [];
    this.paintGrid.clear();
    let maxNum = 0;
    if (Array.isArray(raw)) {
      for (const item of raw) {
        if (!item || typeof item !== 'object') continue;
        const r = item as Record<string, unknown>;
        const rawMaterial = r.material === 'flower_garden' ? 'city_garden' : r.material;
        if (typeof rawMaterial !== 'string' || !VALID_PAINT_MATERIALS.has(rawMaterial)) continue;
        if (!Array.isArray(r.points) || r.points.length === 0) continue;
        const pts: TerrainPaintPoint[] = [];
        for (const p of r.points) {
          const pt = p as { x?: unknown; y?: unknown } | null;
          if (pt && Number.isFinite(Number(pt.x)) && Number.isFinite(Number(pt.y))) {
            pts.push({ x: Math.round(Number(pt.x)), y: Math.round(Number(pt.y)) });
          }
        }
        if (pts.length === 0) continue;
        const id = typeof r.id === 'string' && r.id.length > 0 ? r.id : `tp_${++maxNum}`;
        const m = /^tp_(\d+)$/.exec(id);
        if (m) maxNum = Math.max(maxNum, Number(m[1]));
        const stroke: TerrainPaintStroke = {
          id,
          material: rawMaterial as TerrainPaintMaterial,
          radius: Phaser.Math.Clamp(Math.round(Number(r.radius) || 80), 16, 480),
          softness: r.softness === 'hard' ? 'hard' : 'soft',
          clipWater: r.clipWater !== false,
          points: pts,
        };
        this.paintStrokes.push(stroke);
      }
    }
    this.nextPaintId = Math.max(this.nextPaintId, maxNum + 1);
    this.rebuildPaintGrid();
  }

  /** Returns the topmost painted surface material at world position (x, y), or null if unpainted. */
  public getPaintedMaterialAt(x: number, y: number): TerrainPaintMaterial | null {
    if (this.paintStrokes.length === 0) return null;
    const key = `${Math.floor(x / CHUNK)}_${Math.floor(y / CHUNK)}`;
    const list = this.paintGrid.get(key);
    if (!list || list.length === 0) return null;

    let cachedWater: boolean | null = null;
    for (let i = list.length - 1; i >= 0; i--) {
      const s = list[i];
      const rSq = s.radius * s.radius;
      if (pointToPolylineDistSq(x, y, s.points) > rSq) continue;
      if (s.clipWater && !isWaterPaintMaterial(s.material)) {
        if (cachedWater === null) cachedWater = this.isWater(x, y);
        if (cachedWater) continue;
      }
      return s.material;
    }
    return null;
  }

  /** Surface grip factor from painted terrain at (x, y), or 0 when unpainted. */
  public paintedGripAt(x: number, y: number): number {
    const mat = this.getPaintedMaterialAt(x, y);
    return mat ? TERRAIN_PAINT_MAP[mat].grip : 0;
  }

  /** Original RigWorld island dimensions (kept intact so existing terrain/hubs stay 100% preserved). */
  public static get ORIG_W() { return 13824; }
  public static get ORIG_H() { return 10240; }
  /** Expanded archipelago continent + 5 offshore islands bounds. */
  public static get WORLD_MIN_X() { return -15360; }
  public static get WORLD_MIN_Y() { return -15360; }
  public static get WORLD_W() { return 34816; }
  public static get WORLD_H() { return 29696; }
  public static get WORLD_SPAN_W() { return WorldTerrain.WORLD_W - WorldTerrain.WORLD_MIN_X; }
  public static get WORLD_SPAN_H() { return WorldTerrain.WORLD_H - WorldTerrain.WORLD_MIN_Y; }

  // ======================================================================
  // NOISE (seeded, deterministic)
  // ======================================================================

  private hash(ix: number, iy: number): number {
    let h = ix * 374761393 + iy * 668265263 + this.seed * 2246822519;
    h = (h ^ (h >>> 13)) * 1274126177;
    h = h ^ (h >>> 16);
    return (h >>> 0) / 4294967295;
  }

  private smooth(t: number): number {
    return t * t * (3 - 2 * t);
  }

  private valueNoise(x: number, y: number): number {
    const ix = Math.floor(x), iy = Math.floor(y);
    const fx = this.smooth(x - ix), fy = this.smooth(y - iy);
    const a = this.hash(ix, iy), b = this.hash(ix + 1, iy);
    const c = this.hash(ix, iy + 1), d = this.hash(ix + 1, iy + 1);
    return Phaser.Math.Linear(Phaser.Math.Linear(a, b, fx), Phaser.Math.Linear(c, d, fx), fy);
  }

  private fbm(x: number, y: number, octaves = 4): number {
    let amp = 0.5, freq = 1, sum = 0, norm = 0;
    for (let i = 0; i < octaves; i++) {
      sum += amp * this.valueNoise(x * freq, y * freq);
      norm += amp;
      amp *= 0.5;
      freq *= 2;
    }
    return sum / norm;
  }

  private ellipseMetric(x: number, y: number, cx: number, cy: number, rx: number, ry: number): number {
    const d = Math.hypot((x - cx) / rx, (y - cy) / ry);
    return (1 - d) * Math.min(rx, ry);
  }

  private capsuleMetric(x: number, y: number, ax: number, ay: number, bx: number, by: number, radius: number): number {
    const dx = bx - ax;
    const dy = by - ay;
    const l2 = dx * dx + dy * dy;
    const t = l2 > 0 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l2)) : 0;
    return radius - Math.hypot(x - (ax + t * dx), y - (ay + t * dy));
  }

  // ======================================================================
  // LAND SHAPE (organic island + complete 360° NW Mountain Range & Foothills)
  // ======================================================================

  /**
   * Distance-to-shore metric: seamless organic union of original RigWorld [0..13824, 0..10240],
   * the complete 360° Serra dos Ventos massif (with full North & West back-slopes),
   * the Cordilheira Norte foothills sweeping east to Estaleiro Logístico,
   * the Costa Atlântica foothills sweeping south to Centro Histórico,
   * and small scenic rocky islets in the outer bays.
   */
  public coastMetric(x: number, y: number): number {
    // Guaranteed-land patches (4 original coastal hubs on the main island)
    for (const p of this.landPatches) {
      if (x >= p.x0 && x <= p.x1 && y >= p.y0 && y <= p.y1) return 1000;
    }
    const wiggle = (this.fbm(x * 0.0016, y * 0.0016, 3) - 0.5) * 380;
    const fineWiggle = (this.fbm(x * 0.0042 + 19, y * 0.0042 + 7, 2) - 0.5) * 120;

    // 1. Original main island [0..ORIG_W, 0..ORIG_H]
    const dx1 = Math.min(x, WorldTerrain.ORIG_W - x);
    const dy1 = Math.min(y, WorldTerrain.ORIG_H - y);
    const d1 = Math.min(dx1, dy1);
    const corner1 = Math.hypot(Math.max(0, 900 - dx1), Math.max(0, 900 - dy1));
    const mainBase = d1 - corner1 * 0.35;

    // 2. Complete Serra dos Ventos Alpine Massif (full N & W back-slopes inside [-6144..-5120])
    const massifCore = this.ellipseMetric(x, y, -2950, -2050, 2550, 2450);
    const massifSummitCape = this.ellipseMetric(x, y, -3520, -3080, 1980, 1520);
    const massifSerraria = this.ellipseMetric(x, y, -2450, -350, 1850, 1380);
    const nwCape = smoothMax(smoothMax(massifCore, massifSummitCape, 380), massifSerraria, 380);

    // 3. Cordilheira Norte / Montes do Norte — rolling northern foothills curving east to Estaleiro
    const northRidgeW = this.capsuleMetric(x, y, -1650, -2300, 2750, -1850, 1460);
    const northRidgeE = this.capsuleMetric(x, y, 2750, -1850, 7450, -680, 1280);
    const northNeck = this.capsuleMetric(x, y, -900, -450, 3456, -150, 950);
    const northFoothills = smoothMax(smoothMax(northRidgeW, northRidgeE, 360), northNeck, 340);

    // 4. Costa Atlântica Oeste — rolling western coastal hills curving south to Centro Histórico
    const westUpper = this.capsuleMetric(x, y, -2250, -200, -1950, 2950, 1380);
    const westNeck = this.capsuleMetric(x, y, -1250, 1200, 350, 3072, 1180);
    const westLower = this.capsuleMetric(x, y, -1950, 2950, -1050, 6550, 1180);
    const westJoin = this.capsuleMetric(x, y, -1050, 6550, 520, 7168, 920);
    const westFoothills = smoothMax(
      smoothMax(smoothMax(westUpper, westNeck, 360), westLower, 360),
      westJoin,
      360,
    );

    // 5. NE Terras Geladas / Pico Branco (Snow & Ice expansion, ~17,400 × 9,600 px)
    const snowCore = this.ellipseMetric(x, y, 22400, -400, 8200, 4600);
    const snowNorthCape = this.ellipseMetric(x, y, 24600, -2400, 5600, 2900);
    const snowJoin = this.capsuleMetric(x, y, 12600, 1400, 17400, 1100, 2600);
    const snowSouthLobe = this.ellipseMetric(x, y, 19800, 1850, 5400, 2250);
    const snowMass = smoothMax(
      smoothMax(smoothMax(snowCore, snowNorthCape, 520), snowJoin, 520),
      snowSouthLobe,
      480,
    );

    // 6. SE Deserto Dourado / Cânion Vermelho (Desert expansion, ~17,400 × 9,400 px)
    const desertCore = this.ellipseMetric(x, y, 22400, 9900, 8200, 4500);
    const desertSouthCape = this.ellipseMetric(x, y, 24400, 11800, 5600, 2700);
    const desertJoin = this.capsuleMetric(x, y, 12600, 7900, 17400, 8200, 2500);
    const desertNorthLobe = this.ellipseMetric(x, y, 20000, 7400, 5200, 2100);
    const desertMass = smoothMax(
      smoothMax(smoothMax(desertCore, desertSouthCape, 520), desertJoin, 520),
      desertNorthLobe,
      480,
    );

    // 7. Eastern Rocky Highland Pass connecting Snow (N) and Desert (S) inland of the eastern fjord
    const eastPass = this.capsuleMetric(x, y, 15800, 2400, 15800, 7200, 2200);

    // 8. Southern Downtown New York Metropolitan Peninsula (~50% of original main island area)
    const dtCoreX = Math.min(x - 1950, 11850 - x);
    const dtCoreY = Math.min(y - 9850, 16950 - y);
    const dtRect = Math.min(dtCoreX, dtCoreY);
    const dtCorner = Math.hypot(Math.max(0, 720 - dtCoreX), Math.max(0, 720 - dtCoreY));
    const dtPeninsula = dtRect - dtCorner * 0.34;
    const dtBatterySouth = this.ellipseMetric(x, y, 6850, 16650, 4100, 1080);
    const dtNeck = this.capsuleMetric(x, y, 3200, 10200, 10200, 10200, 1320);
    const downtownMass = smoothMax(smoothMax(dtPeninsula, dtBatterySouth, 420), dtNeck, 420);

    // Smooth organic union of all landmass lobes (no 90° rectangular cuts)
    let land = smoothMax(mainBase, nwCape, 480);
    land = smoothMax(land, northFoothills, 440);
    land = smoothMax(land, westFoothills, 440);
    land = smoothMax(land, snowMass, 560);
    land = smoothMax(land, desertMass, 560);
    land = smoothMax(land, eastPass, 480);
    land = smoothMax(land, downtownMass, 460);

    // Eastern Fjord separating the outer NE Snow coast from the outer SE Desert coast
    if (x > 18400 && y > 3400 && y < 6400) {
      const fjordCarve = this.capsuleMetric(x, y, 19400, 4850, 31600, 4850, 860);
      if (fjordCarve > 0) {
        land -= fjordCarve * 1.45;
      }
    }

    // Organic outer-edge ocean margin guard so land never touches the rectangular canvas border
    const edgeX = Math.min(x - WorldTerrain.WORLD_MIN_X, WorldTerrain.WORLD_W - x);
    const edgeY = Math.min(y - WorldTerrain.WORLD_MIN_Y, WorldTerrain.WORLD_H - y);
    const outerEdgeGuard = (x < 0 || y < 0 || x > WorldTerrain.ORIG_W || y > WorldTerrain.ORIG_H)
      ? smoothstep(520, 140, Math.min(edgeX, edgeY)) * 1100
      : 0;

    // 9. Scenic offshore rocky islets in the outer bays (including Liberty Islet off South Downtown)
    const isletNE1 = this.ellipseMetric(x, y, 10550, -2550, 640, 340);
    const isletNE2 = this.ellipseMetric(x, y, 11420, -2050, 260, 190);
    const isletW1 = this.ellipseMetric(x, y, -4780, 1520, 310, 230);
    const isletArctic = this.ellipseMetric(x, y, 29400, -4550, 520, 310);
    const isletFjord = this.ellipseMetric(x, y, 25400, 4850, 360, 210);
    const isletDesert = this.ellipseMetric(x, y, 29400, 13800, 540, 300);
    const isletLiberty = this.ellipseMetric(x, y, 4250, 17900, 360, 270);
    const islets = Math.max(
      isletNE1,
      isletNE2,
      isletW1,
      isletArctic,
      isletFjord,
      isletDesert,
      isletLiberty,
    );

    // 9b. Ilha Atlântica — offshore ocean island in SW open sea (reachable exclusively by Ro-Ro Ferry)
    const atlanticCore = this.ellipseMetric(x, y, -2250, 14400, 1980, 1620);
    const atlanticQuayNose = this.capsuleMetric(x, y, -1100, 14400, -340, 14400, 320);
    const atlanticIsland = smoothMax(atlanticCore, atlanticQuayNose, 280);

    // 9c. Ilha Glacial (Snow & Ice Mega-Island, >3.6x Ilha Atlântica — Far North Ocean)
    const frostCore = this.ellipseMetric(x, y, 8900, -11200, 3750, 2950);
    const frostEastCape = this.ellipseMetric(x, y, 11700, -11400, 1550, 1300);
    const frostQuayNose = this.capsuleMetric(x, y, 8900, -8600, 8900, -7920, 360);
    const frostIsland = smoothMax(smoothMax(frostCore, frostEastCape, 420), frostQuayNose, 320);

    // 9d. Ilha do Saara (Desert & Red Canyon Mega-Island, >3.7x Ilha Atlântica — Far South-East Ocean)
    const dunesCore = this.ellipseMetric(x, y, 23500, 22100, 3850, 2950);
    const dunesWestCape = this.ellipseMetric(x, y, 20500, 22450, 1550, 1300);
    const dunesQuayNose = this.capsuleMetric(x, y, 23500, 19500, 23500, 18820, 360);
    const dunesIsland = smoothMax(smoothMax(dunesCore, dunesWestCape, 420), dunesQuayNose, 320);

    // 9e. Ilha Esmeralda (Forest & Highland Mega-Island, >3.65x Ilha Atlântica — Far West Ocean)
    const emeraldCore = this.ellipseMetric(x, y, -10550, 4900, 3750, 3000);
    const emeraldNorthCape = this.ellipseMetric(x, y, -11450, 2650, 1600, 1250);
    const emeraldQuayNose = this.capsuleMetric(x, y, -7300, 4900, -6620, 4900, 360);
    const emeraldIsland = smoothMax(smoothMax(emeraldCore, emeraldNorthCape, 420), emeraldQuayNose, 320);

    // 9f. Ilha Sul / Arquipélago Sul (Port, Urban & Farmland Mega-Island, >3.7x Ilha Atlântica — Far South Ocean)
    const southCore = this.ellipseMetric(x, y, 6300, 25250, 3850, 2950);
    const southEastCape = this.ellipseMetric(x, y, 9150, 25450, 1550, 1250);
    const southQuayNose = this.capsuleMetric(x, y, 6300, 22650, 6300, 21970, 360);
    const southIsland = smoothMax(smoothMax(southCore, southEastCape, 420), southQuayNose, 320);

    const combined = Math.max(
      land - outerEdgeGuard,
      islets,
      atlanticIsland,
      frostIsland,
      dunesIsland,
      emeraldIsland,
      southIsland,
    );
    const applyFine = x < 0 || y < 0 || x > WorldTerrain.ORIG_W || y > WorldTerrain.ORIG_H;
    return combined + wiggle + (applyFine ? fineWiggle : 0);
  }

  public isWater(x: number, y: number): boolean {
    return this.coastMetric(x, y) < 40;
  }

  public isBeach(x: number, y: number): boolean {
    const m = this.coastMetric(x, y);
    return m >= 40 && m < 130;
  }

  // ======================================================================
  // MOUNTAIN ELEVATION HEIGHTFIELD (Serra dos Ventos + Pico Branco + Mesas)
  // ======================================================================

  /**
   * Continuous elevation in metres:
   * - Strictly 0m across all of original RigWorld (50..13400, 50..10190).
   * - 640m flat summit plateau at Parque Eólico (-3350, -2950) + Serraria (210m).
   * - Pico Branco (NE Snow, ~440m) with flat Base Ártica & Frozen Glacial Lake basin (0m).
   * - Red Canyon Mesas (SE Desert, ~195m flat plateaus) with flat Oásis do Deserto (0m).
   */
  public elevationAt(x: number, y: number): number {
    // Fast-path: original RigWorld island, Southern Downtown peninsula, Ilha Atlântica & Ilha Sul stay flat at 0m
    if (x >= 50 && x <= 13400 && y >= 50 && y <= 19400) return 0;
    if (x < 900 && x > -5200 && y > 11200 && y < 17600) return 0;
    if (y > 20200 && x > 1000 && x < 13000) return 0;

    // Offshore Mega-Island #1: Ilha Glacial (Far North Snow Island — polar ridge in West, flat port/lake/hub)
    if (y < -6600 && x > 3600 && x < 14800) {
      const peakDist = Math.hypot((x - 6750) / 1850, (y - (-11600)) / 1450);
      let ih = 255 * (1 - smoothstep(0.18, 1.08, peakDist));
      const flatHub = 1 - smoothstep(1000, 1850, Math.hypot(x - 8900, y - (-9600)));
      const flatLake = 1 - smoothstep(0.8, 1.15, Math.hypot((x - 10300) / 1700, (y - (-11800)) / 1100));
      ih *= (1 - Math.max(flatHub, flatLake));
      if (ih <= 0.2) return 0;
      const coastTaper = smoothstep(50, 520, this.coastMetric(x, y));
      return Math.max(0, ih * coastTaper);
    }

    // Offshore Mega-Island #2: Ilha do Saara (Far SE Desert Island — red canyon mesas in West, flat oasis/hub)
    if (y > 17400 && x > 17600) {
      const mesaDist = Math.hypot((x - 20850) / 2050, (y - 22450) / 1450);
      let ih = 185 * (1 - smoothstep(0.42, 1.04, mesaDist));
      const flatHub = 1 - smoothstep(1050, 1850, Math.hypot(x - 23500, y - 20600));
      const flatOasis = 1 - smoothstep(900, 1650, Math.hypot(x - 24500, y - 22700));
      ih *= (1 - Math.max(flatHub, flatOasis));
      if (ih <= 0.2) return 0;
      const coastTaper = smoothstep(50, 520, this.coastMetric(x, y));
      return Math.max(0, ih * coastTaper);
    }

    // Offshore Mega-Island #3: Ilha Esmeralda (Far West Forest/Highlands Island — western crest, flat port/hub)
    if (x < -5600 && y > 400 && y < 9400) {
      const ridgeDist = Math.hypot((x - (-11900)) / 1950, (y - 4950) / 1650);
      let ih = 285 * (1 - smoothstep(0.22, 1.10, ridgeDist));
      const flatHub = 1 - smoothstep(1050, 1950, Math.hypot(x - (-8550), y - 4900));
      ih *= (1 - flatHub);
      if (ih <= 0.2) return 0;
      const coastTaper = smoothstep(50, 520, this.coastMetric(x, y));
      return Math.max(0, ih * coastTaper);
    }

    // Eastern Continent Elevation (Pico Branco snow peaks + Desert Red Canyon Mesas + Pass)
    if (x > 13400) {
      const eastMask = smoothstep(13400, 14650, x);
      if (eastMask <= 0.0005) return 0;

      // NE Snow Peaks (north of Base Ártica & glacial lake)
      const picoDist = Math.hypot((x - 26200) / 2900, (y - (-2950)) / 1850);
      const picoAlt = 440 * (1 - smoothstep(0.20, 1.12, picoDist));

      const snowWestDist = Math.hypot((x - 19000) / 2400, (y - (-3400)) / 1450);
      const snowWestAlt = 265 * (1 - smoothstep(0.18, 1.08, snowWestDist));

      // SE Desert Sandstone Mesas (flat-topped canyon plateaus)
      const mesaEDist = Math.hypot((x - 26800) / 2600, (y - 8000) / 1650);
      const mesaEProfile = 1 - smoothstep(0.45, 1.02, mesaEDist);
      const mesaEAlt = 205 * mesaEProfile;

      const mesaSDist = Math.hypot((x - 18600) / 2300, (y - 12900) / 1450);
      const mesaSProfile = 1 - smoothstep(0.42, 1.02, mesaSDist);
      const mesaSAlt = 175 * mesaSProfile;

      // Central Rocky Pass Ridge between Snow and Desert
      const passDist = Math.hypot((x - 16000) / 1650, (y - 4850) / 1200);
      const passAlt = 92 * (1 - smoothstep(0.15, 1.05, passDist));

      let eh = smoothMax(picoAlt, snowWestAlt, 50);
      eh = smoothMax(eh, mesaEAlt, 40);
      eh = smoothMax(eh, mesaSAlt, 40);
      eh = smoothMax(eh, passAlt, 30);

      // Keep operational zones strictly flat: Base Ártica, Frozen Glacial Lake, Oásis do Deserto
      const arcticFlat = 1 - smoothstep(900, 1850, Math.hypot(x - 22600, y - (-1400)));
      const lakeFlat = 1 - smoothstep(0.82, 1.18, Math.hypot((x - 21400) / 2650, (y - 1250) / 1380));
      const oasisFlat = 1 - smoothstep(950, 1950, Math.hypot(x - 22600, y - 10800));
      const flatKeep = Math.max(arcticFlat, lakeFlat, oasisFlat);
      eh *= (1 - flatKeep);

      if (eh <= 0.2) return 0;
      const noise = (this.fbm(x * 0.0013 + 31, y * 0.0013 + 17, 3) - 0.5) * 32;
      const onMesaTop = Math.max(smoothstep(0.55, 0.35, mesaEDist), smoothstep(0.52, 0.32, mesaSDist));
      eh = Math.max(0, eh + noise * (1 - onMesaTop) * Math.min(1, eh / 100));

      const coastTaper = smoothstep(50, 560, this.coastMetric(x, y));
      return Math.max(0, eh * coastTaper * eastMask);
    }

    // Smooth boundary mask ensuring zero elevation bleed into original RigWorld (x >= 0, y >= 0)
    const westMask = smoothstep(50, -480, x);
    const northMask = smoothstep(50, -460, y);
    const cornerGuard = 1 - smoothstep(-280, 45, x) * smoothstep(-280, 45, y);
    const extMask = Math.max(westMask, northMask) * cornerGuard;
    if (extMask <= 0.0005) return 0;

    // 1. Summit Massif — Parque Eólico do Cume centered at (-3350, -2950)
    const sx = (x - (-3350)) / 2450;
    const sy = (y - (-2950)) / 1850;
    const sDist = Math.hypot(sx, sy);
    const summitProfile = 1 - smoothstep(0.32, 1.18, sDist);
    const summitAlt = 640 * summitProfile;

    // 2. Mid-Mountain Timber Bench — Zona de Madeireiros centered at (-2350, -550)
    const tx = (x - (-2350)) / 1380;
    const ty = (y - (-550)) / 980;
    const tDist = Math.hypot(tx, ty);
    const timberProfile = 1 - smoothstep(0.42, 1.15, tDist);
    const timberAlt = 210 * timberProfile;

    // 3. Connecting Mountain Spine Ridge between Timber Bench and Summit Switchbacks
    const rx = (x - (-2300)) / 1750;
    const ry = (y - (-1750)) / 1150;
    const rDist = Math.hypot(rx, ry);
    const ridgeAlt = 390 * (1 - smoothstep(0.18, 1.12, rDist));

    // 4. Complete Northern & Western Alpine Back-Slopes (no sudden mountain cut-off!)
    const nPeakDist = Math.hypot((x - (-2550)) / 1850, (y - (-3920)) / 1150);
    const northCrestAlt = 465 * (1 - smoothstep(0.12, 1.05, nPeakDist));

    const wSpurDist = Math.hypot((x - (-4580)) / 1350, (y - (-2350)) / 1550);
    const westSpurAlt = 410 * (1 - smoothstep(0.14, 1.05, wSpurDist));

    // 5. Cordilheira Norte — Eastern mountain tail tapering gently toward Estaleiro Logístico
    const ne1Dist = Math.hypot((x - 1350) / 2150, (y - (-2080)) / 1220);
    const ne1Alt = 295 * (1 - smoothstep(0.10, 1.08, ne1Dist));

    const ne2Dist = Math.hypot((x - 4350) / 2250, (y - (-1620)) / 1120);
    const ne2Alt = 195 * (1 - smoothstep(0.10, 1.08, ne2Dist));

    const ne3Dist = Math.hypot((x - 6850) / 1650, (y - (-880)) / 860);
    const ne3Alt = 105 * (1 - smoothstep(0.10, 1.08, ne3Dist));

    // 6. Costa Atlântica Oeste — Southern mountain tail tapering gently toward Centro Histórico
    const sw1Dist = Math.hypot((x - (-2050)) / 1450, (y - 1950) / 1680);
    const sw1Alt = 185 * (1 - smoothstep(0.12, 1.08, sw1Dist));

    const sw2Dist = Math.hypot((x - (-1720)) / 1220, (y - 4450) / 1850);
    const sw2Alt = 130 * (1 - smoothstep(0.12, 1.08, sw2Dist));

    const sw3Dist = Math.hypot((x - (-1050)) / 920, (y - 6350) / 1150);
    const sw3Alt = 70 * (1 - smoothstep(0.12, 1.08, sw3Dist));

    // Smooth union of all geological formations
    let h = smoothMax(summitAlt, timberAlt, 55);
    h = smoothMax(h, ridgeAlt, 65);
    h = smoothMax(h, northCrestAlt, 60);
    h = smoothMax(h, westSpurAlt, 55);
    h = smoothMax(h, ne1Alt, 50);
    h = smoothMax(h, ne2Alt, 45);
    h = smoothMax(h, ne3Alt, 35);
    h = smoothMax(h, sw1Alt, 45);
    h = smoothMax(h, sw2Alt, 40);
    h = smoothMax(h, sw3Alt, 30);

    // Subtle natural rock undulations (suppressed on flat operational plateaus so yards & docks stay level)
    const onSummitPlateau = smoothstep(0.46, 0.30, sDist);
    const onTimberPlateau = smoothstep(0.56, 0.38, tDist);
    const plateauFlatness = Math.max(onSummitPlateau, onTimberPlateau);
    const ridgeNoise = (this.fbm(x * 0.0014 + 13, y * 0.0014 + 29, 3) - 0.5) * 44;
    h = Math.max(0, h + ridgeNoise * (1 - plateauFlatness) * Math.min(1, h / 120));

    // Clamp crisp flat plateaus for Wind Farm Summit (640m) and Timber Yard (210m)
    if (onSummitPlateau > 0.01) {
      h = Phaser.Math.Linear(h, 640, onSummitPlateau);
    }
    if (onTimberPlateau > 0.01) {
      h = Phaser.Math.Linear(h, 210, onTimberPlateau);
    }

    // Natural coastal slope taper so mountain flanks descend gracefully to sea level at every shoreline
    if (plateauFlatness < 0.99) {
      const coastTaper = smoothstep(45, 540, this.coastMetric(x, y));
      const effectiveTaper = Phaser.Math.Linear(coastTaper, 1, plateauFlatness);
      h *= effectiveTaper;
    }

    return Math.max(0, h * extMask);
  }

  /**
   * Maps metres-per-world-pixel to realistic highway grade (m/m), accounting for
   * 2D horizontal map compression (~2.4m alpine map distance per pixel).
   * Yields ~8–15% grades on the Serpentina switchbacks and ~17% on the dirt shortcut.
   */
  public static readonly ALPINE_GRADE_SCALE = 0.42;

  /**
   * Computes altitude and analytical slope gradient at world position (x, y).
   */
  public slopeAt(x: number, y: number): TerrainSlopeSample {
    const alt = this.elevationAt(x, y);
    if (alt <= 0.1 && x > -200 && x < 13350 && y > -200 && y < 10190) {
      return { altitudeM: 0, dhdx: 0, dhdy: 0, slopePercent: 0 };
    }
    const eps = 24;
    const hx1 = this.elevationAt(x + eps, y);
    const hx0 = this.elevationAt(x - eps, y);
    const hy1 = this.elevationAt(x, y + eps);
    const hy0 = this.elevationAt(x, y - eps);
    const dhdx = (hx1 - hx0) / (2 * eps);
    const dhdy = (hy1 - hy0) / (2 * eps);
    const gradeMag = Math.hypot(dhdx, dhdy) * WorldTerrain.ALPINE_GRADE_SCALE;
    return {
      altitudeM: alt,
      dhdx,
      dhdy,
      slopePercent: gradeMag * 100,
    };
  }

  // ======================================================================
  // BIOME REGIONS
  // ======================================================================

  /** High-level climate/biome classification used by physics, weather, and HUD. */
  public biomeAt(x: number, y: number): WorldBiome {
    // Offshore Mega-Islands explicit biomes
    if (y < -6600 && x > 3600 && x < 14800) return 'snow';
    if (y > 17400 && x > 17600) return 'desert';
    if (y > 20200 && x > 1000 && x < 13000) return 'temperate';
    if (x < -5600 && y > 400 && y < 9400) return this.elevationAt(x, y) >= 55 ? 'alpine' : 'temperate';
    if (x < 900 && x > -5200 && y > 11200 && y < 17600) return 'temperate';

    if (x > 13000) {
      const xShift = (this.fbm(x * 0.00055 + 11, y * 0.00055 + 23, 3) - 0.5) * 950;
      const ySplit = 4850 + (this.fbm(x * 0.0005 + 51, y * 0.0005 + 17, 3) - 0.5) * 880;
      if (x + xShift >= 14500) {
        return y < ySplit ? 'snow' : 'desert';
      }
    }
    if (this.elevationAt(x, y) >= 55 || x < -100 || y < -100) return 'alpine';
    return 'temperate';
  }

  /**
   * Region id:
   * 0 grass, 1 forest, 2 farmland, 3 urban, 4 industrial, 5 historic, 6 port,
   * 7 alpine pine / logging forest, 8 alpine rock / scree, 9 alpine summit plateau,
   * 10 frosted tundra (snow transition), 11 deep snowfields, 12 frozen glacial ice lake,
   * 13 arid savanna/steppe (desert transition), 14 golden desert dunes,
   * 15 red sandstone canyon mesa, 16 desert oasis
   */
  public regionAt(x: number, y: number): number {
    // Offshore Mega-Island #1: Ilha Glacial (Snowfields, Glacial Ice Lake, Polar Harbor)
    if (y < -6600 && x > 3600 && x < 14800) {
      const alt = this.elevationAt(x, y);
      if (y > -8900 && Math.abs(x - 8900) < 1100) return 10; // Frosted polar harbor apron
      const lakeNoise = (this.fbm(x * 0.0015 + 13, y * 0.0015 + 29, 3) - 0.5) * 0.24;
      if (Math.hypot((x - 10300) / 1600, (y - (-11800)) / 980) + lakeNoise < 1.0) return 12; // Frozen glacial lake
      if (alt >= 210) return 12;
      return 11; // Deep snowfields
    }

    // Offshore Mega-Island #2: Ilha do Saara (Golden Dunes, Red Sandstone Mesas, Desert Oasis)
    if (y > 17400 && x > 17600) {
      const alt = this.elevationAt(x, y);
      const oasisNoise = (this.fbm(x * 0.0017 + 7, y * 0.0017 + 41, 2) - 0.5) * 260;
      if (Math.hypot(x - 24500, y - 22700) + oasisNoise < 1150) return 16; // Lush island oasis
      if (alt >= 55) return 15; // Red sandstone mesa plateau
      const canyonNoise = this.fbm(x * 0.0009 + 19, y * 0.0009 + 53, 3);
      if (canyonNoise > 0.64) return 15;
      if (y < 19900 && Math.abs(x - 23500) < 1150) return 13; // Hard-packed desert port roadbed
      return 14; // Golden desert dunes
    }

    // Offshore Mega-Island #3: Ilha Esmeralda (Lush Forest, Alpine Highlands, Harbor)
    if (x < -5600 && y > 400 && y < 9400) {
      const alt = this.elevationAt(x, y);
      if (alt >= 220) return 8; // Highland basalt crest
      if (alt >= 55) return 7; // Emerald alpine pine forest
      if (x > -8100 && Math.abs(y - 4900) < 1200) return 6; // Eastern ferry harbor & sawmill port
      const forestPatch = this.fbm(x * 0.0012 + 31, y * 0.0012 + 11, 3);
      return forestPatch > 0.45 ? 1 : 0;
    }

    // Offshore Mega-Island #4: Ilha Sul (Deep-Water Port, Urban Boulevard, Industrial Cape & Farmland)
    if (y > 20200 && x > 1000 && x < 13000) {
      if (y < 23400 && Math.abs(x - 6300) < 1500) return 6; // Northern ferry port
      if (x > 8000 && y > 24000 && y < 26800) return 4; // Eastern industrial refinery cape
      if (x > 4600 && x < 7600 && y > 23600 && y < 25800) return 3; // Central urban town
      if (y > 25800 && x > 3800 && x < 8400) return 2; // Southern agricultural valley
      const f = this.fbm(x * 0.0012 + 43, y * 0.0012 + 19, 3);
      return f > 0.56 ? 1 : 0;
    }

    // Eastern expansion biomes (smooth organic noise-perturbed landscape transitions)
    if (x > 12500) {
      const xShift = (this.fbm(x * 0.00055 + 11, y * 0.00055 + 23, 3) - 0.5) * 950;
      const effX = x + xShift;
      if (effX >= 13200) {
        const ySplit = 4850 + (this.fbm(x * 0.0005 + 51, y * 0.0005 + 17, 3) - 0.5) * 880;
        const alt = this.elevationAt(x, y);

        if (y < ySplit) {
          // North-East: Terras Geladas (Tundra transition -> Deep Snow -> Glacial Lake)
          const passBand = y > ySplit - 680 && x < 18600;
          if (effX < 15950 || passBand) {
            return alt >= 75 ? 8 : 10; // Frosted tundra & rocky alpine pass transition
          }
          // Frozen Glacial Lake basin around (21400, 1250)
          const lakeNoise = (this.fbm(x * 0.0014 + 5, y * 0.0014 + 41, 3) - 0.5) * 0.24;
          const lakeDist = Math.hypot((x - 21400) / 2350, (y - 1250) / 1120) + lakeNoise;
          if (lakeDist < 1.0) return 12;
          // High glacial ice sheet cap on Pico Branco crest
          if (alt >= 355) return 12;
          return 11;
        } else {
          // South-East: Deserto Dourado (Savanna transition -> Golden Dunes -> Canyon Mesa -> Oasis)
          const oasisNoise = (this.fbm(x * 0.0018 + 9, y * 0.0018 + 31, 2) - 0.5) * 280;
          if (Math.hypot(x - 22600, y - 10800) + oasisNoise < 1080) {
            return 16; // Lush green Oásis do Deserto
          }
          const passBand = y < ySplit + 680 && x < 18600;
          if (effX < 15950 || passBand) {
            return alt >= 75 ? 15 : 13; // Dry ochre savanna / canyon transition
          }
          if (alt >= 65) return 15; // Red sandstone canyon mesa plateaus
          const canyonPatch = this.fbm(x * 0.00085 + 61, y * 0.00085 + 19, 3);
          if (canyonPatch > 0.65 && x > 16800) return 15;
          return 14; // Golden sand dunes
        }
      }
    }

    // Mountain biomes driven by altitude in Serra dos Ventos & foothills
    const alt = this.elevationAt(x, y);
    if (alt >= 520) return 9; // Summit wind-farm granite & frost plateau
    if (alt >= 300) return 8; // Exposed alpine rock & scree slopes
    if (alt >= 55) return 7;  // Alpine conifer & foothill forest belt

    // Port (NW coastal strip of original island)
    if (x >= -120 && x < 2800 && y >= -120 && y < 2100) return 6;
    // Shipyard (NE)
    if (x > 7400 && x < 10600 && y >= 0 && y < 1700) return 4;
    // Industrial (SE of original island)
    if (x > 9200 && x < 13400 && y > 6900 && y < 10300) return 4;
    // Southern Downtown New York Metropolitan District (dense urban pavement, zero rural trees)
    if (x >= 1300 && x <= 12800 && y >= 9950) return 3;
    // Historic (SW)
    if (x >= 0 && x < 2600 && y > 7200) return 5;
    // Urban centre band
    if (x > 3600 && x < 8200 && y > 2400 && y < 7600) return 3;
    // Farmland belt south of centre
    if (y > 7400 && x > 2600 && x < 9200) return 2;
    // Offshore Ilha Atlântica (SW ocean — temperate harbor, lighthouse village & green coastal interior)
    if (x < 900 && y > 11200) {
      if (x > -960 && y > 13700 && y < 15100) return 6; // Ferry harbor quay
      if (x < -3050 && y > 13600 && y < 15200) return 5; // Western lighthouse cape
      const islandForest = this.fbm(x * 0.0014 + 23, y * 0.0014 + 67, 3);
      return islandForest > 0.54 ? 1 : 0;
    }
    // Foothills of Serra dos Ventos (x < 0 || y < 0): dense pine forest
    if (x < -100 || y < -100) return 7;
    // Forest patches on the remaining countryside (noise-driven)
    const f = this.fbm(x * 0.0011 + 37, y * 0.0011 + 91, 3);
    if (f > 0.62) return 1;
    return 0;
  }

  // ======================================================================
  // CHUNK RENDERING
  // ======================================================================

  /** Makes sure every chunk intersecting the view exists; evicts distant ones.
   *  Chunk *painting* is expensive (~10ms each), so at most ONE chunk is built
   *  per frame — the rest queue up and materialize over the following frames. */
  public updateView(view: Phaser.Geom.Rectangle) {
    const c0x = Math.floor(view.x / CHUNK), c1x = Math.floor((view.x + view.width) / CHUNK);
    const c0y = Math.floor(view.y / CHUNK), c1y = Math.floor((view.y + view.height) / CHUNK);

    // Extreme zoom-out guard: never try to build hundreds of chunks at once —
    // the flat overview image (built once) shows the island shape instead.
    const count = (c1x - c0x + 1) * (c1y - c0y + 1);
    if (count > 80) {
      this.evictAll();
      this.lastViewBoundsKey = 'overview';
      if (this.overviewImg) {
        this.overviewImg.setVisible(true).setLighting(this.lightingEnabled);
      }
      return;
    }

    const boundsKey = `${c0x}_${c1x}_${c0y}_${c1y}`;
    const boundsChanged = boundsKey !== this.lastViewBoundsKey;

    let allVisibleReady = true;
    if (boundsChanged || this.queue.size > 0) {
      for (let cy = c0y; cy <= c1y; cy++) {
        for (let cx = c0x; cx <= c1x; cx++) {
          const key = `${cx}_${cy}`;
          if (!this.chunks.has(key)) {
            this.queue.add(key);
            allVisibleReady = false;
          }
        }
      }
    }

    // Flush coalesced paint-dirty chunks (bounded per frame so rapid brush drags never stutter)
    if (this.dirtyChunks.size > 0) {
      let rebuiltThisFrame = 0;
      const MAX_DIRTY_PER_FRAME = 2;
      for (const key of Array.from(this.dirtyChunks)) {
        const sep = key.indexOf('_');
        const cx = Number(key.slice(0, sep));
        const cy = Number(key.slice(sep + 1));
        const inView = cx >= c0x && cx <= c1x && cy >= c0y && cy <= c1y;
        if (!inView) {
          this.dirtyChunks.delete(key);
          this.evictSingleChunk(key, cx, cy);
          continue;
        }
        if (rebuiltThisFrame >= MAX_DIRTY_PER_FRAME) break;
        this.dirtyChunks.delete(key);
        this.evictSingleChunk(key, cx, cy);
        this.ensureChunk(cx, cy);
        rebuiltThisFrame++;
      }
    }

    // Build at most one queued chunk per frame
    if (this.queue.size > 0) {
      for (const key of this.queue) {
        this.queue.delete(key);
        if (!this.chunks.has(key)) {
          const [cx, cy] = key.split('_').map(Number);
          this.ensureChunk(cx, cy);
        }
        break;
      }
      // Re-check whether all visible chunks are now ready
      allVisibleReady = true;
      outerReady: for (let cy = c0y; cy <= c1y; cy++) {
        for (let cx = c0x; cx <= c1x; cx++) {
          if (!this.chunks.has(`${cx}_${cy}`)) {
            allVisibleReady = false;
            break outerReady;
          }
        }
      }
    }

    // Hide overview image once detailed chunks completely cover the viewport (eliminates 100% full-screen overdraw)
    if (this.overviewImg) {
      const showOverview = !allVisibleReady;
      if (this.overviewImg.visible !== showOverview) {
        this.overviewImg.setVisible(showOverview);
      }
      if (showOverview) {
        this.overviewImg.setLighting(this.lightingEnabled);
      }
    }

    if (!boundsChanged) return;
    this.lastViewBoundsKey = boundsKey;

    // Evict chunks far away (keep 1-chunk margin) — runs only when chunk bounds shift
    for (const key of Array.from(this.chunks.keys())) {
      const sep = key.indexOf('_');
      const ecx = Number(key.slice(0, sep));
      const ecy = Number(key.slice(sep + 1));
      if (ecx < c0x - 1 || ecx > c1x + 1 || ecy < c0y - 1 || ecy > c1y + 1) {
        this.chunks.get(key)!.destroy();
        this.chunks.delete(key);
        this.scene.textures.remove(`terrain_${key}`);
        const canopy = this.canopyChunks.get(key);
        if (canopy) {
          canopy.destroy();
          this.canopyChunks.delete(key);
          this.scene.textures.remove(`terrain_canopy_${key}`);
        }
        this.clearChunkTrunks(ecx, ecy);
      }
    }
  }

  private queue = new Set<string>();
  private dirtyChunks = new Set<string>();

  private evictAll() {
    this.queue.clear();
    this.dirtyChunks.clear();
    this.lastViewBoundsKey = '';
    for (const [key, img] of Array.from(this.chunks.entries())) {
      img.destroy();
      this.scene.textures.remove(`terrain_${key}`);
    }
    this.chunks.clear();
    for (const [key, img] of Array.from(this.canopyChunks.entries())) {
      img.destroy();
      this.scene.textures.remove(`terrain_canopy_${key}`);
    }
    this.canopyChunks.clear();
    for (const bodies of this.activeTrunkBodies.values()) {
      for (const b of bodies) this.scene.matter.world.remove(b);
    }
    this.activeTrunkBodies.clear();
    this.trunkSubCells.clear();
  }

  /**
   * Flat island silhouette covering the whole expanded world (built once, drawn
   * under the detailed chunks) — reads correctly at any camera zoom.
   * Uses a direct ImageData pixel buffer (single putImageData call) instead of
   * hundreds of thousands of Canvas2D fillRect calls for near-instant boot (<35ms).
   */
  public ensureOverview() {
    if (this.scene.textures.exists('terrain_overview')) return;
    const step = 80; // 80 world px per texel (fast overview underlay beneath crisp chunks)
    const ow = Math.ceil(WorldTerrain.WORLD_SPAN_W / step);
    const oh = Math.ceil(WorldTerrain.WORLD_SPAN_H / step);
    const tex = this.scene.textures.createCanvas('terrain_overview', ow, oh);
    if (!tex) return;
    const ctx = tex.getContext();
    const imgData = ctx.createImageData(ow, oh);
    const data = imgData.data;

    // Pre-decoded RGB palette by region ID (matches legacy overview colors exactly)
    const REGION_RGB: ReadonlyArray<readonly [number, number, number]> = [
      [31, 54, 25],    // 0 grass (#1f3619)
      [31, 54, 25],    // 1 forest
      [51, 48, 26],    // 2 farmland (#33301a)
      [38, 43, 51],    // 3 urban (#262b33)
      [38, 43, 51],    // 4 industrial
      [56, 59, 65],    // 5 historic (#383b41)
      [38, 43, 51],    // 6 port
      [25, 53, 34],    // 7 alpine forest (#193522)
      [80, 90, 99],    // 8 alpine rock (#505a63)
      [130, 144, 157], // 9 alpine summit (#82909d)
      [103, 129, 122], // 10 frosted tundra (#67817a)
      [215, 232, 244], // 11 deep snow (#d7e8f4)
      [142, 208, 236], // 12 frozen glacial lake (#8ed0ec)
      [140, 122, 72],  // 13 savanna (#8c7a48)
      [207, 158, 88],  // 14 golden desert dunes (#cf9e58)
      [165, 88, 58],   // 15 red sandstone mesa (#a5583a)
      [58, 122, 56],   // 16 desert oasis (#3a7a38)
    ];

    for (let y = 0; y < oh; y++) {
      const wy = WorldTerrain.WORLD_MIN_Y + (y + 0.5) * step;
      const rowOff = y * ow * 4;
      for (let x = 0; x < ow; x++) {
        const wx = WorldTerrain.WORLD_MIN_X + (x + 0.5) * step;
        const m = this.coastMetric(wx, wy);
        let r: number;
        let g: number;
        let b: number;
        if (m < -60) {
          r = 10; g = 35; b = 56; // #0a2338
        } else if (m < 40) {
          r = 17; g = 53; b = 79; // #11354f
        } else if (m < 130) {
          if ((wx > 15200 && wy < 4850) || (wy < -6600 && wx > 3600 && wx < 14800)) { r = 169; g = 196; b = 214; }
          else if ((wx > 15200 && wy >= 4850) || (wy > 17400 && wx > 17600)) { r = 204; g = 160; b = 93; }
          else if (wx < -1200 && wy < 800) { r = 83; g = 91; b = 99; }
          else { r = 138; g = 116; b = 77; }
        } else {
          const region = this.regionAt(wx, wy);
          const rgb = REGION_RGB[region] ?? REGION_RGB[0];
          r = rgb[0];
          g = rgb[1];
          b = rgb[2];
          if (region >= 7 && region !== 12 && region !== 16) {
            const s = this.slopeAt(wx, wy);
            if (s.slopePercent > 1.5) {
              const dot = (s.dhdx * 0.707 + s.dhdy * 0.707) * 16.2;
              const shade = Math.max(-0.55, Math.min(0.55, dot * 3.8));
              const f = 1 + shade;
              r = Math.max(0, Math.min(255, Math.round(r * f)));
              g = Math.max(0, Math.min(255, Math.round(g * f)));
              b = Math.max(0, Math.min(255, Math.round(b * f)));
            }
          }
        }
        const o = rowOff + x * 4;
        data[o] = r;
        data[o + 1] = g;
        data[o + 2] = b;
        data[o + 3] = 255;
      }
    }
    ctx.putImageData(imgData, 0, 0);
    tex.refresh();
    this.overviewImg = this.scene.add.image(WorldTerrain.WORLD_MIN_X, WorldTerrain.WORLD_MIN_Y, 'terrain_overview')
      .setOrigin(0, 0)
      .setDisplaySize(WorldTerrain.WORLD_SPAN_W, WorldTerrain.WORLD_SPAN_H)
      .setDepth(-1)
      .setLighting(this.lightingEnabled && this.chunks.size < 2);
  }

  private ensureChunk(cx: number, cy: number) {
    const key = `${cx}_${cy}`;
    if (this.chunks.has(key)) return;

    const texKey = `terrain_${key}`;
    if (this.scene.textures.exists(texKey)) this.scene.textures.remove(texKey);
    const tex = this.scene.textures.createCanvas(texKey, RES, RES);
    if (!tex) return;
    const ctx = tex.getContext();

    if (!this.canopyScratchCanvas) {
      this.canopyScratchCanvas = document.createElement('canvas');
      this.canopyScratchCanvas.width = RES;
      this.canopyScratchCanvas.height = RES;
      this.canopyScratchCtx = this.canopyScratchCanvas.getContext('2d');
    }
    const canopyCtx = this.canopyScratchCtx;
    if (canopyCtx) canopyCtx.clearRect(0, 0, RES, RES);

    const trunksOut: Array<{ x: number; y: number; r: number }> = [];
    const canopyCount = this.paintChunk(ctx, canopyCtx, cx, cy, trunksOut);
    tex.refresh();
    this.registerChunkTrunks(cx, cy, trunksOut);

    const img = this.scene.add.image(cx * CHUNK, cy * CHUNK, texKey)
      .setOrigin(0, 0)
      .setDisplaySize(CHUNK, CHUNK)
      .setDepth(0)
      .setLighting(this.lightingEnabled);
    this.chunks.set(key, img);

    // Only allocate an overhead tree canopy chunk (depth 13.8 — above trucks/trailers, below bridges)
    // when this chunk actually contains procedural trees.
    const canopyKey = `terrain_canopy_${key}`;
    if (this.scene.textures.exists(canopyKey)) this.scene.textures.remove(canopyKey);
    if (canopyCount > 0 && this.canopyScratchCanvas) {
      const cTex = this.scene.textures.createCanvas(canopyKey, RES, RES);
      if (cTex) {
        cTex.getContext().drawImage(this.canopyScratchCanvas, 0, 0);
        cTex.refresh();
        const cImg = this.scene.add.image(cx * CHUNK, cy * CHUNK, canopyKey)
          .setOrigin(0, 0)
          .setDisplaySize(CHUNK, CHUNK)
          .setTint(this.ambientTint)
          .setLighting(false);
        this.ensureCanopyContainer().add(cImg);
        this.canopyChunks.set(key, cImg);
      }
    }
  }

  /** Lazily prepares reusable mask canvas and world-aligned seamless CanvasPatterns for all terrain biomes & paint brushes. */
  private ensureTilePatterns(): boolean {
    if (!this.tileMaskCanvas) {
      this.tileMaskCanvas = document.createElement('canvas');
      this.tileMaskCanvas.width = RES;
      this.tileMaskCanvas.height = RES;
      this.tileMaskCtx = this.tileMaskCanvas.getContext('2d');
    }
    if (!this.tilePatternsReady) {
      this.tilePatternsReady = true;
      const waterImg = SpriteRegistry.getSourceImage(this.scene, 'tile_terrain_water');
      const grassImg = SpriteRegistry.getSourceImage(this.scene, 'tile_terrain_grass');
      const cityGardenImg = SpriteRegistry.getSourceImage(this.scene, 'tile_terrain_city_garden');
      const forestImg = SpriteRegistry.getSourceImage(this.scene, 'tile_terrain_forest');
      const sandImg = SpriteRegistry.getSourceImage(this.scene, 'tile_terrain_sand');
      const alpineRockImg = SpriteRegistry.getSourceImage(this.scene, 'tile_terrain_alpine_rock');
      const alpineSummitImg = SpriteRegistry.getSourceImage(this.scene, 'tile_terrain_alpine_summit');
      const padConcreteImg = SpriteRegistry.getSourceImage(this.scene, 'tile_pad_concrete');
      const cobbleImg = SpriteRegistry.getSourceImage(this.scene, 'tile_road_cobble');
      const asphaltImg = SpriteRegistry.getSourceImage(this.scene, 'tile_road_asphalt');
      const dirtImg = SpriteRegistry.getSourceImage(this.scene, 'tile_road_dirt');
      const snowImg = SpriteRegistry.getSourceImage(this.scene, 'tile_terrain_snow');
      const iceImg = SpriteRegistry.getSourceImage(this.scene, 'tile_road_ice');
      const desertDunesImg = SpriteRegistry.getSourceImage(this.scene, 'tile_terrain_desert_dunes');
      const desertMesaImg = SpriteRegistry.getSourceImage(this.scene, 'tile_terrain_desert_mesa');

      // Every scale divides RES=512 cleanly (0.5 -> 256 texels = 512 world px, 0.25 -> 128 texels = 256 world px,
      // 0.125 -> 64 texels = 128 world px), guaranteeing 0 seams across chunk boundaries without offsets.
      const buildScaledPattern = (
        img: HTMLImageElement | HTMLCanvasElement | null,
        scale: number,
      ): CanvasPattern | null => {
        if (!img || !this.tileMaskCtx) return null;
        const pat = this.tileMaskCtx.createPattern(img, 'repeat');
        if (!pat) return null;
        if (typeof DOMMatrix !== 'undefined' && typeof pat.setTransform === 'function') {
          pat.setTransform(new DOMMatrix().scale(scale, scale));
        }
        return pat;
      };

      this.waterTilePattern = buildScaledPattern(waterImg, 0.5);
      this.grassTilePattern = buildScaledPattern(grassImg, 0.5);
      this.cityGardenTilePattern = buildScaledPattern(cityGardenImg, 0.25);
      this.forestTilePattern = buildScaledPattern(forestImg, 0.25);
      this.sandTilePattern = buildScaledPattern(sandImg, 0.5);
      this.alpineRockTilePattern = buildScaledPattern(alpineRockImg, 0.25);
      this.alpineSummitTilePattern = buildScaledPattern(alpineSummitImg, 0.5);
      this.padConcreteTilePattern = buildScaledPattern(padConcreteImg, 0.25);
      this.cobbleTilePattern = buildScaledPattern(cobbleImg, 0.125);
      this.asphaltTilePattern = buildScaledPattern(asphaltImg, 0.25);
      this.dirtTilePattern = buildScaledPattern(dirtImg, 0.25);
      this.snowTilePattern = buildScaledPattern(snowImg, 0.5);
      this.iceTilePattern = buildScaledPattern(iceImg, 0.5);
      this.desertDunesTilePattern = buildScaledPattern(desertDunesImg, 0.5);
      this.desertMesaTilePattern = buildScaledPattern(desertMesaImg, 0.5);
    }
    return Boolean(
      this.tileMaskCanvas &&
      this.tileMaskCtx &&
      (
        this.waterTilePattern ||
        this.grassTilePattern ||
        this.cityGardenTilePattern ||
        this.forestTilePattern ||
        this.sandTilePattern ||
        this.alpineRockTilePattern ||
        this.alpineSummitTilePattern ||
        this.padConcreteTilePattern ||
        this.cobbleTilePattern ||
        this.asphaltTilePattern ||
        this.dirtTilePattern ||
        this.snowTilePattern ||
        this.iceTilePattern ||
        this.desertDunesTilePattern ||
        this.desertMesaTilePattern
      ),
    );
  }

  private getPaintPattern(material: TerrainPaintMaterial): CanvasPattern | null {
    switch (material) {
      case 'asphalt': return this.asphaltTilePattern;
      case 'concrete':
      case 'concrete_port': return this.padConcreteTilePattern;
      case 'cobble': return this.cobbleTilePattern;
      case 'dirt':
      case 'farmland': return this.dirtTilePattern;
      case 'sand':
      case 'wet_sand': return this.sandTilePattern;
      case 'grass':
      case 'meadow_lush': return this.grassTilePattern;
      case 'city_garden': return this.cityGardenTilePattern || this.grassTilePattern;
      case 'forest':
      case 'forest_alpine':
      case 'forest_floor': return this.forestTilePattern || this.grassTilePattern;
      case 'coastal_cliff':
      case 'alpine_rock': return this.alpineRockTilePattern;
      case 'alpine_summit': return this.alpineSummitTilePattern;
      case 'tundra': return this.snowTilePattern || this.forestTilePattern;
      case 'snow': return this.snowTilePattern;
      case 'glacier_ice': return this.iceTilePattern;
      case 'savanna': return this.desertDunesTilePattern || this.grassTilePattern;
      case 'desert_dunes': return this.desertDunesTilePattern || this.sandTilePattern;
      case 'desert_mesa': return this.desertMesaTilePattern || this.alpineRockTilePattern;
      case 'water_shallow':
      case 'water':
      case 'water_deep': return this.waterTilePattern;
    }
  }

  private getPaintGlaze(material: TerrainPaintMaterial): string | null {
    switch (material) {
      case 'water_shallow': return 'rgba(56, 189, 204, 0.34)';
      case 'water': return 'rgba(10, 56, 86, 0.26)';
      case 'water_deep': return 'rgba(4, 20, 42, 0.62)';
      case 'forest_alpine': return 'rgba(10, 42, 34, 0.34)';
      case 'forest_floor': return 'rgba(34, 46, 22, 0.22)';
      case 'meadow_lush': return 'rgba(92, 168, 56, 0.24)';
      case 'farmland': return 'rgba(66, 44, 22, 0.30)';
      case 'wet_sand': return 'rgba(84, 62, 32, 0.36)';
      case 'coastal_cliff': return 'rgba(28, 36, 46, 0.38)';
      case 'tundra': return 'rgba(64, 102, 88, 0.42)';
      case 'glacier_ice': return 'rgba(125, 211, 252, 0.22)';
      case 'savanna': return 'rgba(116, 104, 52, 0.42)';
      case 'concrete': return 'rgba(22, 26, 34, 0.36)';
      case 'concrete_port': return 'rgba(18, 28, 40, 0.54)';
      case 'cobble': return 'rgba(24, 28, 36, 0.22)';
      default: return null;
    }
  }

  /** Composites all freeform terrain paint strokes overlapping chunk (cx, cy) with optional shoreline clipping. */
  private compositePaintStrokes(
    ctx: CanvasRenderingContext2D,
    tags: Uint8Array,
    gridN: number,
    cell: number,
    cx: number,
    cy: number,
  ): void {
    const chunkStrokes = this.paintGrid.get(`${cx}_${cy}`);
    if (!chunkStrokes || chunkStrokes.length === 0) return;
    if (!this.tileMaskCanvas || !this.tileMaskCtx) return;

    const mctx = this.tileMaskCtx;
    const chunkBaseX = cx * CHUNK;
    const chunkBaseY = cy * CHUNK;
    const pxToWorld = CHUNK / RES;

    // Build reusable chunk-local land mask only if at least one stroke requests shoreline clipping
    const needsLandMask = chunkStrokes.some((s) => s.clipWater && !isWaterPaintMaterial(s.material));
    if (needsLandMask) {
      if (!this.landMaskCanvas) {
        this.landMaskCanvas = document.createElement('canvas');
        this.landMaskCanvas.width = RES;
        this.landMaskCanvas.height = RES;
        this.landMaskCtx = this.landMaskCanvas.getContext('2d');
      }
      const lctx = this.landMaskCtx;
      if (lctx) {
        lctx.clearRect(0, 0, RES, RES);
        lctx.fillStyle = '#ffffff';
        for (let gy = 0; gy < gridN; gy++) {
          const row = gy * gridN;
          const ty = gy * cell;
          for (let gx = 0; gx < gridN; gx++) {
            const t = tags[row + gx];
            if (t !== 1 && t !== 2) {
              lctx.fillRect(gx * cell, ty, cell, cell);
            }
          }
        }
      }
    }

    const drawStrokeMaskPass = (stroke: TerrainPaintStroke, radiusScale: number, alpha: number) => {
      const rTex = (stroke.radius * radiusScale) / pxToWorld;
      mctx.globalAlpha = alpha;
      if (stroke.points.length === 1) {
        const lx = (stroke.points[0].x - chunkBaseX) / pxToWorld;
        const ly = (stroke.points[0].y - chunkBaseY) / pxToWorld;
        mctx.fillStyle = '#ffffff';
        mctx.beginPath();
        mctx.arc(lx, ly, rTex, 0, Math.PI * 2);
        mctx.fill();
      } else {
        mctx.strokeStyle = '#ffffff';
        mctx.lineWidth = rTex * 2;
        mctx.lineCap = 'round';
        mctx.lineJoin = 'round';
        mctx.beginPath();
        for (let i = 0; i < stroke.points.length; i++) {
          const lx = (stroke.points[i].x - chunkBaseX) / pxToWorld;
          const ly = (stroke.points[i].y - chunkBaseY) / pxToWorld;
          if (i === 0) mctx.moveTo(lx, ly);
          else mctx.lineTo(lx, ly);
        }
        mctx.stroke();
      }
    };

    for (const stroke of chunkStrokes) {
      mctx.save();
      mctx.globalCompositeOperation = 'source-over';
      mctx.clearRect(0, 0, RES, RES);

      if (stroke.softness === 'hard') {
        drawStrokeMaskPass(stroke, 1.0, 1.0);
      } else {
        // 12-step smooth airbrush feather (0.08 -> 1.00 cumulative alpha, zero visible rings)
        const steps = 12;
        for (let i = 0; i < steps; i++) {
          const t = i / (steps - 1);
          const rScale = 1.08 - t * 0.44;
          const passAlpha = i === steps - 1 ? 1.0 : 0.08 + t * 0.16;
          drawStrokeMaskPass(stroke, rScale, passAlpha);
        }
      }

      // Clip strictly to land so painted dirt/concrete/asphalt/cobble never bleeds over ocean or lakes
      if (stroke.clipWater && !isWaterPaintMaterial(stroke.material) && this.landMaskCanvas) {
        mctx.globalCompositeOperation = 'destination-in';
        mctx.globalAlpha = 1;
        mctx.drawImage(this.landMaskCanvas, 0, 0);
      }

      // Fill masked region with world-aligned seamless material texture (or fallback color)
      mctx.globalCompositeOperation = 'source-in';
      mctx.globalAlpha = 1;
      const pattern = this.getPaintPattern(stroke.material);
      if (pattern) {
        mctx.fillStyle = pattern;
        mctx.fillRect(0, 0, RES, RES);
        const glaze = this.getPaintGlaze(stroke.material);
        if (glaze) {
          mctx.globalCompositeOperation = 'source-atop';
          mctx.fillStyle = glaze;
          mctx.fillRect(0, 0, RES, RES);
        }
      } else {
        mctx.fillStyle = TERRAIN_PAINT_MAP[stroke.material].swatch;
        mctx.fillRect(0, 0, RES, RES);
      }

      mctx.restore();
      ctx.drawImage(this.tileMaskCanvas, 0, 0);
    }
  }

  /** Lazily caches top-down foliage & rock prop sprites for zero-cost terrain chunk detail baking. */
  private ensureDetailSprites(): void {
    if (this.detailSpritesReady) return;
    this.detailSpritesReady = true;
    const dec1 = SpriteRegistry.getSourceImage(this.scene, 'prop_tree_deciduous_1');
    const dec2 = SpriteRegistry.getSourceImage(this.scene, 'prop_tree_deciduous_2');
    this.deciduousTreeImgs = [dec1, dec2].filter((img): img is HTMLImageElement | HTMLCanvasElement => Boolean(img));

    const pine1 = SpriteRegistry.getSourceImage(this.scene, 'prop_pine_alpine_1');
    const pine2 = SpriteRegistry.getSourceImage(this.scene, 'prop_pine_alpine_2');
    this.alpinePineImgs = [pine1, pine2].filter((img): img is HTMLImageElement | HTMLCanvasElement => Boolean(img));

    const snowPine1 = SpriteRegistry.getSourceImage(this.scene, 'prop_pine_snow_1');
    const snowPine2 = SpriteRegistry.getSourceImage(this.scene, 'prop_pine_snow_2');
    this.snowPineImgs = [snowPine1, snowPine2].filter((img): img is HTMLImageElement | HTMLCanvasElement => Boolean(img));

    this.desertRockCactusImg = SpriteRegistry.getSourceImage(this.scene, 'prop_desert_rock_cactus');
    this.desertOasisPalmsImg = SpriteRegistry.getSourceImage(this.scene, 'prop_desert_oasis_palms');
    this.rockOutcropImg = SpriteRegistry.getSourceImage(this.scene, 'prop_rock_outcrop');
  }

  /** Helper: fills all cells matching `matchTag` (or `matchTag2`) with a world-aligned seamless pattern at `alpha`. */
  private compositeTileTag(
    ctx: CanvasRenderingContext2D,
    mctx: CanvasRenderingContext2D,
    tags: Uint8Array,
    gridN: number,
    cell: number,
    pattern: CanvasPattern,
    alpha: number,
    matchTag: number,
    matchTag2 = -1,
  ) {
    mctx.save();
    mctx.globalCompositeOperation = 'source-over';
    mctx.clearRect(0, 0, RES, RES);
    mctx.fillStyle = '#ffffff';
    for (let gy = 0; gy < gridN; gy++) {
      const row = gy * gridN;
      const ty = gy * cell;
      for (let gx = 0; gx < gridN; gx++) {
        const t = tags[row + gx];
        if (t === matchTag || (matchTag2 >= 0 && t === matchTag2)) {
          mctx.fillRect(gx * cell, ty, cell, cell);
        }
      }
    }
    mctx.globalCompositeOperation = 'source-in';
    mctx.fillStyle = pattern;
    mctx.fillRect(0, 0, RES, RES);
    mctx.restore();

    if (alpha >= 0.999) {
      ctx.drawImage(this.tileMaskCanvas!, 0, 0);
    } else {
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.drawImage(this.tileMaskCanvas!, 0, 0);
      ctx.restore();
    }
  }

  private paintChunk(
    ctx: CanvasRenderingContext2D,
    canopyCtx: CanvasRenderingContext2D | null,
    cx: number,
    cy: number,
    trunksOut: Array<{ x: number; y: number; r: number }>,
  ): number {
    const cell = 8; // texels per cell → 16 world px per cell
    const gridN = RES / cell; // 64
    const pxToWorld = CHUNK / RES;
    const chunkBaseX = cx * CHUNK;
    const chunkBaseY = cy * CHUNK;
    // Fast check: does this chunk overlap any elevated mountain/mesa zone?
    const isMountainChunk = chunkBaseX < 400 || chunkBaseY < 400 || chunkBaseX > 13400;
    const hasTileTextures = this.ensureTilePatterns();

    // Cell tag bitmask for skipping absent biomes during pattern compositing:
    // 1=deepOcean, 2=shallowWater, 3=beachSand, 4=coastalCliff, 5=meadow,
    // 6=lowlandForest, 7=alpineForest, 8=alpineRock, 9=alpineSummit,
    // 10=concreteYard(urban/industrial/port), 11=historicCobble,
    // 12=tundra, 13=snow, 14=glacierIce, 15=savanna, 16=desertDunes, 17=desertMesa, 18=desertOasis
    let presentMask = 0;
    const tags = this.tileCellTags;

    for (let gy = 0; gy < gridN; gy++) {
      const ty = gy * cell;
      const wy = chunkBaseY + ty * pxToWorld + pxToWorld * cell / 2;
      for (let gx = 0; gx < gridN; gx++) {
        const tx = gx * cell;
        const wx = chunkBaseX + tx * pxToWorld + pxToWorld * cell / 2;
        const m = this.coastMetric(wx, wy);
        let tag = 0;
        let color: string;

        if (m < -60) {
          color = '#0a2338';
          tag = 1; // deep ocean
        } else if (m < 40) {
          color = '#123a56';
          tag = 2; // shallow coastal water
        } else if (m < 130) {
          if (wx > 15200 && wy < 4850) {
            const g = this.valueNoise(wx * 0.06, wy * 0.06);
            color = g > 0.5 ? '#bfd4e2' : '#a8c1d1';
            tag = 13; // frosted arctic coastline
          } else if (wx > 15200 && wy >= 4850) {
            const g = this.valueNoise(wx * 0.08, wy * 0.08);
            color = g > 0.5 ? '#d4a662' : '#c49654';
            tag = 16; // warm golden desert coastline
          } else if (wx < -1200 || wy < -1200) {
            const g = this.valueNoise(wx * 0.06, wy * 0.06);
            color = g > 0.5 ? '#596169' : '#4a5259';
            tag = 4; // alpine coastal cliff rock
          } else {
            const g = this.valueNoise(wx * 0.09, wy * 0.09);
            color = g > 0.5 ? '#a9915f' : '#9c855a';
            tag = 3; // coastal Atlantic beach sand
          }
        } else {
          const region = this.regionAt(wx, wy);
          color = this.landCellColor(wx, wy, region, isMountainChunk);
          if (region === 0) tag = 5;
          else if (region === 1) tag = 6;
          else if (region === 7) tag = 7;
          else if (region === 8) tag = 8;
          else if (region === 9) tag = 9;
          else if (region === 3 || region === 4 || region === 6) tag = 10;
          else if (region === 5) tag = 11;
          else if (region === 10) tag = 12;
          else if (region === 11) tag = 13;
          else if (region === 12) tag = 14;
          else if (region === 13) tag = 15;
          else if (region === 14) tag = 16;
          else if (region === 15) tag = 17;
          else if (region === 16) tag = 18;
        }

        tags[gy * gridN + gx] = tag;
        if (tag > 0) presentMask |= (1 << tag);
        ctx.fillStyle = color;
        ctx.fillRect(tx, ty, cell, cell);
      }
    }

    // Composite seamless 2D surface textures (baked ONCE per chunk -> 0 ms/frame runtime overhead)
    if (hasTileTextures && this.tileMaskCanvas && this.tileMaskCtx) {
      const mctx = this.tileMaskCtx;

      // 1. Ocean water (`terrain_water.png`) with deep-vs-shallow coastal bathymetry
      if ((presentMask & ((1 << 1) | (1 << 2))) !== 0 && this.waterTilePattern) {
        this.compositeTileTag(ctx, mctx, tags, gridN, cell, this.waterTilePattern, 1, 1, 2);

        for (let gy = 0; gy < gridN; gy++) {
          const row = gy * gridN;
          const ty = gy * cell;
          for (let gx = 0; gx < gridN; gx++) {
            const t = tags[row + gx];
            if (t === 2) {
              ctx.fillStyle = 'rgba(28, 120, 152, 0.24)';
              ctx.fillRect(gx * cell, ty, cell, cell);
            } else if (t === 1) {
              ctx.fillStyle = 'rgba(4, 15, 30, 0.20)';
              ctx.fillRect(gx * cell, ty, cell, cell);
            }
          }
        }
      }

      // 2. Coastal Atlantic beach sand (`terrain_sand.png`)
      if ((presentMask & (1 << 3)) !== 0 && this.sandTilePattern) {
        this.compositeTileTag(ctx, mctx, tags, gridN, cell, this.sandTilePattern, 0.90, 3);
      }

      // 3. NW coastal alpine cliffs (`terrain_alpine_rock.png`)
      if ((presentMask & (1 << 4)) !== 0 && this.alpineRockTilePattern) {
        this.compositeTileTag(ctx, mctx, tags, gridN, cell, this.alpineRockTilePattern, 0.80, 4);
      }

      // 4. Open meadow grass (`terrain_grass.png`)
      if ((presentMask & (1 << 5)) !== 0 && this.grassTilePattern) {
        this.compositeTileTag(ctx, mctx, tags, gridN, cell, this.grassTilePattern, 0.86, 5);
      }

      // 5. Lowland forest floor (`terrain_forest.png`, fallback to subtle `terrain_grass`)
      if ((presentMask & (1 << 6)) !== 0) {
        if (this.forestTilePattern) {
          this.compositeTileTag(ctx, mctx, tags, gridN, cell, this.forestTilePattern, 0.88, 6);
        } else if (this.grassTilePattern) {
          this.compositeTileTag(ctx, mctx, tags, gridN, cell, this.grassTilePattern, 0.52, 6);
        }
      }

      // 6. Alpine pine belt (`terrain_forest.png`) — blended at 0.54 so NW mountain hillshading stays vivid
      if ((presentMask & (1 << 7)) !== 0) {
        if (this.forestTilePattern) {
          this.compositeTileTag(ctx, mctx, tags, gridN, cell, this.forestTilePattern, 0.54, 7);
        } else if (this.grassTilePattern) {
          this.compositeTileTag(ctx, mctx, tags, gridN, cell, this.grassTilePattern, 0.36, 7);
        }
      }

      // 7. Exposed alpine rock & scree slopes (`terrain_alpine_rock.png`) — preserves directional NW hillshading
      if ((presentMask & (1 << 8)) !== 0 && this.alpineRockTilePattern) {
        this.compositeTileTag(ctx, mctx, tags, gridN, cell, this.alpineRockTilePattern, 0.56, 8);
      }

      // 8. Summit granite plateau (`terrain_alpine_summit.png`) — preserves NW relief & 60m contour isolines
      if ((presentMask & (1 << 9)) !== 0 && this.alpineSummitTilePattern) {
        this.compositeTileTag(ctx, mctx, tags, gridN, cell, this.alpineSummitTilePattern, 0.62, 9);
      }

      // 9. Urban / Industrial / Port concrete yards (`pad_concrete.png`) — weathered dark glaze for high vehicle/marking contrast
      if ((presentMask & (1 << 10)) !== 0 && this.padConcreteTilePattern) {
        this.compositeTileTag(ctx, mctx, tags, gridN, cell, this.padConcreteTilePattern, 0.30, 10);
      }

      // 10. Historic district cobblestone ground (`road_cobble.png`) — subtle slate glaze so streets & buildings pop
      if ((presentMask & (1 << 11)) !== 0 && this.cobbleTilePattern) {
        this.compositeTileTag(ctx, mctx, tags, gridN, cell, this.cobbleTilePattern, 0.46, 11);
      }

      // 11. Frosted Tundra transition (blends alpine forest floor + snow frost for natural NE transition)
      if ((presentMask & (1 << 12)) !== 0) {
        if (this.forestTilePattern) {
          this.compositeTileTag(ctx, mctx, tags, gridN, cell, this.forestTilePattern, 0.44, 12);
        }
        if (this.snowTilePattern) {
          this.compositeTileTag(ctx, mctx, tags, gridN, cell, this.snowTilePattern, 0.48, 12);
        }
      }

      // 12. Deep Snow plains & Pico Branco slopes (`terrain_snow.png`) — preserves NW hillshading
      if ((presentMask & (1 << 13)) !== 0 && this.snowTilePattern) {
        this.compositeTileTag(ctx, mctx, tags, gridN, cell, this.snowTilePattern, 0.78, 13);
      }

      // 13. Frozen Glacial Ice Lake & Frost Cap (`road_ice.png`)
      if ((presentMask & (1 << 14)) !== 0 && this.iceTilePattern) {
        this.compositeTileTag(ctx, mctx, tags, gridN, cell, this.iceTilePattern, 0.84, 14);
      }

      // 14. Dry Savanna / Steppe transition (blends dry grass + golden desert sand)
      if ((presentMask & (1 << 15)) !== 0) {
        if (this.grassTilePattern) {
          this.compositeTileTag(ctx, mctx, tags, gridN, cell, this.grassTilePattern, 0.38, 15);
        }
        if (this.desertDunesTilePattern) {
          this.compositeTileTag(ctx, mctx, tags, gridN, cell, this.desertDunesTilePattern, 0.52, 15);
        }
      }

      // 15. Golden Desert Dunes (`terrain_desert_dunes.png`)
      if ((presentMask & (1 << 16)) !== 0 && this.desertDunesTilePattern) {
        this.compositeTileTag(ctx, mctx, tags, gridN, cell, this.desertDunesTilePattern, 0.88, 16);
      }

      // 16. Red Sandstone Canyon Mesa (`terrain_desert_mesa.png`) — preserves mesa relief & contour lines
      if ((presentMask & (1 << 17)) !== 0 && this.desertMesaTilePattern) {
        this.compositeTileTag(ctx, mctx, tags, gridN, cell, this.desertMesaTilePattern, 0.68, 17);
      }

      // 17. Desert Oasis (`terrain_grass.png`) — vibrant oasis greenery framed by dunes
      if ((presentMask & (1 << 18)) !== 0 && this.grassTilePattern) {
        this.compositeTileTag(ctx, mctx, tags, gridN, cell, this.grassTilePattern, 0.82, 18);
      }
    }

    // User-painted freeform terrain surface strokes (baked once per chunk with optional shoreline clipping)
    this.compositePaintStrokes(ctx, tags, gridN, cell, cx, cy);

    // Topographic contour isolines (every 60m) on mountain/mesa slopes for instant 2D relief readability
    if (isMountainChunk) {
      this.paintMountainContours(ctx, cx, cy);
    }

    // Sparse detail: grass tufts / pine & snow trees / desert cacti & oasis palms / rocks / ripples
    return this.paintDetail(ctx, canopyCtx, cx, cy, trunksOut);
  }

  /** Paints crisp subtle topographic contour lines every 60m of elevation across mountain chunks. */
  private paintMountainContours(ctx: CanvasRenderingContext2D, cx: number, cy: number) {
    const stepTex = 8; // 16 world px grid
    const pxToWorld = CHUNK / RES;
    const intervalM = 60;

    for (let ty = 0; ty < RES; ty += stepTex) {
      for (let tx = 0; tx < RES; tx += stepTex) {
        const wx = cx * CHUNK + (tx + stepTex * 0.5) * pxToWorld;
        const wy = cy * CHUNK + (ty + stepTex * 0.5) * pxToWorld;
        if (this.isWater(wx, wy)) continue;
        const a0 = this.elevationAt(wx, wy);
        if (a0 < 35) continue;
        const b0 = Math.floor(a0 / intervalM);
        const ax = this.elevationAt(wx + stepTex * pxToWorld, wy);
        const ay = this.elevationAt(wx, wy + stepTex * pxToWorld);
        if (Math.floor(ax / intervalM) !== b0 || Math.floor(ay / intervalM) !== b0) {
          const isMajor = (b0 % 2 === 0);
          ctx.fillStyle = isMajor ? 'rgba(15, 23, 34, 0.34)' : 'rgba(20, 30, 42, 0.20)';
          ctx.fillRect(tx, ty, stepTex, stepTex);
        }
      }
    }
  }

  /** Applies subtle NW directional hillshading (+bright on sunlit NW slopes, -dark on SE slopes). */
  private shadeHex(hex: string, shadeDelta: number): string {
    if (Math.abs(shadeDelta) < 0.01) return hex;
    const n = parseInt(hex.slice(1), 16);
    const shift = Math.round(shadeDelta * 36);
    const r = Math.max(0, Math.min(255, ((n >> 16) & 255) + shift));
    const g = Math.max(0, Math.min(255, ((n >> 8) & 255) + shift));
    const b = Math.max(0, Math.min(255, (n & 255) + shift));
    return `rgb(${r},${g},${b})`;
  }

  private landCellColor(x: number, y: number, region: number, allowMountainShade = false): string {
    const v = this.fbm(x * 0.02, y * 0.02, 2); // fine variation

    let base: string;
    switch (region) {
      case 16: { // Desert Oasis (lush green oasis grass)
        const g = this.fbm(x * 0.01 + 11, y * 0.01 + 29, 2);
        base = g > 0.55 ? '#3f843a' : '#316d30';
        break;
      }
      case 15: { // Red Sandstone Canyon Mesa
        const r = this.fbm(x * 0.008 + 19, y * 0.008 + 37, 3);
        base = r > 0.62 ? '#bc6643' : r > 0.36 ? '#a25335' : '#8a442b';
        break;
      }
      case 14: { // Golden Desert Dunes
        const d = this.fbm(x * 0.007 + 7, y * 0.007 + 43, 3);
        base = d > 0.64 ? '#dfb46e' : d > 0.38 ? '#cfa159' : '#be8e48';
        break;
      }
      case 13: { // Arid Savanna / Steppe transition
        const s = this.fbm(x * 0.009 + 23, y * 0.009 + 13, 2);
        base = s > 0.58 ? '#a48f55' : s > 0.34 ? '#8a7b47' : '#70683c';
        break;
      }
      case 12: { // Frozen Glacial Ice Lake
        const i = this.fbm(x * 0.012 + 3, y * 0.012 + 53, 2);
        base = i > 0.60 ? '#a8ddf5' : i > 0.35 ? '#88cbe9' : '#6db7dc';
        break;
      }
      case 11: { // Deep Snowfields & Pico Branco
        const sn = this.fbm(x * 0.008 + 17, y * 0.008 + 31, 3);
        base = sn > 0.64 ? '#e8f3fa' : sn > 0.36 ? '#d5e6f2' : '#c0d6e6';
        break;
      }
      case 10: { // Frosted Tundra (snow transition)
        const tn = this.fbm(x * 0.009 + 47, y * 0.009 + 11, 2);
        base = tn > 0.60 ? '#8fa8a4' : tn > 0.36 ? '#6b857d' : '#4f6960';
        break;
      }
      case 9: { // High alpine summit plateau (wind-swept granite + light frost)
        const f = this.fbm(x * 0.009 + 5, y * 0.009 + 19, 3);
        base = f > 0.66 ? '#95a3b0' : f > 0.42 ? '#7c8894' : '#68737f';
        break;
      }
      case 8: { // Alpine scree / rocky granite slopes
        const r = this.fbm(x * 0.012 + 41, y * 0.012 + 11, 2);
        base = r > 0.62 ? '#596066' : r > 0.36 ? '#4a5156' : '#3d4547';
        break;
      }
      case 7: { // Alpine pine & timber forest belt
        const p = this.fbm(x * 0.008 + 73, y * 0.008 + 17, 2);
        base = p > 0.62 ? '#233f28' : p > 0.36 ? '#1b3421' : '#152a1b';
        break;
      }
      case 6: { // port: concrete aprons + water near docks
        base = v > 0.5 ? '#2c3038' : '#272b33';
        break;
      }
      case 4: { // industrial: oil-stained concrete
        base = v > 0.62 ? '#26262b' : v > 0.35 ? '#222226' : '#1d1d21';
        break;
      }
      case 5: { // historic: worn cobblestone
        const c = this.valueNoise(Math.floor(x / 26), Math.floor(y / 26));
        base = c > 0.5 ? '#3d4046' : '#363940';
        break;
      }
      case 3: { // urban: mixed concrete / asphalt yards
        base = v > 0.6 ? '#262a31' : v > 0.3 ? '#21242b' : '#1c1f25';
        break;
      }
      case 2: { // farmland: crop strips
        const strip = Math.sin(x * 0.012 + this.hash(Math.floor(y / 400), 7) * 6.28) * 0.5 + 0.5;
        base = strip > 0.5 ? '#3d3a1e' : '#33301a';
        break;
      }
      case 1: { // forest floor
        base = v > 0.5 ? '#1d3317' : '#182b13';
        break;
      }
      default: { // grass
        const g = this.fbm(x * 0.006, y * 0.006, 2);
        base = g > 0.68 ? '#28461f' : g > 0.4 ? '#223c1c' : '#1c3318';
        break;
      }
    }

    // Apply directional NW hillshading on mountain/mesa slopes for unmistakable 2D depth
    if (allowMountainShade && region >= 7 && region !== 12 && region !== 16) {
      const s = this.slopeAt(x, y);
      if (s.slopePercent > 1.2) {
        // Light from NW (-0.707, -0.707): slopes facing NW (dhdx > 0 or dhdy > 0) brighten, SE slopes darken
        const lightDot = (s.dhdx * 0.707 + s.dhdy * 0.707) * 16.2;
        const delta = Phaser.Math.Clamp(lightDot * 4.5, -0.75, 0.75);
        return this.shadeHex(base, delta);
      }
    }
    return base;
  }

  private paintDetail(
    ctx: CanvasRenderingContext2D,
    canopyCtx: CanvasRenderingContext2D | null,
    cx: number,
    cy: number,
    trunksOut: Array<{ x: number; y: number; r: number }>,
  ): number {
    this.ensureDetailSprites();
    const pxToWorld = CHUNK / RES;
    const chunkBaseX = cx * CHUNK;
    const chunkBaseY = cy * CHUNK;
    let canopyCount = 0;
    const rand = (ix: number, iy: number, salt: number) => {
      let h = (ix + cx * 997) * 374761393 + (iy + cy * 991) * 668265263 + salt * 97 + this.seed;
      h = (h ^ (h >>> 13)) * 1274126177;
      return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
    };

    const stampProp = (
      targetCtx: CanvasRenderingContext2D,
      img: HTMLImageElement | HTMLCanvasElement,
      lx: number,
      ly: number,
      w: number,
      h: number,
      rot: number,
      shadowAlpha: number,
    ) => {
      targetCtx.save();
      targetCtx.imageSmoothingEnabled = true;
      targetCtx.imageSmoothingQuality = 'high';
      if (shadowAlpha > 0) {
        targetCtx.shadowColor = `rgba(0, 0, 0, ${shadowAlpha})`;
        targetCtx.shadowBlur = 3;
        targetCtx.shadowOffsetX = 2.0;
        targetCtx.shadowOffsetY = 2.6;
      }
      targetCtx.translate(lx, ly);
      targetCtx.rotate(rot);
      targetCtx.drawImage(img, -w / 2, -h / 2, w, h);
      targetCtx.restore();
    };

    // Trees on land (conifers in alpine forest region 7, deciduous in region 1, sparse elsewhere)
    for (let iy = 0; iy < RES; iy += 18) {
      for (let ix = 0; ix < RES; ix += 18) {
        const lx = ix + rand(ix, iy, 3) * 14;
        const ly = iy + rand(ix, iy, 5) * 14;
        const wx = chunkBaseX + lx * pxToWorld;
        const wy = chunkBaseY + ly * pxToWorld;
        const painted = this.getPaintedMaterialAt(wx, wy);
        if (painted !== null && TERRAIN_PAINT_MAP[painted].clearsTrees) continue;
        if (this.isWater(wx, wy)) continue;
        if (painted === null && this.isBeach(wx, wy)) continue;
        const region = this.regionAt(wx, wy);
        if (painted === null && (region === 3 || region === 4 || region === 6 || region === 5 || region === 9 || region === 12)) continue;

        // Desert dunes / red sandstone canyon / savanna -> sparse desert sandstone rock & cacti outcrops
        if (painted === null && (region === 14 || region === 15 || (region === 13 && rand(ix, iy, 41) < 0.65))) {
          const rockChance = region === 15 ? 0.14 : region === 14 ? 0.065 : 0.085;
          if (rand(ix, iy, 11) > rockChance) continue;
          // Keep Oásis hub yard & main approach clear
          if (wx > 21800 && wx < 23400 && wy > 10100 && wy < 11650) continue;
          const r = 6 + rand(ix, iy, 13) * 5.5;
          const worldPad = r * 1.45 * pxToWorld;
          if (this.treeClearanceFn && !this.treeClearanceFn(wx, wy, worldPad)) continue;
          if (this.desertRockCactusImg) {
            const rot = rand(ix, iy, 17) * Math.PI * 2;
            const size = r * 2.55;
            stampProp(ctx, this.desertRockCactusImg, lx, ly, size, size, rot, 0.36);
          } else {
            ctx.fillStyle = '#9b593c';
            ctx.beginPath();
            ctx.arc(lx, ly, r * 0.8, 0, Math.PI * 2);
            ctx.fill();
          }
          continue;
        }

        if (painted === null && region === 8) {
          // Sparse alpine boulders & scree rocks on rocky slopes (ground layer)
          if (rand(ix, iy, 11) > 0.14) continue;
          const r = 4 + rand(ix, iy, 13) * 5;
          if (this.rockOutcropImg) {
            const rot = rand(ix, iy, 17) * Math.PI * 2;
            const rw = r * 2.85;
            const rh = rw / 1.38;
            stampProp(ctx, this.rockOutcropImg, lx, ly, rw, rh, rot, 0.40);
          } else {
            ctx.fillStyle = 'rgba(15, 23, 34, 0.35)';
            ctx.beginPath();
            ctx.arc(lx + 2, ly + 2.5, r, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = '#6c757e';
            ctx.beginPath();
            ctx.arc(lx, ly, r, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = '#8b95a0';
            ctx.beginPath();
            ctx.arc(lx - r * 0.25, ly - r * 0.25, r * 0.5, 0, Math.PI * 2);
            ctx.fill();
          }
          continue;
        }

        const isSnowTree =
          painted === 'snow' ||
          (painted === 'tundra' && rand(ix, iy, 47) > 0.35) ||
          (painted === null && (region === 11 || (region === 10 && rand(ix, iy, 47) > 0.38)));
        const isOasisPalm = painted === null && region === 16;
        const isAlpineForest =
          !isSnowTree &&
          !isOasisPalm &&
          (painted === 'forest_alpine' || painted === 'tundra' || (painted === null && (region === 7 || region === 10)));

        const chance = painted === 'forest'
          ? 0.44
          : painted === 'forest_alpine'
            ? 0.42
            : painted === 'tundra'
              ? 0.28
              : painted === 'snow'
                ? 0.20
                : painted === 'savanna'
                  ? 0.04
                  : painted === 'meadow_lush'
                    ? 0.02
                    : painted === 'grass'
                      ? 0.03
                      : region === 16
                        ? 0.30
                        : region === 11
                          ? 0.22
                          : region === 10
                            ? 0.30
                            : region === 13
                              ? 0.04
                              : (region === 7 ? 0.38 : region === 1 ? 0.5 : 0.03);
        if (rand(ix, iy, 11) > chance) continue;

        // Avoid cluttering operational aprons (Timber Yard, Base Ártica, Oásis do Deserto)
        if (painted === null && region === 7 && wx > -2720 && wx < -1960 && wy > -920 && wy < -200) continue;
        if (painted === null && (region === 11 || region === 10) && wx > 21800 && wx < 23400 && wy > -2150 && wy < -850) continue;
        if (painted === null && region === 16 && wx > 21950 && wx < 23250 && wy > 10250 && wy < 11550) continue;

        const r = isSnowTree
          ? 7.5 + rand(ix, iy, 13) * 5.5
          : isOasisPalm
            ? 8.5 + rand(ix, iy, 13) * 5
            : isAlpineForest
              ? 7 + rand(ix, iy, 13) * 5.5
              : 9 + rand(ix, iy, 13) * 7;
        const worldCanopyRadius = r * 1.28 * pxToWorld;

        // Because canopies render ABOVE ground vehicles (depth 13.8), enforce road/building/yard clearance!
        if (this.treeClearanceFn && !this.treeClearanceFn(wx, wy, worldCanopyRadius)) continue;

        const rot = rand(ix, iy, 19) * Math.PI * 2;
        const targetCanopyCtx = canopyCtx ?? ctx;

        // 1. Ground cast shadow + trunk base stays on ground chunk (depth 0 — under truck wheels)
        //    and registers a solid circular trunk-only Matter collider (canopy stays fully passable!)
        const trunkTexR = Math.max(2.2, r * 0.22);
        const trunkWorldR = Math.max(4.5, trunkTexR * pxToWorld);
        trunksOut.push({ x: wx, y: wy, r: trunkWorldR });
        ctx.fillStyle = isSnowTree ? 'rgba(30, 58, 86, 0.26)' : 'rgba(4, 12, 8, 0.34)';
        ctx.beginPath();
        ctx.arc(lx + 2.8, ly + 3.4, r * 0.96, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#3f2817';
        ctx.beginPath();
        ctx.arc(lx, ly, trunkTexR, 0, Math.PI * 2);
        ctx.fill();

        // 2. Foliage canopy renders on overhead chunk (depth 13.8 — above truck roofs & trailers!)
        if (isSnowTree && this.snowPineImgs.length > 0) {
          const img = this.snowPineImgs[Math.floor(rand(ix, iy, 29) * this.snowPineImgs.length) % this.snowPineImgs.length];
          const size = r * 2.65;
          stampProp(targetCanopyCtx, img, lx, ly, size, size, rot, 0.18);
        } else if (isOasisPalm && this.desertOasisPalmsImg) {
          const size = r * 2.75;
          stampProp(targetCanopyCtx, this.desertOasisPalmsImg, lx, ly, size, size, rot, 0.22);
        } else if (isAlpineForest && this.alpinePineImgs.length > 0) {
          const img = this.alpinePineImgs[Math.floor(rand(ix, iy, 29) * this.alpinePineImgs.length) % this.alpinePineImgs.length];
          const size = r * 2.65;
          stampProp(targetCanopyCtx, img, lx, ly, size, size, rot, 0.22);
        } else if (!isAlpineForest && !isSnowTree && this.deciduousTreeImgs.length > 0) {
          const img = this.deciduousTreeImgs[Math.floor(rand(ix, iy, 29) * this.deciduousTreeImgs.length) % this.deciduousTreeImgs.length];
          const size = r * 2.5;
          stampProp(targetCanopyCtx, img, lx, ly, size, size, rot, 0.20);
        } else {
          targetCanopyCtx.fillStyle = isSnowTree ? '#d8ebf5' : isOasisPalm ? '#3f8a36' : isAlpineForest ? '#1d4229' : region === 1 ? '#2e5424' : '#2b4e22';
          targetCanopyCtx.beginPath();
          targetCanopyCtx.arc(lx, ly, r, 0, Math.PI * 2);
          targetCanopyCtx.fill();
          targetCanopyCtx.fillStyle = isSnowTree ? '#f1f8fd' : isAlpineForest ? '#2c5c3b' : '#3c6a2c';
          targetCanopyCtx.beginPath();
          targetCanopyCtx.arc(lx - r * 0.22, ly - r * 0.28, r * 0.52, 0, Math.PI * 2);
          targetCanopyCtx.fill();
        }
        if (canopyCtx) canopyCount++;
      }
    }

    // Ocean sparkle lines (shallow water)
    for (let i = 0; i < 30; i++) {
      const ix = rand(i, cx * 7 + cy, 21) * RES;
      const iy = rand(i, cx * 13 + cy * 3, 23) * RES;
      const wx = chunkBaseX + ix * pxToWorld;
      const wy = chunkBaseY + iy * pxToWorld;
      const m = this.coastMetric(wx, wy);
      if (m >= 40 || m < -80) continue;
      ctx.strokeStyle = 'rgba(180, 220, 255, 0.12)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(ix, iy);
      ctx.lineTo(ix + 10 + (i % 3) * 4, iy);
      ctx.stroke();
    }

    // Field texture strokes on farmland
    for (let i = 0; i < 14; i++) {
      const ix = rand(i, cy * 31, 31) * RES;
      const iy = rand(i, cx * 17, 33) * RES;
      const wx = chunkBaseX + ix * pxToWorld;
      const wy = chunkBaseY + iy * pxToWorld;
      if (this.regionAt(wx, wy) !== 2 || this.isWater(wx, wy) || this.getPaintedMaterialAt(wx, wy) !== null) continue;
      ctx.strokeStyle = 'rgba(120, 110, 50, 0.35)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(ix, iy);
      ctx.lineTo(ix + 12, iy + 3);
      ctx.stroke();
    }
    return canopyCount;
  }

  public destroy() {
    this.queue.clear();
    for (const [key, img] of Array.from(this.chunks.entries())) {
      img.destroy();
      this.scene.textures.remove(`terrain_${key}`);
    }
    this.chunks.clear();
    for (const [key, img] of Array.from(this.canopyChunks.entries())) {
      img.destroy();
      this.scene.textures.remove(`terrain_canopy_${key}`);
    }
    this.canopyChunks.clear();
    if (this.canopyContainer) {
      this.canopyContainer.destroy();
      this.canopyContainer = null;
    }
    this.canopyWindFilter = null;
    for (const bodies of this.activeTrunkBodies.values()) {
      for (const b of bodies) this.scene.matter.world.remove(b);
    }
    this.activeTrunkBodies.clear();
    this.trunkSubCells.clear();
    this.lastTrunkCenterCell = null;
    this.order = [];
    this.tileMaskCanvas = null;
    this.tileMaskCtx = null;
    this.landMaskCanvas = null;
    this.landMaskCtx = null;
    this.canopyScratchCanvas = null;
    this.canopyScratchCtx = null;
    this.paintStrokes = [];
    this.paintGrid.clear();
    this.tilePatternsReady = false;
    this.waterTilePattern = null;
    this.grassTilePattern = null;
    this.cityGardenTilePattern = null;
    this.forestTilePattern = null;
    this.sandTilePattern = null;
    this.alpineRockTilePattern = null;
    this.alpineSummitTilePattern = null;
    this.padConcreteTilePattern = null;
    this.cobbleTilePattern = null;
    this.asphaltTilePattern = null;
    this.dirtTilePattern = null;
    this.snowTilePattern = null;
    this.iceTilePattern = null;
    this.desertDunesTilePattern = null;
    this.desertMesaTilePattern = null;
    this.detailSpritesReady = false;
    this.deciduousTreeImgs = [];
    this.alpinePineImgs = [];
    this.snowPineImgs = [];
    this.desertRockCactusImg = null;
    this.desertOasisPalmsImg = null;
    this.rockOutcropImg = null;
    if (this.scene.textures.exists('terrain_overview')) this.scene.textures.remove('terrain_overview');
  }
}
