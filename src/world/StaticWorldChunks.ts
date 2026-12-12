import Phaser from 'phaser';
import { WorldTerrain } from './WorldTerrain';
import {
  BUILDING_ASSET_KEYS,
  STATIC_PROP_FLAT_KEYS,
  STATIC_PROP_SOLID_KEYS,
  STATIC_TRUCK_ASSET_KEYS,
  SpriteRegistry,
  type BuildingAssetKey,
  type PropAssetKey,
  type StaticTruckAssetKey,
} from '../systems/SpriteRegistry';

/**
 * Chunked GPU RenderTexture cache for static world vector geometry:
 *   flats (1) -> ground roads (2) -> roadFlats (2.4) -> rampBase (2.6) -> solids (3)
 *
 * Instead of walking tens of thousands of Phaser.Graphics vector commands on the
 * CPU every frame (which bottlenecks large 1080p/1440p/4K displays), each
 * 1024x1024 world chunk is rasterized ONCE into a pooled GPU RenderTexture with
 * WebGL mipmapping and drawn as a single textured quad per frame.
 *
 * Chunks invalidate automatically whenever `roadVersion` or `objectsVersion`
 * increments (keeping live Editor edits instantaneous) and stream ahead of the
 * camera with a lookahead margin so driving across chunk borders is seamless.
 */

export interface RoadSurfacePatterns {
  asphalt: CanvasPattern | null;
  cobble: CanvasPattern | null;
  dirt: CanvasPattern | null;
  snow: CanvasPattern | null;
  ice: CanvasPattern | null;
  desert_sand: CanvasPattern | null;
}

export interface FlatSurfacePatterns {
  concrete: CanvasPattern | null;
  asphalt: CanvasPattern | null;
  dirt: CanvasPattern | null;
}

export type FlatEmergencyVehicleKey = 'traffic_police_car' | 'traffic_ambulance';

export const STATIC_FLAT_EMERGENCY_KEYS: readonly FlatEmergencyVehicleKey[] = [
  'traffic_police_car',
  'traffic_ambulance',
] as const;

export type FlatSpriteImages = Partial<
  Record<PropAssetKey | FlatEmergencyVehicleKey, HTMLImageElement | HTMLCanvasElement>
>;

export type SolidSpriteImages = Partial<
  Record<BuildingAssetKey | PropAssetKey | StaticTruckAssetKey, HTMLImageElement | HTMLCanvasElement>
>;

export interface StaticChunkScratches {
  flats: Phaser.GameObjects.Graphics;
  roads: Phaser.GameObjects.Graphics;
  roadFlats: Phaser.GameObjects.Graphics;
  rampBase: Phaser.GameObjects.Graphics;
  solids: Phaser.GameObjects.Graphics;
  /** Optional world-translated Canvas2D scratch context for textured flat pads (docks, yards, parking bays). */
  flatCtx: CanvasRenderingContext2D | null;
  /** World-aligned seamless CanvasPatterns for flat pads, or null entries if unavailable. */
  flatPatterns: FlatSurfacePatterns;
  /** Loaded HTMLImageElement map for textured flat props (docks, exam docks). */
  flatImages: FlatSpriteImages;
  /** Optional world-translated Canvas2D scratch context for textured road surfaces (asphalt, cobble, dirt). */
  roadCtx: CanvasRenderingContext2D | null;
  /** World-aligned seamless CanvasPatterns for ground road surfaces, or null entries if unavailable. */
  roadPatterns: RoadSurfacePatterns;
  /** Optional world-translated Canvas2D scratch context for textured road-overlay surfaces (fuel aprons, flared entries) drawn above roads. */
  roadFlatCtx: CanvasRenderingContext2D | null;
  /** World-aligned seamless CanvasPatterns for road overlays, or null entries if unavailable. */
  roadFlatPatterns: FlatSurfacePatterns;
  /** Loaded HTMLImageElement map shared with road-overlay sprites (turnouts, flared entries). */
  roadFlatImages: FlatSpriteImages;
  /** Optional world-translated Canvas2D scratch context for textured building roofs & future static props. */
  solidCtx: CanvasRenderingContext2D | null;
  /** Loaded HTMLImageElement map for building roofs & future static props. */
  solidImages: SolidSpriteImages;
}

export interface StaticChunkBakeResult {
  roadCmds: number;
  objCmds: number;
  hasFlatTex?: boolean;
  hasRoadTex?: boolean;
  hasRoadFlatTex?: boolean;
  hasSolidTex?: boolean;
}

export interface StaticChunkStats {
  activeChunks: number;
  pooledChunks: number;
  visibleChunks: number;
  totalRoadCmds: number;
  totalObjCmds: number;
  bakeCount: number;
  fallbackActive: boolean;
}

interface ChunkEntry {
  key: string;
  cx: number;
  cy: number;
  rt: Phaser.GameObjects.RenderTexture;
  roadVersion: number;
  objectsVersion: number;
  roadCmds: number;
  objCmds: number;
  hasContent: boolean;
  lastUsedFrame: number;
  missingFlatKeys: Set<string>;
  missingSolidKeys: Set<string>;
}

const CHUNK_SIZE = 1024;
const MAX_CACHE = 56;
const LOOKAHEAD_PX = 200;

