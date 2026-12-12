import Phaser from 'phaser';
import { COLLISION_CAT, COLLISION_MASK } from '../physics/CollisionLayers';
import { type TreeWindFilterHandle, createTreeWindController } from '../systems/TreeWindFilter';
import { WORLD_GEOGRAPHY_CONFIG } from './WorldGeographyConfig';
import {
  WorldBiomeSystem,
  type TerrainSlopeSample,
  type WorldBiome,
} from './WorldBiomeSystem';
import {
  TERRAIN_PAINT_CATALOG,
  TERRAIN_PAINT_MAP,
  WorldPaintedSurface,
  isWaterPaintMaterial,
  simplifyPaintPoints,
  type TerrainPaintEdgeMode,
  type TerrainPaintMaterial,
  type TerrainPaintMaterialInfo,
  type TerrainPaintPoint,
  type TerrainPaintStroke,
  type TerrainPaintStrokeInput,
} from './WorldPaintedSurface';
import {
  TERRAIN_CHUNK_TEXEL_RES,
  TERRAIN_CHUNK_WORLD_PX,
  WorldChunkRenderer,
} from './WorldChunkRenderer';
import { cancelWorldMapBackdropPrewarm } from './WorldMapBackdropCache';
import { WorldOverviewCache } from './WorldOverviewCache';
import type { LandPatchRect } from './worldOverviewMath';

export {
  TERRAIN_PAINT_CATALOG,
  TERRAIN_PAINT_MAP,
  isWaterPaintMaterial,
  simplifyPaintPoints,
  type TerrainPaintEdgeMode,
  type TerrainPaintMaterial,
  type TerrainPaintMaterialInfo,
  type TerrainPaintPoint,
  type TerrainPaintStroke,
  type TerrainPaintStrokeInput,
  type TerrainSlopeSample,
  type WorldBiome,
};

/**
 * Procedural island terrain facade — composes `WorldBiomeSystem` (landmass, elevation,
 * biomes, regions), `WorldPaintedSurface` (freeform 16 px pixelated terrain strokes & grip),
 * `WorldChunkRenderer` (Canvas2D chunk/overview/detail rendering), and local Matter.js tree
 * trunk collider streaming behind the existing `WorldTerrain` API.
 */

const CHUNK = TERRAIN_CHUNK_WORLD_PX; // 1024 world px per chunk
const RES = TERRAIN_CHUNK_TEXEL_RES; // 512 internal canvas resolution per chunk
const TRUNK_CELL = 256; // 4×4 sub-cells per terrain chunk for local Matter trunk streaming
const TRUNK_SUBS_PER_CHUNK = CHUNK / TRUNK_CELL; // 4

export class WorldTerrain {
  public static readonly DEFAULT_SEED = 20260111;

  private scene: Phaser.Scene;
  private readonly biomeSystem: WorldBiomeSystem;
  private readonly paintedSurface: WorldPaintedSurface;
  private readonly chunkRenderer: WorldChunkRenderer;

  private chunks = new Map<string, Phaser.GameObjects.Image>();
  private canopyChunks = new Map<string, Phaser.GameObjects.Image>();
  private canopyContainer: Phaser.GameObjects.Container | null = null;
  private canopyWindFilter: TreeWindFilterHandle | null = null;
  private trunkSubCells = new Map<string, Array<{ x: number; y: number; r: number }>>();
  private activeTrunkBodies = new Map<string, MatterJS.BodyType[]>();
  private lastTrunkCenterCell: { scx: number; scy: number } | null = null;
  private rockSubCells = new Map<string, Array<{ x: number; y: number; r: number }>>();
  private activeRockBodies = new Map<string, MatterJS.BodyType[]>();
  private lastRockCenterCell: { scx: number; scy: number } | null = null;
  private overviewImg: Phaser.GameObjects.Image | null = null;
  private lightingEnabled: boolean = false;
  private lastViewBoundsKey = '';
  private ambientTint = 0xffffff;
  private queue = new Set<string>();
  private dirtyChunks = new Set<string>();
  private unsubOverview: (() => void) | null = null;
  private destroyed = false;

  constructor(scene: Phaser.Scene, seed = WorldTerrain.DEFAULT_SEED) {
    this.scene = scene;
    this.biomeSystem = new WorldBiomeSystem(seed);
    this.paintedSurface = new WorldPaintedSurface(CHUNK);
    this.chunkRenderer = new WorldChunkRenderer(scene, this.biomeSystem, this.paintedSurface);
  }