export class StaticWorldChunks {
  private scene: Phaser.Scene;
  private bakeFn: (chunkRect: Phaser.Geom.Rectangle, scratches: StaticChunkScratches) => StaticChunkBakeResult;
  private scratches: StaticChunkScratches;
  private chunks = new Map<string, ChunkEntry>();
  private rtPool: Phaser.GameObjects.RenderTexture[] = [];
  private lightingEnabled = false;
  private frameCounter = 0;
  private bakeCount = 0;
  private visibleChunkCount = 0;
  private fallbackActive = false;
  private minChunkX = Math.floor(WorldTerrain.WORLD_MIN_X / CHUNK_SIZE) - 1;
  private maxChunkX = Math.ceil(WorldTerrain.WORLD_W / CHUNK_SIZE);
  private minChunkY = Math.floor(WorldTerrain.WORLD_MIN_Y / CHUNK_SIZE) - 1;
  private maxChunkY = Math.ceil(WorldTerrain.WORLD_H / CHUNK_SIZE);
  private flatTex: Phaser.Textures.CanvasTexture | null = null;
  private flatImg: Phaser.GameObjects.Image | null = null;
  private flatPatterns: FlatSurfacePatterns = { concrete: null, asphalt: null, dirt: null };
  private flatImages: FlatSpriteImages = {};
  private roadTex: Phaser.Textures.CanvasTexture | null = null;
  private roadImg: Phaser.GameObjects.Image | null = null;
  private roadPatterns: RoadSurfacePatterns = { asphalt: null, cobble: null, dirt: null, snow: null, ice: null, desert_sand: null };
  private roadFlatTex: Phaser.Textures.CanvasTexture | null = null;
  private roadFlatImg: Phaser.GameObjects.Image | null = null;
  private roadFlatPatterns: FlatSurfacePatterns = { concrete: null, asphalt: null, dirt: null };
  private solidTex: Phaser.Textures.CanvasTexture | null = null;
  private solidImg: Phaser.GameObjects.Image | null = null;
  private solidImages: SolidSpriteImages = {};
  private surfaceInitDone = false;
  private flatScratchDirty = true;
  private roadScratchDirty = true;
  private roadFlatScratchDirty = true;
  private solidScratchDirty = true;
  private static readonly FLAT_SCRATCH_KEY = '__static_world_flat_scratch';
  private static readonly ROAD_SCRATCH_KEY = '__static_world_road_scratch';
  private static readonly ROAD_FLAT_SCRATCH_KEY = '__static_world_road_flat_scratch';
  private static readonly SOLID_SCRATCH_KEY = '__static_world_solid_scratch';

  constructor(
    scene: Phaser.Scene,
    bakeFn: (chunkRect: Phaser.Geom.Rectangle, scratches: StaticChunkScratches) => StaticChunkBakeResult,
  ) {
    this.scene = scene;
    this.bakeFn = bakeFn;
    // Offscreen scratch Graphics (add: false) always unlit so baked chunks store pure albedo
    this.scratches = {
      flats: scene.make.graphics(undefined, false).setLighting(false),
      roads: scene.make.graphics(undefined, false).setLighting(false),
      roadFlats: scene.make.graphics(undefined, false).setLighting(false),
      rampBase: scene.make.graphics(undefined, false).setLighting(false),
      solids: scene.make.graphics(undefined, false).setLighting(false),
      flatCtx: null,
      flatPatterns: { concrete: null, asphalt: null, dirt: null },
      flatImages: {},
      roadCtx: null,
      roadPatterns: { asphalt: null, cobble: null, dirt: null, snow: null, ice: null, desert_sand: null },
      roadFlatCtx: null,
      roadFlatPatterns: { concrete: null, asphalt: null, dirt: null },
      roadFlatImages: {},
      solidCtx: null,
      solidImages: {},
    };
  }

  /** Lazily initializes reusable 1024×1024 offscreen CanvasTextures for seamless road & flat-pad baking. */
  private ensureSurfaceScratches(): void {
    if (this.surfaceInitDone) return;
    this.surfaceInitDone = true;

    const asphaltImg = SpriteRegistry.getSourceImage(this.scene, 'tile_road_asphalt');
    const cobbleImg = SpriteRegistry.getSourceImage(this.scene, 'tile_road_cobble');
    const dirtImg = SpriteRegistry.getSourceImage(this.scene, 'tile_road_dirt');
    const snowImg = SpriteRegistry.getSourceImage(this.scene, 'tile_road_snow');
    const iceImg = SpriteRegistry.getSourceImage(this.scene, 'tile_road_ice');
    const desertSandImg = SpriteRegistry.getSourceImage(this.scene, 'tile_terrain_desert_dunes');
    const concreteImg = SpriteRegistry.getSourceImage(this.scene, 'tile_pad_concrete');

    const buildScaledPattern = (
      ctx: CanvasRenderingContext2D,
      img: HTMLImageElement | HTMLCanvasElement | null,
      scale: number,
    ): CanvasPattern | null => {
      if (!img) return null;
      const pat = ctx.createPattern(img, 'repeat');
      if (!pat) return null;
      // Every scale divides CHUNK_SIZE=1024 evenly -> 0 seams across chunk boundaries
      if (typeof DOMMatrix !== 'undefined' && typeof pat.setTransform === 'function') {
        pat.setTransform(new DOMMatrix().scale(scale, scale));
      }
      return pat;
    };

    if (asphaltImg || cobbleImg || dirtImg || snowImg || iceImg || desertSandImg) {
      if (this.scene.textures.exists(StaticWorldChunks.ROAD_SCRATCH_KEY)) {
        this.scene.textures.remove(StaticWorldChunks.ROAD_SCRATCH_KEY);
      }
      const tex = this.scene.textures.createCanvas(StaticWorldChunks.ROAD_SCRATCH_KEY, CHUNK_SIZE, CHUNK_SIZE);
      if (tex) {
        const ctx = tex.getContext();
        this.roadPatterns = {
          asphalt: buildScaledPattern(ctx, asphaltImg, 0.5),
          cobble: buildScaledPattern(ctx, cobbleImg, 0.25),
          dirt: buildScaledPattern(ctx, dirtImg, 0.5),
          snow: buildScaledPattern(ctx, snowImg, 0.5),
          ice: buildScaledPattern(ctx, iceImg, 0.5),
          desert_sand: buildScaledPattern(ctx, desertSandImg, 0.5),
        };
        if (
          this.roadPatterns.asphalt ||
          this.roadPatterns.cobble ||
          this.roadPatterns.dirt ||
          this.roadPatterns.snow ||
          this.roadPatterns.ice ||
          this.roadPatterns.desert_sand
        ) {
          this.roadTex = tex;
          this.roadImg = new Phaser.GameObjects.Image(
            this.scene,
            0,
            0,
            StaticWorldChunks.ROAD_SCRATCH_KEY,
          )
            .setOrigin(0, 0)
            .setLighting(false);
        } else {
          this.scene.textures.remove(StaticWorldChunks.ROAD_SCRATCH_KEY);
        }
      }
    }

    const loadedFlats: FlatSpriteImages = {};
    let loadedFlatImgCount = 0;
    for (const key of [...STATIC_PROP_FLAT_KEYS, ...STATIC_FLAT_EMERGENCY_KEYS]) {
      const img = SpriteRegistry.getSourceImage(this.scene, key);
      if (img) {
        loadedFlats[key] = img;
        loadedFlatImgCount++;
      }
    }
    this.flatImages = loadedFlats;

    if (concreteImg || asphaltImg || dirtImg || loadedFlatImgCount > 0) {
      if (this.scene.textures.exists(StaticWorldChunks.FLAT_SCRATCH_KEY)) {
        this.scene.textures.remove(StaticWorldChunks.FLAT_SCRATCH_KEY);
      }
      const tex = this.scene.textures.createCanvas(StaticWorldChunks.FLAT_SCRATCH_KEY, CHUNK_SIZE, CHUNK_SIZE);
      if (tex) {
        const ctx = tex.getContext();
        this.flatPatterns = {
          concrete: buildScaledPattern(ctx, concreteImg, 0.25),
          asphalt: buildScaledPattern(ctx, asphaltImg, 0.5),
          dirt: buildScaledPattern(ctx, dirtImg, 0.5),
        };
        if (this.flatPatterns.concrete || this.flatPatterns.asphalt || this.flatPatterns.dirt || loadedFlatImgCount > 0) {
          this.flatTex = tex;
          this.flatImg = new Phaser.GameObjects.Image(
            this.scene,
            0,
            0,
            StaticWorldChunks.FLAT_SCRATCH_KEY,
          )
            .setOrigin(0, 0)
            .setLighting(false);
        } else {
          this.scene.textures.remove(StaticWorldChunks.FLAT_SCRATCH_KEY);
        }
      }

      if (this.scene.textures.exists(StaticWorldChunks.ROAD_FLAT_SCRATCH_KEY)) {
        this.scene.textures.remove(StaticWorldChunks.ROAD_FLAT_SCRATCH_KEY);
      }
      const rfTex = this.scene.textures.createCanvas(StaticWorldChunks.ROAD_FLAT_SCRATCH_KEY, CHUNK_SIZE, CHUNK_SIZE);
      if (rfTex) {
        const ctx = rfTex.getContext();
        this.roadFlatPatterns = {
          concrete: buildScaledPattern(ctx, concreteImg, 0.25),
          asphalt: buildScaledPattern(ctx, asphaltImg, 0.5),
          dirt: buildScaledPattern(ctx, dirtImg, 0.5),
        };
        if (this.roadFlatPatterns.concrete || this.roadFlatPatterns.asphalt || this.roadFlatPatterns.dirt || loadedFlatImgCount > 0) {
          this.roadFlatTex = rfTex;
          this.roadFlatImg = new Phaser.GameObjects.Image(
            this.scene,
            0,
            0,
            StaticWorldChunks.ROAD_FLAT_SCRATCH_KEY,
          )
            .setOrigin(0, 0)
            .setLighting(false);
        } else {
          this.scene.textures.remove(StaticWorldChunks.ROAD_FLAT_SCRATCH_KEY);
        }
      }
    }

    const loadedSolids: SolidSpriteImages = {};
    let loadedSolidCount = 0;
    for (const key of [...BUILDING_ASSET_KEYS, ...STATIC_PROP_SOLID_KEYS, ...STATIC_TRUCK_ASSET_KEYS]) {
      const img = SpriteRegistry.getSourceImage(this.scene, key);
      if (img) {
        loadedSolids[key] = img;
        loadedSolidCount++;
      }
    }
    this.solidImages = loadedSolids;

    if (loadedSolidCount > 0) {
      if (this.scene.textures.exists(StaticWorldChunks.SOLID_SCRATCH_KEY)) {
        this.scene.textures.remove(StaticWorldChunks.SOLID_SCRATCH_KEY);
      }
      const tex = this.scene.textures.createCanvas(StaticWorldChunks.SOLID_SCRATCH_KEY, CHUNK_SIZE, CHUNK_SIZE);
      if (tex) {
        this.solidTex = tex;
        this.solidImg = new Phaser.GameObjects.Image(
          this.scene,
          0,
          0,
          StaticWorldChunks.SOLID_SCRATCH_KEY,
        )
          .setOrigin(0, 0)
          .setLighting(false);
      }
    }
  }