  public setLightingEnabled(enabled: boolean): void {
    if (this.lightingEnabled === enabled) return;
    this.lightingEnabled = enabled;
    for (const img of this.chunks.values()) {
      img.setLighting(enabled);
    }
    for (const img of this.canopyChunks.values()) {
      img.setLighting(false).setTint(this.ambientTint);
    }
    if (this.overviewImg) {
      this.overviewImg.setLighting(enabled);
    }
  }

  public setAmbientTint(ambientHex: number): void {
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

  public setLandPatches(patches: Array<{ x0: number; y0: number; x1: number; y1: number }>): void {
    this.biomeSystem.setLandPatches(patches);
  }

  public getSeed(): number {
    return this.biomeSystem.seed;
  }

  public getLandPatches(): ReadonlyArray<LandPatchRect> {
    return this.biomeSystem.getLandPatches();
  }

  public setTreeClearanceFn(fn: ((wx: number, wy: number, pad: number) => boolean) | null): void {
    this.chunkRenderer.setTreeClearanceFn(fn);
  }

  public invalidateChunks(): void {
    this.evictAll();
  }

  public refreshTileTextures(): boolean {
    if (!this.chunkRenderer.refreshAssets()) return false;
    for (const key of this.chunks.keys()) {
      this.dirtyChunks.add(key);
      this.queue.delete(key);
    }
    return true;
  }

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
    this.clearChunkRocks(cx, cy);
  }

  private clearChunkRocks(cx: number, cy: number): void {
    const baseX = cx * TRUNK_SUBS_PER_CHUNK;
    const baseY = cy * TRUNK_SUBS_PER_CHUNK;
    for (let dy = 0; dy < TRUNK_SUBS_PER_CHUNK; dy++) {
      for (let dx = 0; dx < TRUNK_SUBS_PER_CHUNK; dx++) {
        const subKey = `${baseX + dx}_${baseY + dy}`;
        this.rockSubCells.delete(subKey);
        const bodies = this.activeRockBodies.get(subKey);
        if (bodies) {
          for (const b of bodies) this.scene.matter.world.remove(b);
          this.activeRockBodies.delete(subKey);
        }
      }
    }
  }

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