  public setLightingEnabled(enabled: boolean) {
    if (this.lightingEnabled === enabled) return;
    this.lightingEnabled = enabled;
    for (const entry of this.chunks.values()) {
      entry.rt.setLighting(enabled);
    }
    for (const rt of this.rtPool) {
      rt.setLighting(enabled);
    }
  }

  /** Forces all cached chunks to re-bake on next update (e.g. world reload). */
  public invalidateAll() {
    for (const entry of this.chunks.values()) {
      entry.roadVersion = -1;
      entry.objectsVersion = -1;
    }
  }

  /**
   * Picks up any newly loaded building/prop/static-truck textures streamed in the
   * background (Tier 2) and selectively invalidates ONLY cached chunks that had fallen
   * back because one of those exact sprite keys was missing during bake.
   */
  public refreshLoadedTextures(): boolean {
    const newlyLoadedSolid: string[] = [];
    for (const key of [...BUILDING_ASSET_KEYS, ...STATIC_PROP_SOLID_KEYS, ...STATIC_TRUCK_ASSET_KEYS]) {
      if (this.solidImages[key]) continue;
      const img = SpriteRegistry.getSourceImage(this.scene, key);
      if (img) {
        this.solidImages[key] = img;
        newlyLoadedSolid.push(key);
      }
    }

    const newlyLoadedFlat: string[] = [];
    for (const key of [...STATIC_PROP_FLAT_KEYS, ...STATIC_FLAT_EMERGENCY_KEYS]) {
      if (this.flatImages[key]) continue;
      const img = SpriteRegistry.getSourceImage(this.scene, key);
      if (img) {
        this.flatImages[key] = img;
        newlyLoadedFlat.push(key);
      }
    }

    if (newlyLoadedSolid.length === 0 && newlyLoadedFlat.length === 0) return false;

    const hadSolidTex = Boolean(this.solidTex && this.solidImg);
    if (!hadSolidTex && newlyLoadedSolid.length > 0) {
      if (this.scene.textures.exists(StaticWorldChunks.SOLID_SCRATCH_KEY)) {
        this.scene.textures.remove(StaticWorldChunks.SOLID_SCRATCH_KEY);
      }
      const tex = this.scene.textures.createCanvas(StaticWorldChunks.SOLID_SCRATCH_KEY, CHUNK_SIZE, CHUNK_SIZE);
      if (tex) {
        this.solidTex = tex;
        this.solidImg = new Phaser.GameObjects.Image(
          this.scene,
          0,
          0,
          StaticWorldChunks.SOLID_SCRATCH_KEY,
        )
          .setOrigin(0, 0)
          .setLighting(false);
      }
    }
    this.scratches.solidImages = this.solidImages;
    const createdSolidTexNow = !hadSolidTex && Boolean(this.solidTex && this.solidImg);

    const hadFlatTex = Boolean(this.flatTex && this.flatImg);
    if (!hadFlatTex && newlyLoadedFlat.length > 0) {
      if (this.scene.textures.exists(StaticWorldChunks.FLAT_SCRATCH_KEY)) {
        this.scene.textures.remove(StaticWorldChunks.FLAT_SCRATCH_KEY);
      }
      const tex = this.scene.textures.createCanvas(StaticWorldChunks.FLAT_SCRATCH_KEY, CHUNK_SIZE, CHUNK_SIZE);
      if (tex) {
        this.flatTex = tex;
        this.flatImg = new Phaser.GameObjects.Image(
          this.scene,
          0,
          0,
          StaticWorldChunks.FLAT_SCRATCH_KEY,
        )
          .setOrigin(0, 0)
          .setLighting(false);
      }
    }
    this.scratches.flatImages = this.flatImages;
    this.scratches.roadFlatImages = this.flatImages;
    const createdFlatTexNow = !hadFlatTex && Boolean(this.flatTex && this.flatImg);
    const hadRoadFlatTex = Boolean(this.roadFlatTex && this.roadFlatImg);
    if (!hadRoadFlatTex && newlyLoadedFlat.length > 0) {
      if (this.scene.textures.exists(StaticWorldChunks.ROAD_FLAT_SCRATCH_KEY)) {
        this.scene.textures.remove(StaticWorldChunks.ROAD_FLAT_SCRATCH_KEY);
      }
      const rfTex = this.scene.textures.createCanvas(StaticWorldChunks.ROAD_FLAT_SCRATCH_KEY, CHUNK_SIZE, CHUNK_SIZE);
      if (rfTex) {
        this.roadFlatTex = rfTex;
        this.roadFlatImg = new Phaser.GameObjects.Image(
          this.scene,
          0,
          0,
          StaticWorldChunks.ROAD_FLAT_SCRATCH_KEY,
        )
          .setOrigin(0, 0)
          .setLighting(false);
      }
    }
    const createdRoadFlatTexNow = !hadRoadFlatTex && Boolean(this.roadFlatTex && this.roadFlatImg);

    for (const entry of this.chunks.values()) {
      if (createdSolidTexNow || createdFlatTexNow || createdRoadFlatTexNow) {
        entry.roadVersion = -1;
        entry.objectsVersion = -1;
        entry.missingSolidKeys.clear();
        entry.missingFlatKeys.clear();
        continue;
      }
      let dirty = false;
      if (entry.missingSolidKeys.size > 0) {
        for (const k of newlyLoadedSolid) {
          if (entry.missingSolidKeys.has(k)) {
            dirty = true;
            break;
          }
        }
      }
      if (!dirty && entry.missingFlatKeys.size > 0) {
        for (const k of newlyLoadedFlat) {
          if (entry.missingFlatKeys.has(k)) {
            dirty = true;
            break;
          }
        }
      }
      if (dirty) {
        entry.roadVersion = -1;
        entry.objectsVersion = -1;
      }
    }
    return true;
  }

  /**
   * Streams and bakes static ground+road+solid chunks covering `view`.
   * Returns `{ fallbackActive: true }` only on extreme Editor overview zoom-outs
   * where more than `MAX_CACHE` chunks would be simultaneously visible.
   */
  public update(
    view: Phaser.Geom.Rectangle,
    roadVersion: number,
    objectsVersion: number,
    opts?: {
      immediate?: boolean;
      maxPrefetchBakes?: number;
      roadDirtyBounds?: { version: number; minX: number; minY: number; maxX: number; maxY: number } | null;
      maxVisibleRebakes?: number;
    },
  ): { fallbackActive: boolean } {
    this.frameCounter++;
    const immediate = opts?.immediate ?? false;
    const maxPrefetchBakes = opts?.maxPrefetchBakes ?? 1;
    const dirtyBounds = opts?.roadDirtyBounds;
    const maxVisibleRebakes = immediate ? Infinity : (opts?.maxVisibleRebakes ?? Infinity);

    const vc0x = Math.max(this.minChunkX, Math.floor(view.x / CHUNK_SIZE));
    const vc1x = Math.min(this.maxChunkX, Math.floor((view.x + view.width) / CHUNK_SIZE));
    const vc0y = Math.max(this.minChunkY, Math.floor(view.y / CHUNK_SIZE));
    const vc1y = Math.min(this.maxChunkY, Math.floor((view.y + view.height) / CHUNK_SIZE));

    const visW = Math.max(0, vc1x - vc0x + 1);
    const visH = Math.max(0, vc1y - vc0y + 1);
    const visCount = visW * visH;

    // Extreme zoom-out guard (Editor whole-island overview): avoid allocating 140+ RenderTextures
    if (visCount > MAX_CACHE) {
      if (!this.fallbackActive) {
        this.fallbackActive = true;
        for (const entry of this.chunks.values()) {
          entry.rt.setVisible(false);
        }
      }
      this.visibleChunkCount = 0;
      return { fallbackActive: true };
    }

    if (this.fallbackActive) {
      this.fallbackActive = false;
      for (const entry of this.chunks.values()) {
        entry.rt.setVisible(entry.hasContent);
      }
    }

    this.visibleChunkCount = visCount;

    const chunkTouchesDirtyRoad = (cx: number, cy: number): boolean => {
      if (!dirtyBounds || dirtyBounds.version !== roadVersion) return true;
      const wx0 = cx * CHUNK_SIZE - 240;
      const wy0 = cy * CHUNK_SIZE - 240;
      const wx1 = (cx + 1) * CHUNK_SIZE + 240;
      const wy1 = (cy + 1) * CHUNK_SIZE + 240;
      return !(
        dirtyBounds.maxX < wx0 ||
        dirtyBounds.minX > wx1 ||
        dirtyBounds.maxY < wy0 ||
        dirtyBounds.minY > wy1
      );
    };

    // 1. Ensure EVERY chunk intersecting the live visible viewport is present & up-to-date.
    //    New chunks bake immediately; existing chunks untouched by single-road edits fast-forward in O(1);
    //    existing dirty chunks respect `maxVisibleRebakes` closest to viewport center first.
    const dirtyExisting: Array<{ entry: ChunkEntry; distSq: number }> = [];
    const viewCx = view.x + view.width * 0.5;
    const viewCy = view.y + view.height * 0.5;

    for (let cy = vc0y; cy <= vc1y; cy++) {
      for (let cx = vc0x; cx <= vc1x; cx++) {
        const key = `${cx}_${cy}`;
        const existing = this.chunks.get(key);
        if (existing) {
          existing.lastUsedFrame = this.frameCounter;
          if (
            existing.objectsVersion === objectsVersion &&
            existing.roadVersion === roadVersion - 1 &&
            dirtyBounds?.version === roadVersion &&
            !chunkTouchesDirtyRoad(cx, cy)
          ) {
            existing.roadVersion = roadVersion;
          } else if (existing.roadVersion !== roadVersion || existing.objectsVersion !== objectsVersion) {
            if (maxVisibleRebakes === Infinity) {
              this.bakeIntoEntry(existing, roadVersion, objectsVersion);
            } else {
              const midX = (cx + 0.5) * CHUNK_SIZE;
              const midY = (cy + 0.5) * CHUNK_SIZE;
              const dx = midX - viewCx;
              const dy = midY - viewCy;
              dirtyExisting.push({ entry: existing, distSq: dx * dx + dy * dy });
            }
          }
          existing.rt.setVisible(existing.hasContent);
        } else {
          this.createAndBakeChunk(cx, cy, roadVersion, objectsVersion);
        }
      }
    }

    if (dirtyExisting.length > 0) {
      dirtyExisting.sort((a, b) => a.distSq - b.distSq);
      const count = Math.min(dirtyExisting.length, maxVisibleRebakes);
      for (let i = 0; i < count; i++) {
        const { entry } = dirtyExisting[i];
        this.bakeIntoEntry(entry, roadVersion, objectsVersion);
        entry.rt.setVisible(entry.hasContent);
      }
    }

    // 2. Lookahead pre-baking around the viewport so driving into adjacent chunks is hiccup-free
    const pc0x = Math.max(this.minChunkX, Math.floor((view.x - LOOKAHEAD_PX) / CHUNK_SIZE));
    const pc1x = Math.min(this.maxChunkX, Math.floor((view.x + view.width + LOOKAHEAD_PX) / CHUNK_SIZE));
    const pc0y = Math.max(this.minChunkY, Math.floor((view.y - LOOKAHEAD_PX) / CHUNK_SIZE));
    const pc1y = Math.min(this.maxChunkY, Math.floor((view.y + view.height + LOOKAHEAD_PX) / CHUNK_SIZE));

    let prefetchDone = 0;
    for (let cy = pc0y; cy <= pc1y; cy++) {
      for (let cx = pc0x; cx <= pc1x; cx++) {
        if (cx >= vc0x && cx <= vc1x && cy >= vc0y && cy <= vc1y) continue;
        const key = `${cx}_${cy}`;
        const existing = this.chunks.get(key);
        if (existing) {
          existing.lastUsedFrame = this.frameCounter;
          if (
            existing.objectsVersion === objectsVersion &&
            existing.roadVersion === roadVersion - 1 &&
            dirtyBounds?.version === roadVersion &&
            !chunkTouchesDirtyRoad(cx, cy)
          ) {
            existing.roadVersion = roadVersion;
          } else if (
            (existing.roadVersion !== roadVersion || existing.objectsVersion !== objectsVersion) &&
            (immediate || prefetchDone < maxPrefetchBakes)
          ) {
            this.bakeIntoEntry(existing, roadVersion, objectsVersion);
            prefetchDone++;
          }
          existing.rt.setVisible(existing.hasContent);
        } else if (immediate || prefetchDone < maxPrefetchBakes) {
          this.createAndBakeChunk(cx, cy, roadVersion, objectsVersion);
          prefetchDone++;
        }
      }
    }

    // 3. Evict LRU chunks beyond MAX_CACHE into the RT pool (zero GPU reallocation!)
    if (this.chunks.size > MAX_CACHE) {
      const candidates: ChunkEntry[] = [];
      for (const entry of this.chunks.values()) {
        if (entry.cx < pc0x - 1 || entry.cx > pc1x + 1 || entry.cy < pc0y - 1 || entry.cy > pc1y + 1) {
          candidates.push(entry);
        }
      }
      candidates.sort((a, b) => a.lastUsedFrame - b.lastUsedFrame);
      for (const evict of candidates) {
        if (this.chunks.size <= MAX_CACHE) break;
        this.chunks.delete(evict.key);
        evict.rt.setVisible(false);
        this.rtPool.push(evict.rt);
      }
    }

    return { fallbackActive: false };
  }