  private registerChunkRocks(
    cx: number,
    cy: number,
    rocks: Array<{ x: number; y: number; r: number }>,
  ): void {
    if (rocks.length === 0) return;

    const touchedSubs = new Set<string>();
    for (const t of rocks) {
      const scx = Math.floor(t.x / TRUNK_CELL);
      const scy = Math.floor(t.y / TRUNK_CELL);
      const subKey = `${scx}_${scy}`;
      let list = this.rockSubCells.get(subKey);
      if (!list) {
        list = [];
        this.rockSubCells.set(subKey, list);
      }
      list.push(t);
      touchedSubs.add(subKey);
    }

    if (this.lastRockCenterCell) {
      const { scx: ccx, scy: ccy } = this.lastRockCenterCell;
      for (const subKey of touchedSubs) {
        const [sx, sy] = subKey.split('_').map(Number);
        if (Math.abs(sx - ccx) <= 2 && Math.abs(sy - ccy) <= 2) {
          this.activateRockSubCell(subKey);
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

  private activateRockSubCell(subKey: string): void {
    const existing = this.activeRockBodies.get(subKey);
    if (existing) {
      for (const b of existing) this.scene.matter.world.remove(b);
      this.activeRockBodies.delete(subKey);
    }
    const list = this.rockSubCells.get(subKey);
    if (!list || list.length === 0) return;
    const matter = this.scene.matter;
    if (!matter?.add || !matter?.world) return;

    const bodies: MatterJS.BodyType[] = [];
    for (const t of list) {
      const body = matter.add.circle(t.x, t.y, t.r, {
        isStatic: true,
        friction: 0.9,
        restitution: 0.05,
        label: 'obstacle_rock_outcrop',
        collisionFilter: { category: COLLISION_CAT.GROUND_OBS, mask: COLLISION_MASK.GROUND_OBS },
      }) as unknown as MatterJS.BodyType;
      if (body) bodies.push(body);
    }
    if (bodies.length > 0) {
      this.activeRockBodies.set(subKey, bodies);
    }
  }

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

  public getTrunkColliderStats(): { activeSubCells: number; activeBodies: number; indexedSubCells: number } {
    let activeBodies = 0;
    for (const list of this.activeTrunkBodies.values()) activeBodies += list.length;
    return {
      activeSubCells: this.activeTrunkBodies.size,
      activeBodies,
      indexedSubCells: this.trunkSubCells.size,
    };
  }

  public updateRockColliders(centerX: number, centerY: number): void {
    const scx = Math.floor(centerX / TRUNK_CELL);
    const scy = Math.floor(centerY / TRUNK_CELL);
    if (this.lastRockCenterCell && this.lastRockCenterCell.scx === scx && this.lastRockCenterCell.scy === scy) {
      return;
    }
    this.lastRockCenterCell = { scx, scy };

    const keep = new Set<string>();
    for (let dy = -2; dy <= 2; dy++) {
      for (let dx = -2; dx <= 2; dx++) {
        const subKey = `${scx + dx}_${scy + dy}`;
        keep.add(subKey);
        if (!this.activeRockBodies.has(subKey) && this.rockSubCells.has(subKey)) {
          this.activateRockSubCell(subKey);
        }
      }
    }

    for (const [subKey, bodies] of Array.from(this.activeRockBodies.entries())) {
      if (!keep.has(subKey)) {
        for (const b of bodies) this.scene.matter.world.remove(b);
        this.activeRockBodies.delete(subKey);
      }
    }
  }

  public getRockColliderStats(): { activeSubCells: number; activeBodies: number; indexedSubCells: number } {
    let activeBodies = 0;
    for (const list of this.activeRockBodies.values()) activeBodies += list.length;
    return {
      activeSubCells: this.activeRockBodies.size,
      activeBodies,
      indexedSubCells: this.rockSubCells.size,
    };
  }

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

  public getTreeTrunksInAABB(
    minX: number,
    minY: number,
    maxX: number,
    maxY: number,
    options?: {
      originX?: number;
      originY?: number;
      heading?: number;
      halfAngle?: number;
      maxCount?: number;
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

  public getRockCollidersInAABB(
    minX: number,
    minY: number,
    maxX: number,
    maxY: number,
    options?: {
      out?: Array<{ id: string; x: number; y: number; r: number }>;
      maxCount?: number;
    },
  ): Array<{ id: string; x: number; y: number; r: number }> {
    const out = options?.out ?? [];
    out.length = 0;
    const maxCount = options?.maxCount ?? 0;

    const scx0 = Math.floor(minX / TRUNK_CELL);
    const scy0 = Math.floor(minY / TRUNK_CELL);
    const scx1 = Math.floor(maxX / TRUNK_CELL);
    const scy1 = Math.floor(maxY / TRUNK_CELL);
    for (let scy = scy0; scy <= scy1; scy++) {
      for (let scx = scx0; scx <= scx1; scx++) {
        const list = this.rockSubCells.get(`${scx}_${scy}`);
        if (!list) continue;
        for (let i = 0; i < list.length; i++) {
          const t = list[i];
          if (t.x + t.r < minX || t.x - t.r > maxX || t.y + t.r < minY || t.y - t.r > maxY) continue;
          out.push({ id: `prock_${scx}_${scy}_${i}`, x: t.x, y: t.y, r: t.r });
        }
      }
    }

    if (maxCount > 0 && out.length > maxCount) {
      const ox = (minX + maxX) * 0.5;
      const oy = (minY + maxY) * 0.5;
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
  // PAINTED TERRAIN SURFACE DELEGATION (B2 / B7)
  // ======================================================================

  public getPaintStrokes(): readonly TerrainPaintStroke[] {
    return this.paintedSurface.getPaintStrokes();
  }

  public getPaintStrokeCount(): number {
    return this.paintedSurface.getPaintStrokeCount();
  }

  public addPaintStroke(input: TerrainPaintStrokeInput): TerrainPaintStroke | null {
    const added = this.paintedSurface.addPaintStroke(input);
    if (!added) return null;
    this.invalidateRegion(added.bounds.minX, added.bounds.minY, added.bounds.maxX, added.bounds.maxY, true);
    return added.stroke;
  }

  public erasePaintAt(eraserPoints: TerrainPaintPoint[], eraseRadius: number): boolean {
    const res = this.paintedSurface.erasePaintAt(eraserPoints, eraseRadius);
    if (res.changed && res.dirtyBounds) {
      const b = res.dirtyBounds;
      this.invalidateRegion(b.minX, b.minY, b.maxX, b.maxY, true);
    }
    return res.changed;
  }

  public clearAllPaintStrokes(): boolean {
    const res = this.paintedSurface.clearAllPaintStrokes();
    if (res.changed && res.dirtyBounds) {
      const b = res.dirtyBounds;
      this.invalidateRegion(b.minX, b.minY, b.maxX, b.maxY, true);
    }
    return res.changed;
  }

  public toPaintJSON(): TerrainPaintStroke[] {
    return this.paintedSurface.toPaintJSON();
  }

  public fromPaintJSON(raw: unknown): void {
    this.paintedSurface.fromPaintJSON(raw);
  }

  public getPaintedMaterialAt(x: number, y: number): TerrainPaintMaterial | null {
    return this.paintedSurface.getPaintedMaterialAt(x, y, (wx, wy) => this.biomeSystem.isWater(wx, wy));
  }

  public paintedGripAt(x: number, y: number): number {
    return this.paintedSurface.paintedGripAt(x, y, (wx, wy) => this.biomeSystem.isWater(wx, wy));
  }

  // ======================================================================
  // GEOGRAPHY, ELEVATION & BIOME DELEGATION (M3 / B7)
  // ======================================================================

  public static get ORIG_W() { return WORLD_GEOGRAPHY_CONFIG.bounds.origW; }
  public static get ORIG_H() { return WORLD_GEOGRAPHY_CONFIG.bounds.origH; }
  public static get WORLD_MIN_X() { return WORLD_GEOGRAPHY_CONFIG.bounds.worldMinX; }
  public static get WORLD_MIN_Y() { return WORLD_GEOGRAPHY_CONFIG.bounds.worldMinY; }
  public static get WORLD_W() { return WORLD_GEOGRAPHY_CONFIG.bounds.worldW; }
  public static get WORLD_H() { return WORLD_GEOGRAPHY_CONFIG.bounds.worldH; }
  public static get WORLD_SPAN_W() { return WorldTerrain.WORLD_W - WorldTerrain.WORLD_MIN_X; }
  public static get WORLD_SPAN_H() { return WorldTerrain.WORLD_H - WorldTerrain.WORLD_MIN_Y; }
  public static readonly ALPINE_GRADE_SCALE = WORLD_GEOGRAPHY_CONFIG.alpineGradeScale;

  public coastMetric(x: number, y: number): number {
    return this.biomeSystem.coastMetric(x, y);
  }

  public isWater(x: number, y: number): boolean {
    return this.biomeSystem.isWater(x, y);
  }

  public isBeach(x: number, y: number): boolean {
    return this.biomeSystem.isBeach(x, y);
  }

  public elevationAt(x: number, y: number, knownCoastMetric?: number): number {
    return this.biomeSystem.elevationAt(x, y, knownCoastMetric);
  }

  public slopeAt(x: number, y: number): TerrainSlopeSample {
    return this.biomeSystem.slopeAt(x, y);
  }

  public biomeAt(x: number, y: number, knownAlt?: number): WorldBiome {
    return this.biomeSystem.biomeAt(x, y, knownAlt);
  }

  public regionAt(x: number, y: number, knownCoastMetric?: number, knownAlt?: number): number {
    return this.biomeSystem.regionAt(x, y, knownCoastMetric, knownAlt);
  }

  public shoreKindAt(x: number, y: number, knownAlt?: number): 'snow' | 'desert' | 'rock' | 'sand' {
    return this.biomeSystem.shoreKindAt(x, y, knownAlt);
  }

  // ======================================================================
  // CHUNK VIEWPORT LIFECYCLE
  // ======================================================================

  public updateView(view: Phaser.Geom.Rectangle): void {
    const c0x = Math.floor(view.x / CHUNK);
    const c1x = Math.floor((view.x + view.width) / CHUNK);
    const c0y = Math.floor(view.y / CHUNK);
    const c1y = Math.floor((view.y + view.height) / CHUNK);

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

    if (this.queue.size > 0) {
      const maxBakesThisFrame = !this.overviewImg ? 8 : 1;
      let bakedCount = 0;
      for (const key of this.queue) {
        this.queue.delete(key);
        if (!this.chunks.has(key)) {
          const [cx, cy] = key.split('_').map(Number);
          this.ensureChunk(cx, cy);
          bakedCount++;
          if (bakedCount >= maxBakesThisFrame) break;
        }
      }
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

    for (const key of Array.from(this.chunks.keys())) {
      const sep = key.indexOf('_');
      const ecx = Number(key.slice(0, sep));
      const ecy = Number(key.slice(sep + 1));
      if (ecx < c0x - 1 || ecx > c1x + 1 || ecy < c0y - 1 || ecy > c1y + 1) {
        this.evictSingleChunk(key, ecx, ecy);
      }
    }
  }

  private evictAll(): void {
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

  public ensureOverview(): void {
    if (this.overviewImg || this.destroyed || this.scene.textures.exists('terrain_overview')) return;
    const patches = this.biomeSystem.getLandPatches();
    const sig = WorldOverviewCache.prewarm(this.biomeSystem.seed, patches);

    const attach = (source: CanvasImageSource, ow: number, oh: number) => {
      if (this.destroyed || this.overviewImg || !this.scene?.textures || !this.scene?.add) return;
      if (this.scene.textures.exists('terrain_overview')) return;
      const img = this.chunkRenderer.attachOverviewSource(
        source,
        ow,
        oh,
        this.lightingEnabled && this.chunks.size < 2,
      );
      if (img) {
        this.overviewImg = img;
        if (
          this.lastViewBoundsKey &&
          this.lastViewBoundsKey !== 'overview' &&
          this.queue.size === 0 &&
          this.chunks.size > 0
        ) {
          img.setVisible(false);
        }
      }
    };

    const ready = WorldOverviewCache.getReady(sig);
    if (ready) {
      attach(ready.overviewSource, ready.ow, ready.oh);
      return;
    }

    this.unsubOverview?.();
    this.unsubOverview = WorldOverviewCache.subscribe(sig, (res) => {
      this.unsubOverview = null;
      attach(res.overviewSource, res.ow, res.oh);
    });
  }

  private ensureChunk(cx: number, cy: number): void {
    const key = `${cx}_${cy}`;
    if (this.chunks.has(key)) return;

    const texKey = `terrain_${key}`;
    if (this.scene.textures.exists(texKey)) this.scene.textures.remove(texKey);
    const tex = this.scene.textures.createCanvas(texKey, RES, RES);
    if (!tex) return;
    const ctx = tex.getContext();

    const canopyCtx = this.chunkRenderer.prepareCanopyScratchCtx();
    const trunksOut: Array<{ x: number; y: number; r: number }> = [];
    const rocksOut: Array<{ x: number; y: number; r: number }> = [];
    const canopyCount = this.chunkRenderer.paintChunk(ctx, canopyCtx, cx, cy, trunksOut, rocksOut);
    tex.refresh();
    this.registerChunkTrunks(cx, cy, trunksOut);
    this.registerChunkRocks(cx, cy, rocksOut);

    const img = this.scene.add
      .image(cx * CHUNK, cy * CHUNK, texKey)
      .setOrigin(0, 0)
      .setDisplaySize(CHUNK, CHUNK)
      .setDepth(0)
      .setLighting(this.lightingEnabled);
    this.chunks.set(key, img);

    const canopyKey = `terrain_canopy_${key}`;
    if (this.scene.textures.exists(canopyKey)) this.scene.textures.remove(canopyKey);
    if (canopyCount > 0 && this.chunkRenderer.canopyScratchCanvas) {
      const cTex = this.scene.textures.createCanvas(canopyKey, RES, RES);
      if (cTex) {
        cTex.getContext().drawImage(this.chunkRenderer.canopyScratchCanvas, 0, 0);
        cTex.refresh();
        const cImg = this.scene.add
          .image(cx * CHUNK, cy * CHUNK, canopyKey)
          .setOrigin(0, 0)
          .setDisplaySize(CHUNK, CHUNK)
          .setTint(this.ambientTint)
          .setLighting(false);
        this.ensureCanopyContainer().add(cImg);
        this.canopyChunks.set(key, cImg);
      }
    }
  }

  public destroy(): void {
    this.destroyed = true;
    this.unsubOverview?.();
    this.unsubOverview = null;
    this.queue.clear();
    this.dirtyChunks.clear();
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
    for (const bodies of this.activeRockBodies.values()) {
      for (const b of bodies) this.scene.matter.world.remove(b);
    }
    this.activeRockBodies.clear();
    this.rockSubCells.clear();
    this.lastRockCenterCell = null;
    cancelWorldMapBackdropPrewarm(this);
    this.paintedSurface.clear();
    this.chunkRenderer.destroy();
    if (this.scene.textures.exists('terrain_overview')) this.scene.textures.remove('terrain_overview');
  }
}