  private createAndBakeChunk(cx: number, cy: number, roadVersion: number, objectsVersion: number) {
    const worldX = cx * CHUNK_SIZE;
    const worldY = cy * CHUNK_SIZE;
    let rt = this.rtPool.pop();
    if (!rt) {
      rt = this.scene.add
        .renderTexture(worldX, worldY, CHUNK_SIZE, CHUNK_SIZE)
        .setOrigin(0, 0)
        .setDepth(3)
        .setLighting(this.lightingEnabled);
    } else {
      rt.setPosition(worldX, worldY)
        .setDepth(3)
        .setLighting(this.lightingEnabled)
        .setVisible(true);
    }

    const entry: ChunkEntry = {
      key: `${cx}_${cy}`,
      cx,
      cy,
      rt,
      roadVersion: -1,
      objectsVersion: -1,
      roadCmds: 0,
      objCmds: 0,
      hasContent: false,
      lastUsedFrame: this.frameCounter,
      missingFlatKeys: new Set<string>(),
      missingSolidKeys: new Set<string>(),
    };
    this.chunks.set(entry.key, entry);
    this.bakeIntoEntry(entry, roadVersion, objectsVersion);
  }

  private bakeIntoEntry(entry: ChunkEntry, roadVersion: number, objectsVersion: number) {
    const worldX = entry.cx * CHUNK_SIZE;
    const worldY = entry.cy * CHUNK_SIZE;
    const { flats, roads, roadFlats, rampBase, solids } = this.scratches;

    flats.clear();
    roads.clear();
    roadFlats.clear();
    rampBase.clear();
    solids.clear();

    this.ensureSurfaceScratches();

    entry.missingFlatKeys.clear();
    const missingFlatSet = entry.missingFlatKeys;
    const trackedFlatImages = new Proxy(this.flatImages, {
      get(target, prop) {
        if (typeof prop === 'string') {
          const val = target[prop as keyof FlatSpriteImages];
          if (!val) missingFlatSet.add(prop);
          return val;
        }
        return undefined;
      },
    });

    let fctx: CanvasRenderingContext2D | null = null;
    if (this.flatTex) {
      fctx = this.flatTex.getContext();
      fctx.setTransform(1, 0, 0, 1, 0, 0);
      if (this.flatScratchDirty) {
        fctx.clearRect(0, 0, CHUNK_SIZE, CHUNK_SIZE);
        this.flatScratchDirty = false;
      }
      fctx.save();
      fctx.translate(-worldX, -worldY);
      this.scratches.flatCtx = fctx;
      this.scratches.flatPatterns = this.flatPatterns;
      this.scratches.flatImages = trackedFlatImages;
    } else {
      this.scratches.flatCtx = null;
      this.scratches.flatPatterns = { concrete: null, asphalt: null, dirt: null };
      this.scratches.flatImages = trackedFlatImages;
    }

    let rctx: CanvasRenderingContext2D | null = null;
    if (this.roadTex) {
      rctx = this.roadTex.getContext();
      rctx.setTransform(1, 0, 0, 1, 0, 0);
      if (this.roadScratchDirty) {
        rctx.clearRect(0, 0, CHUNK_SIZE, CHUNK_SIZE);
        this.roadScratchDirty = false;
      }
      rctx.save();
      // Translate into world-space so all road vertices & seamless patterns align 1:1 across chunk borders
      rctx.translate(-worldX, -worldY);
      this.scratches.roadCtx = rctx;
      this.scratches.roadPatterns = this.roadPatterns;
    } else {
      this.scratches.roadCtx = null;
      this.scratches.roadPatterns = { asphalt: null, cobble: null, dirt: null, snow: null, ice: null, desert_sand: null };
    }

    let rfctx: CanvasRenderingContext2D | null = null;
    if (this.roadFlatTex) {
      rfctx = this.roadFlatTex.getContext();
      rfctx.setTransform(1, 0, 0, 1, 0, 0);
      if (this.roadFlatScratchDirty) {
        rfctx.clearRect(0, 0, CHUNK_SIZE, CHUNK_SIZE);
        this.roadFlatScratchDirty = false;
      }
      rfctx.save();
      rfctx.translate(-worldX, -worldY);
      this.scratches.roadFlatCtx = rfctx;
      this.scratches.roadFlatPatterns = this.roadFlatPatterns;
      this.scratches.roadFlatImages = trackedFlatImages;
    } else {
      this.scratches.roadFlatCtx = null;
      this.scratches.roadFlatPatterns = { concrete: null, asphalt: null, dirt: null };
      this.scratches.roadFlatImages = trackedFlatImages;
    }

    entry.missingSolidKeys.clear();
    const missingSet = entry.missingSolidKeys;
    const trackedSolidImages = new Proxy(this.solidImages, {
      get(target, prop) {
        if (typeof prop === 'string') {
          const val = target[prop as keyof SolidSpriteImages];
          if (!val) missingSet.add(prop);
          return val;
        }
        return undefined;
      },
    });

    let sctx: CanvasRenderingContext2D | null = null;
    if (this.solidTex) {
      sctx = this.solidTex.getContext();
      sctx.setTransform(1, 0, 0, 1, 0, 0);
      if (this.solidScratchDirty) {
        sctx.clearRect(0, 0, CHUNK_SIZE, CHUNK_SIZE);
        this.solidScratchDirty = false;
      }
      sctx.save();
      sctx.translate(-worldX, -worldY);
      sctx.imageSmoothingEnabled = true;
      sctx.imageSmoothingQuality = 'medium';
      this.scratches.solidCtx = sctx;
      this.scratches.solidImages = trackedSolidImages;
    } else {
      this.scratches.solidCtx = null;
      this.scratches.solidImages = trackedSolidImages;
    }

    const chunkRect = new Phaser.Geom.Rectangle(worldX, worldY, CHUNK_SIZE, CHUNK_SIZE);
    const res = this.bakeFn(chunkRect, this.scratches);

    if (fctx) fctx.restore();
    if (rctx) rctx.restore();
    if (rfctx) rfctx.restore();
    if (sctx) sctx.restore();

    if (res.hasFlatTex) this.flatScratchDirty = true;
    if (res.hasRoadTex) this.roadScratchDirty = true;
    if (res.hasRoadFlatTex) this.roadFlatScratchDirty = true;
    if (res.hasSolidTex) this.solidScratchDirty = true;

    const hasContent = Boolean(
      res.hasFlatTex ||
      res.hasRoadTex ||
      res.hasRoadFlatTex ||
      res.hasSolidTex ||
      flats.commandBuffer.length > 0 ||
      roads.commandBuffer.length > 0 ||
      roadFlats.commandBuffer.length > 0 ||
      rampBase.commandBuffer.length > 0 ||
      solids.commandBuffer.length > 0,
    );

    const rt = entry.rt;
    if (!hasContent) {
      if (entry.hasContent) rt.clear();
      entry.hasContent = false;
      rt.setVisible(false);
    } else {
      rt.clear();
      // Draw layers in strict painter's order:
      // textured flat pads -> flat vector markings/details -> textured roads -> road markings -> textured roadFlats -> vector roadFlats -> rampBase -> vector solids -> textured solid roofs/props
      if (res.hasFlatTex && this.flatTex && this.flatImg) {
        this.flatTex.refresh();
        rt.draw(this.flatImg, 0, 0);
      }
      if (flats.commandBuffer.length > 0) rt.draw(flats, -worldX, -worldY);
      if (res.hasRoadTex && this.roadTex && this.roadImg) {
        this.roadTex.refresh();
        rt.draw(this.roadImg, 0, 0);
      }
      if (roads.commandBuffer.length > 0) rt.draw(roads, -worldX, -worldY);
      if (res.hasRoadFlatTex && this.roadFlatTex && this.roadFlatImg) {
        this.roadFlatTex.refresh();
        rt.draw(this.roadFlatImg, 0, 0);
      }
      if (roadFlats.commandBuffer.length > 0) rt.draw(roadFlats, -worldX, -worldY);
      if (rampBase.commandBuffer.length > 0) rt.draw(rampBase, -worldX, -worldY);
      if (solids.commandBuffer.length > 0) rt.draw(solids, -worldX, -worldY);
      if (res.hasSolidTex && this.solidTex && this.solidImg) {
        this.solidTex.refresh();
        rt.draw(this.solidImg, 0, 0);
      }
      rt.render();
      entry.hasContent = true;
      rt.setVisible(!this.fallbackActive);
    }

    // Free command buffer memory immediately
    flats.clear();
    roads.clear();
    roadFlats.clear();
    rampBase.clear();
    solids.clear();

    entry.roadVersion = roadVersion;
    entry.objectsVersion = objectsVersion;
    entry.roadCmds = res.roadCmds;
    entry.objCmds = res.objCmds;
    this.bakeCount++;
  }

  public getStats(): StaticChunkStats {
    let totalRoadCmds = 0;
    let totalObjCmds = 0;
    for (const entry of this.chunks.values()) {
      if (entry.rt.visible) {
        totalRoadCmds += entry.roadCmds;
        totalObjCmds += entry.objCmds;
      }
    }
    return {
      activeChunks: this.chunks.size,
      pooledChunks: this.rtPool.length,
      visibleChunks: this.visibleChunkCount,
      totalRoadCmds,
      totalObjCmds,
      bakeCount: this.bakeCount,
      fallbackActive: this.fallbackActive,
    };
  }

  public destroy() {
    for (const entry of this.chunks.values()) {
      entry.rt.destroy();
    }
    this.chunks.clear();
    for (const rt of this.rtPool) {
      rt.destroy();
    }
    this.rtPool = [];
    this.scratches.flats.destroy();
    this.scratches.roads.destroy();
    this.scratches.roadFlats.destroy();
    this.scratches.rampBase.destroy();
    this.scratches.solids.destroy();
    this.flatImg?.destroy();
    this.flatImg = null;
    this.flatTex = null;
    this.flatPatterns = { concrete: null, asphalt: null, dirt: null };
    this.flatImages = {};
    this.roadImg?.destroy();
    this.roadImg = null;
    this.roadTex = null;
    this.roadPatterns = { asphalt: null, cobble: null, dirt: null, snow: null, ice: null, desert_sand: null };
    this.roadFlatImg?.destroy();
    this.roadFlatImg = null;
    this.roadFlatTex = null;
    this.roadFlatPatterns = { concrete: null, asphalt: null, dirt: null };
    this.solidImg?.destroy();
    this.solidImg = null;
    this.solidTex = null;
    this.solidImages = {};
    if (this.scene.textures.exists(StaticWorldChunks.FLAT_SCRATCH_KEY)) {
      this.scene.textures.remove(StaticWorldChunks.FLAT_SCRATCH_KEY);
    }
    if (this.scene.textures.exists(StaticWorldChunks.ROAD_SCRATCH_KEY)) {
      this.scene.textures.remove(StaticWorldChunks.ROAD_SCRATCH_KEY);
    }
    if (this.scene.textures.exists(StaticWorldChunks.ROAD_FLAT_SCRATCH_KEY)) {
      this.scene.textures.remove(StaticWorldChunks.ROAD_FLAT_SCRATCH_KEY);
    }
    if (this.scene.textures.exists(StaticWorldChunks.SOLID_SCRATCH_KEY)) {
      this.scene.textures.remove(StaticWorldChunks.SOLID_SCRATCH_KEY);
    }
  }
}
