/**
 * Canvas2D + Phaser chunk, detail-sprite, painted-stroke, and overview renderer
 * for RigWorld (`WorldTerrain`).
 */

import Phaser from 'phaser';
import { SpriteRegistry } from '../systems/SpriteRegistry';
import { WORLD_GEOGRAPHY_CONFIG } from './WorldGeographyConfig';
import {
  TERRAIN_PAINT_CELL_WORLD_PX,
  isPixelatedPaintCellFilled,
} from './TerrainPaintMath';
import { WorldBiomeSystem } from './WorldBiomeSystem';
import {
  TERRAIN_PAINT_MAP,
  WorldPaintedSurface,
  getPaintedScatterRule,
  isWaterPaintMaterial,
  type TerrainPaintMaterial,
} from './WorldPaintedSurface';

import {
  getOverviewDimensions,
  renderTerrainOverviewRgbaInto,
} from './worldOverviewMath';
import {
  isProceduralRockSolid,
  proceduralRockBodyRadius,
} from './terrainRockMath';

export const TERRAIN_CHUNK_WORLD_PX = 1024;
export const TERRAIN_CHUNK_TEXEL_RES = 512;

export class WorldChunkRenderer {
  private readonly scene: Phaser.Scene;
  private readonly biomeSystem: WorldBiomeSystem;
  private readonly paintedSurface: WorldPaintedSurface;
  private treeClearanceFn: ((wx: number, wy: number, pad: number) => boolean) | null = null;

  private tileMaskCanvas: HTMLCanvasElement | null = null;
  private tileMaskCtx: CanvasRenderingContext2D | null = null;
  public canopyScratchCanvas: HTMLCanvasElement | null = null;
  private canopyScratchCtx: CanvasRenderingContext2D | null = null;
  private tileCellTags: Uint8Array = new Uint8Array(
    (TERRAIN_CHUNK_TEXEL_RES / 8) * (TERRAIN_CHUNK_TEXEL_RES / 8),
  );
  private paintWaterMask: Uint8Array = new Uint8Array(
    (TERRAIN_CHUNK_TEXEL_RES / 8) * (TERRAIN_CHUNK_TEXEL_RES / 8),
  );

  private waterTilePattern: CanvasPattern | null = null;
  private waterShallowTilePattern: CanvasPattern | null = null;
  private grassTilePattern: CanvasPattern | null = null;
  private meadowLushTilePattern: CanvasPattern | null = null;
  private cityGardenTilePattern: CanvasPattern | null = null;
  private forestTilePattern: CanvasPattern | null = null;
  private forestAlpineTilePattern: CanvasPattern | null = null;
  private forestFloorTilePattern: CanvasPattern | null = null;
  private farmlandTilePattern: CanvasPattern | null = null;
  private sandTilePattern: CanvasPattern | null = null;
  private wetSandTilePattern: CanvasPattern | null = null;
  private coastalCliffTilePattern: CanvasPattern | null = null;
  private alpineRockTilePattern: CanvasPattern | null = null;
  private alpineSummitTilePattern: CanvasPattern | null = null;
  private padConcreteTilePattern: CanvasPattern | null = null;
  private concretePortTilePattern: CanvasPattern | null = null;
  private cobbleTilePattern: CanvasPattern | null = null;
  private asphaltTilePattern: CanvasPattern | null = null;
  private dirtTilePattern: CanvasPattern | null = null;
  private tundraTilePattern: CanvasPattern | null = null;
  private snowTilePattern: CanvasPattern | null = null;
  private iceTilePattern: CanvasPattern | null = null;
  private savannaTilePattern: CanvasPattern | null = null;
  private desertDunesTilePattern: CanvasPattern | null = null;
  private desertMesaTilePattern: CanvasPattern | null = null;
  private hasAnyTilePattern = false;

  private deciduousTreeImgs: Array<HTMLImageElement | HTMLCanvasElement> = [];
  private alpinePineImgs: Array<HTMLImageElement | HTMLCanvasElement> = [];
  private snowPineImgs: Array<HTMLImageElement | HTMLCanvasElement> = [];
  private desertRockCactusImg: HTMLImageElement | HTMLCanvasElement | null = null;
  private desertOasisPalmsImg: HTMLImageElement | HTMLCanvasElement | null = null;
  private rockOutcropImg: HTMLImageElement | HTMLCanvasElement | null = null;

  constructor(
    scene: Phaser.Scene,
    biomeSystem: WorldBiomeSystem,
    paintedSurface: WorldPaintedSurface,
  ) {
    this.scene = scene;
    this.biomeSystem = biomeSystem;
    this.paintedSurface = paintedSurface;
  }

  public setTreeClearanceFn(fn: ((wx: number, wy: number, pad: number) => boolean) | null): void {
    this.treeClearanceFn = fn;
  }

  public attachOverviewSource(
    source: CanvasImageSource,
    ow: number,
    oh: number,
    lightingEnabled: boolean,
  ): Phaser.GameObjects.Image | null {
    if (this.scene.textures.exists('terrain_overview')) return null;
    const bounds = WORLD_GEOGRAPHY_CONFIG.bounds;
    const spanW = bounds.worldW - bounds.worldMinX;
    const spanH = bounds.worldH - bounds.worldMinY;
    const tex = this.scene.textures.createCanvas('terrain_overview', ow, oh);
    if (!tex) return null;
    const ctx = tex.getContext();
    ctx.clearRect(0, 0, ow, oh);
    ctx.drawImage(source, 0, 0, ow, oh);
    tex.refresh();
    return this.scene.add
      .image(bounds.worldMinX, bounds.worldMinY, 'terrain_overview')
      .setOrigin(0, 0)
      .setDisplaySize(spanW, spanH)
      .setDepth(-1)
      .setLighting(lightingEnabled);
  }

  public ensureOverviewImage(lightingEnabled: boolean): Phaser.GameObjects.Image | null {
    if (this.scene.textures.exists('terrain_overview')) return null;
    const bounds = WORLD_GEOGRAPHY_CONFIG.bounds;
    const { spanW, spanH, ow, oh } = getOverviewDimensions();
    const tex = this.scene.textures.createCanvas('terrain_overview', ow, oh);
    if (!tex) return null;
    const ctx = tex.getContext();
    const imgData = ctx.createImageData(ow, oh);
    renderTerrainOverviewRgbaInto(this.biomeSystem, imgData.data);
    ctx.putImageData(imgData, 0, 0);
    tex.refresh();
    return this.scene.add
      .image(bounds.worldMinX, bounds.worldMinY, 'terrain_overview')
      .setOrigin(0, 0)
      .setDisplaySize(spanW, spanH)
      .setDepth(-1)
      .setLighting(lightingEnabled);
  }

  public prepareCanopyScratchCtx(): CanvasRenderingContext2D | null {
    if (!this.canopyScratchCanvas) {
      this.canopyScratchCanvas = document.createElement('canvas');
      this.canopyScratchCanvas.width = TERRAIN_CHUNK_TEXEL_RES;
      this.canopyScratchCanvas.height = TERRAIN_CHUNK_TEXEL_RES;
      this.canopyScratchCtx = this.canopyScratchCanvas.getContext('2d');
    }
    if (this.canopyScratchCtx) {
      this.canopyScratchCtx.clearRect(0, 0, TERRAIN_CHUNK_TEXEL_RES, TERRAIN_CHUNK_TEXEL_RES);
    }
    return this.canopyScratchCtx;
  }

  private ensureTileMaskCanvas(): boolean {
    if (!this.tileMaskCanvas) {
      this.tileMaskCanvas = document.createElement('canvas');
      this.tileMaskCanvas.width = TERRAIN_CHUNK_TEXEL_RES;
      this.tileMaskCanvas.height = TERRAIN_CHUNK_TEXEL_RES;
      this.tileMaskCtx = this.tileMaskCanvas.getContext('2d');
    }
    return Boolean(this.tileMaskCanvas && this.tileMaskCtx);
  }

  private loadMissingTilePatterns(): boolean {
    if (!this.ensureTileMaskCanvas() || !this.tileMaskCtx) return false;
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

    let changed = false;
    const ensurePat = (
      current: CanvasPattern | null,
      key: Parameters<typeof SpriteRegistry.getSourceImage>[1],
      scale: number,
    ): CanvasPattern | null => {
      if (current) return current;
      const img = SpriteRegistry.getSourceImage(this.scene, key);
      const pat = buildScaledPattern(img, scale);
      if (pat) changed = true;
      return pat;
    };

    this.waterTilePattern = ensurePat(this.waterTilePattern, 'tile_terrain_water', 0.5);
    this.waterShallowTilePattern = ensurePat(this.waterShallowTilePattern, 'tile_terrain_water_shallow', 0.5);
    this.grassTilePattern = ensurePat(this.grassTilePattern, 'tile_terrain_grass', 0.5);
    this.meadowLushTilePattern = ensurePat(this.meadowLushTilePattern, 'tile_terrain_meadow_lush', 0.5);
    this.cityGardenTilePattern = ensurePat(this.cityGardenTilePattern, 'tile_terrain_city_garden', 0.25);
    this.forestTilePattern = ensurePat(this.forestTilePattern, 'tile_terrain_forest', 0.25);
    this.forestAlpineTilePattern = ensurePat(this.forestAlpineTilePattern, 'tile_terrain_forest_alpine', 0.25);
    this.forestFloorTilePattern = ensurePat(this.forestFloorTilePattern, 'tile_terrain_forest_floor', 0.25);
    this.farmlandTilePattern = ensurePat(this.farmlandTilePattern, 'tile_terrain_farmland', 0.25);
    this.sandTilePattern = ensurePat(this.sandTilePattern, 'tile_terrain_sand', 0.5);
    this.wetSandTilePattern = ensurePat(this.wetSandTilePattern, 'tile_terrain_wet_sand', 0.5);
    this.coastalCliffTilePattern = ensurePat(this.coastalCliffTilePattern, 'tile_terrain_coastal_cliff', 0.25);
    this.alpineRockTilePattern = ensurePat(this.alpineRockTilePattern, 'tile_terrain_alpine_rock', 0.25);
    this.alpineSummitTilePattern = ensurePat(this.alpineSummitTilePattern, 'tile_terrain_alpine_summit', 0.5);
    this.padConcreteTilePattern = ensurePat(this.padConcreteTilePattern, 'tile_pad_concrete', 0.25);
    this.concretePortTilePattern = ensurePat(this.concretePortTilePattern, 'tile_pad_concrete_port', 0.25);
    this.cobbleTilePattern = ensurePat(this.cobbleTilePattern, 'tile_road_cobble', 0.125);
    this.asphaltTilePattern = ensurePat(this.asphaltTilePattern, 'tile_road_asphalt', 0.25);
    this.dirtTilePattern = ensurePat(this.dirtTilePattern, 'tile_road_dirt', 0.25);
    this.tundraTilePattern = ensurePat(this.tundraTilePattern, 'tile_terrain_tundra', 0.25);
    this.snowTilePattern = ensurePat(this.snowTilePattern, 'tile_terrain_snow', 0.5);
    this.iceTilePattern = ensurePat(this.iceTilePattern, 'tile_road_ice', 0.5);
    this.savannaTilePattern = ensurePat(this.savannaTilePattern, 'tile_terrain_savanna', 0.25);
    this.desertDunesTilePattern = ensurePat(this.desertDunesTilePattern, 'tile_terrain_desert_dunes', 0.5);
    this.desertMesaTilePattern = ensurePat(this.desertMesaTilePattern, 'tile_terrain_desert_mesa', 0.5);

    this.hasAnyTilePattern = Boolean(
      this.waterTilePattern ||
        this.waterShallowTilePattern ||
        this.grassTilePattern ||
        this.meadowLushTilePattern ||
        this.cityGardenTilePattern ||
        this.forestTilePattern ||
        this.forestAlpineTilePattern ||
        this.forestFloorTilePattern ||
        this.farmlandTilePattern ||
        this.sandTilePattern ||
        this.wetSandTilePattern ||
        this.coastalCliffTilePattern ||
        this.alpineRockTilePattern ||
        this.alpineSummitTilePattern ||
        this.padConcreteTilePattern ||
        this.concretePortTilePattern ||
        this.cobbleTilePattern ||
        this.asphaltTilePattern ||
        this.dirtTilePattern ||
        this.tundraTilePattern ||
        this.snowTilePattern ||
        this.iceTilePattern ||
        this.savannaTilePattern ||
        this.desertDunesTilePattern ||
        this.desertMesaTilePattern,
    );
    return changed;
  }

  private ensureTilePatterns(): boolean {
    if (!this.hasAnyTilePattern) {
      this.loadMissingTilePatterns();
    }
    return this.ensureTileMaskCanvas() && this.hasAnyTilePattern;
  }

  /** Refreshes Tier-2 terrain tiles & detail prop images; returns true if any newly loaded asset appeared. */
  public refreshAssets(): boolean {
    const tilesChanged = this.loadMissingTilePatterns();
    const detailsChanged = this.loadMissingDetailSprites();
    return tilesChanged || detailsChanged;
  }

  private getPaintPattern(material: TerrainPaintMaterial): CanvasPattern | null {
    switch (material) {
      case 'asphalt': return this.asphaltTilePattern;
      case 'concrete': return this.padConcreteTilePattern;
      case 'concrete_port': return this.concretePortTilePattern || this.padConcreteTilePattern;
      case 'cobble': return this.cobbleTilePattern;
      case 'dirt': return this.dirtTilePattern;
      case 'farmland': return this.farmlandTilePattern || this.dirtTilePattern;
      case 'sand': return this.sandTilePattern;
      case 'wet_sand': return this.wetSandTilePattern || this.sandTilePattern;
      case 'grass': return this.grassTilePattern;
      case 'meadow_lush': return this.meadowLushTilePattern || this.grassTilePattern;
      case 'city_garden': return this.cityGardenTilePattern || this.grassTilePattern;
      case 'forest': return this.forestTilePattern || this.grassTilePattern;
      case 'forest_alpine': return this.forestAlpineTilePattern || this.forestTilePattern || this.grassTilePattern;
      case 'forest_floor': return this.forestFloorTilePattern || this.forestTilePattern || this.grassTilePattern;
      case 'coastal_cliff': return this.coastalCliffTilePattern || this.alpineRockTilePattern;
      case 'alpine_rock': return this.alpineRockTilePattern;
      case 'alpine_summit': return this.alpineSummitTilePattern;
      case 'tundra': return this.tundraTilePattern || this.snowTilePattern || this.forestTilePattern;
      case 'snow': return this.snowTilePattern;
      case 'glacier_ice': return this.iceTilePattern;
      case 'savanna': return this.savannaTilePattern || this.desertDunesTilePattern || this.grassTilePattern;
      case 'desert_dunes': return this.desertDunesTilePattern || this.sandTilePattern;
      case 'desert_mesa': return this.desertMesaTilePattern || this.alpineRockTilePattern;
      case 'water_shallow': return this.waterShallowTilePattern || this.waterTilePattern;
      case 'water': return this.waterTilePattern;
    }
  }

  private getPaintGlaze(material: TerrainPaintMaterial): string | null {
    switch (material) {
      case 'water_shallow': return this.waterShallowTilePattern ? null : 'rgba(28, 120, 152, 0.24)';
      case 'water': return 'rgba(4, 15, 30, 0.20)';
      case 'forest_alpine': return this.forestAlpineTilePattern ? null : 'rgba(10, 42, 34, 0.34)';
      case 'forest_floor': return this.forestFloorTilePattern ? null : 'rgba(34, 46, 22, 0.22)';
      case 'meadow_lush': return this.meadowLushTilePattern ? null : 'rgba(92, 168, 56, 0.24)';
      case 'farmland': return this.farmlandTilePattern ? null : 'rgba(66, 44, 22, 0.30)';
      case 'wet_sand': return this.wetSandTilePattern ? null : 'rgba(84, 62, 32, 0.36)';
      case 'coastal_cliff': return this.coastalCliffTilePattern ? null : 'rgba(28, 36, 46, 0.38)';
      case 'tundra': return this.tundraTilePattern ? null : 'rgba(64, 102, 88, 0.42)';
      case 'glacier_ice': return 'rgba(125, 211, 252, 0.22)';
      case 'savanna': return this.savannaTilePattern ? null : 'rgba(116, 104, 52, 0.42)';
      case 'concrete': return 'rgba(22, 26, 34, 0.36)';
      case 'concrete_port': return this.concretePortTilePattern ? null : 'rgba(18, 28, 40, 0.54)';
      case 'cobble': return 'rgba(24, 28, 36, 0.22)';
      default: return null;
    }
  }

  private compositePaintStrokes(
    ctx: CanvasRenderingContext2D,
    tags: Uint8Array,
    gridN: number,
    cell: number,
    cx: number,
    cy: number,
  ): void {
    const chunkStrokes = this.paintedSurface.getChunkStrokes(cx, cy);
    if (!chunkStrokes || chunkStrokes.length === 0) return;
    if (!this.tileMaskCanvas || !this.tileMaskCtx) return;

    const mctx = this.tileMaskCtx;
    const chunkBaseX = cx * TERRAIN_CHUNK_WORLD_PX;
    const chunkBaseY = cy * TERRAIN_CHUNK_WORLD_PX;
    const baseCellX = cx * gridN;
    const baseCellY = cy * gridN;

    const waterGrid = this.paintWaterMask;
    const totalCells = gridN * gridN;
    for (let i = 0; i < totalCells; i++) {
      const t = tags[i];
      waterGrid[i] = t === 1 || t === 2 ? 1 : 0;
    }

    for (const stroke of chunkStrokes) {
      const bounds = this.paintedSurface.strokeBounds(stroke);
      const gx0 = Math.max(0, Math.floor((bounds.minX - chunkBaseX) / TERRAIN_PAINT_CELL_WORLD_PX));
      const gx1 = Math.min(gridN - 1, Math.floor((bounds.maxX - chunkBaseX) / TERRAIN_PAINT_CELL_WORLD_PX));
      const gy0 = Math.max(0, Math.floor((bounds.minY - chunkBaseY) / TERRAIN_PAINT_CELL_WORLD_PX));
      const gy1 = Math.min(gridN - 1, Math.floor((bounds.maxY - chunkBaseY) / TERRAIN_PAINT_CELL_WORLD_PX));
      if (gx1 < gx0 || gy1 < gy0) continue;

      const isWaterBrush = isWaterPaintMaterial(stroke.material);
      const clipShore = stroke.clipWater && !isWaterBrush;
      const nextWaterBit = isWaterBrush ? 1 : 0;

      mctx.save();
      mctx.globalCompositeOperation = 'source-over';
      mctx.clearRect(0, 0, TERRAIN_CHUNK_TEXEL_RES, TERRAIN_CHUNK_TEXEL_RES);
      mctx.fillStyle = '#ffffff';

      let anyFilled = false;
      for (let gy = gy0; gy <= gy1; gy++) {
        const row = gy * gridN;
        const ty = gy * cell;
        const worldCellY = baseCellY + gy;
        for (let gx = gx0; gx <= gx1; gx++) {
          if (clipShore && waterGrid[row + gx] === 1) continue;
          if (isPixelatedPaintCellFilled(baseCellX + gx, worldCellY, stroke.points, stroke.radius)) {
            mctx.fillRect(gx * cell, ty, cell, cell);
            waterGrid[row + gx] = nextWaterBit;
            anyFilled = true;
          }
        }
      }

      if (!anyFilled) {
        mctx.restore();
        continue;
      }

      mctx.globalCompositeOperation = 'source-in';
      mctx.globalAlpha = 1;
      const pattern = this.getPaintPattern(stroke.material);
      if (pattern) {
        mctx.fillStyle = pattern;
        mctx.fillRect(0, 0, TERRAIN_CHUNK_TEXEL_RES, TERRAIN_CHUNK_TEXEL_RES);
        const glaze = this.getPaintGlaze(stroke.material);
        if (glaze) {
          mctx.globalCompositeOperation = 'source-atop';
          mctx.fillStyle = glaze;
          mctx.fillRect(0, 0, TERRAIN_CHUNK_TEXEL_RES, TERRAIN_CHUNK_TEXEL_RES);
        }
      } else {
        mctx.fillStyle = TERRAIN_PAINT_MAP[stroke.material].swatch;
        mctx.fillRect(0, 0, TERRAIN_CHUNK_TEXEL_RES, TERRAIN_CHUNK_TEXEL_RES);
      }

      mctx.restore();
      ctx.drawImage(this.tileMaskCanvas, 0, 0);
    }
  }

  private loadMissingDetailSprites(): boolean {
    let changed = false;
    const dec1 = SpriteRegistry.getSourceImage(this.scene, 'prop_tree_deciduous_1');
    const dec2 = SpriteRegistry.getSourceImage(this.scene, 'prop_tree_deciduous_2');
    const nextDec = [dec1, dec2].filter((img): img is HTMLImageElement | HTMLCanvasElement => Boolean(img));
    if (nextDec.length > this.deciduousTreeImgs.length) {
      this.deciduousTreeImgs = nextDec;
      changed = true;
    }

    const pine1 = SpriteRegistry.getSourceImage(this.scene, 'prop_pine_alpine_1');
    const pine2 = SpriteRegistry.getSourceImage(this.scene, 'prop_pine_alpine_2');
    const nextPine = [pine1, pine2].filter((img): img is HTMLImageElement | HTMLCanvasElement => Boolean(img));
    if (nextPine.length > this.alpinePineImgs.length) {
      this.alpinePineImgs = nextPine;
      changed = true;
    }

    const snowPine1 = SpriteRegistry.getSourceImage(this.scene, 'prop_pine_snow_1');
    const snowPine2 = SpriteRegistry.getSourceImage(this.scene, 'prop_pine_snow_2');
    const nextSnowPine = [snowPine1, snowPine2].filter((img): img is HTMLImageElement | HTMLCanvasElement => Boolean(img));
    if (nextSnowPine.length > this.snowPineImgs.length) {
      this.snowPineImgs = nextSnowPine;
      changed = true;
    }

    const cactus = SpriteRegistry.getSourceImage(this.scene, 'prop_desert_rock_cactus');
    if (cactus && !this.desertRockCactusImg) {
      this.desertRockCactusImg = cactus;
      changed = true;
    }
    const oasis = SpriteRegistry.getSourceImage(this.scene, 'prop_desert_oasis_palms');
    if (oasis && !this.desertOasisPalmsImg) {
      this.desertOasisPalmsImg = oasis;
      changed = true;
    }
    const rock = SpriteRegistry.getSourceImage(this.scene, 'prop_rock_outcrop');
    if (rock && !this.rockOutcropImg) {
      this.rockOutcropImg = rock;
      changed = true;
    }
    return changed;
  }

  private ensureDetailSprites(): void {
    this.loadMissingDetailSprites();
  }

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
  ): void {
    mctx.save();
    mctx.globalCompositeOperation = 'source-over';
    mctx.clearRect(0, 0, TERRAIN_CHUNK_TEXEL_RES, TERRAIN_CHUNK_TEXEL_RES);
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
    mctx.fillRect(0, 0, TERRAIN_CHUNK_TEXEL_RES, TERRAIN_CHUNK_TEXEL_RES);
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

  public paintChunk(
    ctx: CanvasRenderingContext2D,
    canopyCtx: CanvasRenderingContext2D | null,
    cx: number,
    cy: number,
    trunksOut: Array<{ x: number; y: number; r: number }>,
    rocksOut?: Array<{ x: number; y: number; r: number }>,
  ): number {
    const cell = 8;
    const gridN = TERRAIN_CHUNK_TEXEL_RES / cell;
    const pxToWorld = TERRAIN_CHUNK_WORLD_PX / TERRAIN_CHUNK_TEXEL_RES;
    const chunkBaseX = cx * TERRAIN_CHUNK_WORLD_PX;
    const chunkBaseY = cy * TERRAIN_CHUNK_WORLD_PX;
    const isMountainChunk = chunkBaseX < 400 || chunkBaseY < 400 || chunkBaseX > 13400;
    const hasTileTextures = this.ensureTilePatterns();

    let presentMask = 0;
    const tags = this.tileCellTags;

    for (let gy = 0; gy < gridN; gy++) {
      const ty = gy * cell;
      const wy = chunkBaseY + ty * pxToWorld + (pxToWorld * cell) / 2;
      for (let gx = 0; gx < gridN; gx++) {
        const tx = gx * cell;
        const wx = chunkBaseX + tx * pxToWorld + (pxToWorld * cell) / 2;
        const m = this.biomeSystem.coastMetric(wx, wy);
        let tag = 0;
        let color: string;

        if (m < -60) {
          color = '#0a2338';
          tag = 1;
        } else if (m < 40) {
          color = '#123a56';
          tag = 2;
        } else if (m < 130) {
          const shore = this.biomeSystem.shoreKindAt(wx, wy);
          if (shore === 'snow') {
            const g = this.biomeSystem.valueNoise(wx * 0.06, wy * 0.06);
            color = g > 0.5 ? '#bfd4e2' : '#a8c1d1';
            tag = 13;
          } else if (shore === 'desert') {
            const g = this.biomeSystem.valueNoise(wx * 0.08, wy * 0.08);
            color = g > 0.5 ? '#d4a662' : '#c49654';
            tag = 16;
          } else if (shore === 'rock') {
            const g = this.biomeSystem.valueNoise(wx * 0.06, wy * 0.06);
            color = g > 0.5 ? '#596169' : '#4a5259';
            tag = 4;
          } else {
            const g = this.biomeSystem.valueNoise(wx * 0.09, wy * 0.09);
            color = g > 0.5 ? '#a9915f' : '#9c855a';
            tag = m < 72 ? 25 : 3;
          }
        } else {
          const region = this.biomeSystem.regionAt(wx, wy, m);
          color = this.biomeSystem.landCellColor(wx, wy, region, isMountainChunk);
          if (region === 0) tag = 5;
          else if (region === 1) tag = 6;
          else if (region === 2) tag = 24;
          else if (region === 7) tag = 7;
          else if (region === 8) tag = 8;
          else if (region === 9) tag = 9;
          else if (region === 3 || region === 4) tag = 10;
          else if (region === 6) tag = 23;
          else if (region === 5) tag = 11;
          else if (region === 10) tag = 12;
          else if (region === 11) tag = 13;
          else if (region === 12) tag = 14;
          else if (region === 13) tag = 15;
          else if (region === 14) tag = 16;
          else if (region === 15) tag = 17;
          else if (region === 16) tag = 18;
          else if (region === 17) tag = 19;
          else if (region === 18) tag = 20;
          else if (region === 19) tag = 21;
          else if (region === 20) tag = 22;
        }

        tags[gy * gridN + gx] = tag;
        if (tag > 0) presentMask |= 1 << tag;
        ctx.fillStyle = color;
        ctx.fillRect(tx, ty, cell, cell);
      }
    }

    if (hasTileTextures && this.tileMaskCanvas && this.tileMaskCtx) {
      const mctx = this.tileMaskCtx;

      if ((presentMask & (1 << 1)) !== 0 && this.waterTilePattern) {
        this.compositeTileTag(ctx, mctx, tags, gridN, cell, this.waterTilePattern, 1, 1);
        for (let gy = 0; gy < gridN; gy++) {
          const row = gy * gridN;
          const ty = gy * cell;
          for (let gx = 0; gx < gridN; gx++) {
            if (tags[row + gx] === 1) {
              ctx.fillStyle = 'rgba(4, 15, 30, 0.20)';
              ctx.fillRect(gx * cell, ty, cell, cell);
            }
          }
        }
      }

      if ((presentMask & (1 << 2)) !== 0) {
        if (this.waterShallowTilePattern) {
          this.compositeTileTag(ctx, mctx, tags, gridN, cell, this.waterShallowTilePattern, 0.94, 2);
        } else if (this.waterTilePattern) {
          this.compositeTileTag(ctx, mctx, tags, gridN, cell, this.waterTilePattern, 1, 2);
          for (let gy = 0; gy < gridN; gy++) {
            const row = gy * gridN;
            const ty = gy * cell;
            for (let gx = 0; gx < gridN; gx++) {
              if (tags[row + gx] === 2) {
                ctx.fillStyle = 'rgba(28, 120, 152, 0.24)';
                ctx.fillRect(gx * cell, ty, cell, cell);
              }
            }
          }
        }
      }

      if ((presentMask & (1 << 3)) !== 0 && this.sandTilePattern) {
        this.compositeTileTag(ctx, mctx, tags, gridN, cell, this.sandTilePattern, 0.90, 3);
      }
      if ((presentMask & (1 << 25)) !== 0) {
        if (this.wetSandTilePattern) {
          this.compositeTileTag(ctx, mctx, tags, gridN, cell, this.wetSandTilePattern, 0.92, 25);
        } else if (this.sandTilePattern) {
          this.compositeTileTag(ctx, mctx, tags, gridN, cell, this.sandTilePattern, 0.90, 25);
        }
      }
      if ((presentMask & (1 << 4)) !== 0) {
        if (this.coastalCliffTilePattern) {
          this.compositeTileTag(ctx, mctx, tags, gridN, cell, this.coastalCliffTilePattern, 0.86, 4);
        } else if (this.alpineRockTilePattern) {
          this.compositeTileTag(ctx, mctx, tags, gridN, cell, this.alpineRockTilePattern, 0.80, 4);
        }
      }
      if ((presentMask & (1 << 5)) !== 0 && this.grassTilePattern) {
        this.compositeTileTag(ctx, mctx, tags, gridN, cell, this.grassTilePattern, 0.86, 5);
      }
      if ((presentMask & (1 << 6)) !== 0) {
        if (this.forestTilePattern) {
          this.compositeTileTag(ctx, mctx, tags, gridN, cell, this.forestTilePattern, 0.88, 6);
        } else if (this.grassTilePattern) {
          this.compositeTileTag(ctx, mctx, tags, gridN, cell, this.grassTilePattern, 0.52, 6);
        }
      }
      if ((presentMask & (1 << 24)) !== 0) {
        if (this.farmlandTilePattern) {
          this.compositeTileTag(ctx, mctx, tags, gridN, cell, this.farmlandTilePattern, 0.86, 24);
        } else if (this.dirtTilePattern) {
          this.compositeTileTag(ctx, mctx, tags, gridN, cell, this.dirtTilePattern, 0.34, 24);
        }
      }
      if ((presentMask & (1 << 7)) !== 0) {
        if (this.forestAlpineTilePattern) {
          this.compositeTileTag(ctx, mctx, tags, gridN, cell, this.forestAlpineTilePattern, 0.84, 7);
        } else if (this.forestTilePattern) {
          this.compositeTileTag(ctx, mctx, tags, gridN, cell, this.forestTilePattern, 0.54, 7);
        } else if (this.grassTilePattern) {
          this.compositeTileTag(ctx, mctx, tags, gridN, cell, this.grassTilePattern, 0.36, 7);
        }
      }
      if ((presentMask & (1 << 8)) !== 0 && this.alpineRockTilePattern) {
        this.compositeTileTag(ctx, mctx, tags, gridN, cell, this.alpineRockTilePattern, 0.56, 8);
      }
      if ((presentMask & (1 << 9)) !== 0 && this.alpineSummitTilePattern) {
        this.compositeTileTag(ctx, mctx, tags, gridN, cell, this.alpineSummitTilePattern, 0.62, 9);
      }
      if ((presentMask & (1 << 10)) !== 0 && this.padConcreteTilePattern) {
        this.compositeTileTag(ctx, mctx, tags, gridN, cell, this.padConcreteTilePattern, 0.30, 10);
      }
      if ((presentMask & (1 << 23)) !== 0) {
        if (this.concretePortTilePattern) {
          this.compositeTileTag(ctx, mctx, tags, gridN, cell, this.concretePortTilePattern, 0.58, 23);
        } else if (this.padConcreteTilePattern) {
          this.compositeTileTag(ctx, mctx, tags, gridN, cell, this.padConcreteTilePattern, 0.30, 23);
        }
      }
      if ((presentMask & (1 << 11)) !== 0 && this.cobbleTilePattern) {
        this.compositeTileTag(ctx, mctx, tags, gridN, cell, this.cobbleTilePattern, 0.46, 11);
      }
      if ((presentMask & (1 << 12)) !== 0) {
        if (this.tundraTilePattern) {
          this.compositeTileTag(ctx, mctx, tags, gridN, cell, this.tundraTilePattern, 0.84, 12);
        } else {
          if (this.forestTilePattern) {
            this.compositeTileTag(ctx, mctx, tags, gridN, cell, this.forestTilePattern, 0.44, 12);
          }
          if (this.snowTilePattern) {
            this.compositeTileTag(ctx, mctx, tags, gridN, cell, this.snowTilePattern, 0.48, 12);
          }
        }
      }
      if ((presentMask & (1 << 13)) !== 0 && this.snowTilePattern) {
        this.compositeTileTag(ctx, mctx, tags, gridN, cell, this.snowTilePattern, 0.78, 13);
      }
      if ((presentMask & (1 << 14)) !== 0 && this.iceTilePattern) {
        this.compositeTileTag(ctx, mctx, tags, gridN, cell, this.iceTilePattern, 0.84, 14);
      }
      if ((presentMask & (1 << 15)) !== 0) {
        if (this.savannaTilePattern) {
          this.compositeTileTag(ctx, mctx, tags, gridN, cell, this.savannaTilePattern, 0.82, 15);
        } else {
          if (this.grassTilePattern) {
            this.compositeTileTag(ctx, mctx, tags, gridN, cell, this.grassTilePattern, 0.38, 15);
          }
          if (this.desertDunesTilePattern) {
            this.compositeTileTag(ctx, mctx, tags, gridN, cell, this.desertDunesTilePattern, 0.52, 15);
          }
        }
      }
      if ((presentMask & (1 << 16)) !== 0 && this.desertDunesTilePattern) {
        this.compositeTileTag(ctx, mctx, tags, gridN, cell, this.desertDunesTilePattern, 0.88, 16);
      }
      if ((presentMask & (1 << 17)) !== 0 && this.desertMesaTilePattern) {
        this.compositeTileTag(ctx, mctx, tags, gridN, cell, this.desertMesaTilePattern, 0.68, 17);
      }
      if ((presentMask & (1 << 18)) !== 0) {
        if (this.meadowLushTilePattern) {
          this.compositeTileTag(ctx, mctx, tags, gridN, cell, this.meadowLushTilePattern, 0.88, 18);
        } else if (this.grassTilePattern) {
          this.compositeTileTag(ctx, mctx, tags, gridN, cell, this.grassTilePattern, 0.82, 18);
        }
      }
      if ((presentMask & (1 << 19)) !== 0) {
        if (this.forestFloorTilePattern) {
          this.compositeTileTag(ctx, mctx, tags, gridN, cell, this.forestFloorTilePattern, 0.84, 19);
        } else {
          if (this.grassTilePattern) {
            this.compositeTileTag(ctx, mctx, tags, gridN, cell, this.grassTilePattern, 0.48, 19);
          }
          if (this.forestTilePattern) {
            this.compositeTileTag(ctx, mctx, tags, gridN, cell, this.forestTilePattern, 0.36, 19);
          }
        }
      }
      if ((presentMask & (1 << 20)) !== 0 && this.alpineRockTilePattern) {
        this.compositeTileTag(ctx, mctx, tags, gridN, cell, this.alpineRockTilePattern, 0.46, 20);
      }
      if ((presentMask & (1 << 21)) !== 0) {
        if (this.savannaTilePattern) {
          this.compositeTileTag(ctx, mctx, tags, gridN, cell, this.savannaTilePattern, 0.86, 21);
        } else {
          if (this.grassTilePattern) {
            this.compositeTileTag(ctx, mctx, tags, gridN, cell, this.grassTilePattern, 0.34, 21);
          }
          if (this.desertDunesTilePattern) {
            this.compositeTileTag(ctx, mctx, tags, gridN, cell, this.desertDunesTilePattern, 0.36, 21);
          }
        }
      }
      if ((presentMask & (1 << 22)) !== 0) {
        if (this.savannaTilePattern) {
          this.compositeTileTag(ctx, mctx, tags, gridN, cell, this.savannaTilePattern, 0.68, 22);
        } else if (this.forestTilePattern) {
          this.compositeTileTag(ctx, mctx, tags, gridN, cell, this.forestTilePattern, 0.32, 22);
        }
        if (this.alpineRockTilePattern) {
          this.compositeTileTag(ctx, mctx, tags, gridN, cell, this.alpineRockTilePattern, 0.24, 22);
        }
      }
    }

    this.compositePaintStrokes(ctx, tags, gridN, cell, cx, cy);

    if (isMountainChunk) {
      this.paintMountainContours(ctx, cx, cy);
    }

    return this.paintDetail(ctx, canopyCtx, cx, cy, trunksOut, rocksOut);
  }

  private paintMountainContours(ctx: CanvasRenderingContext2D, cx: number, cy: number): void {
    const stepTex = 8;
    const pxToWorld = TERRAIN_CHUNK_WORLD_PX / TERRAIN_CHUNK_TEXEL_RES;
    const intervalM = 60;

    for (let ty = 0; ty < TERRAIN_CHUNK_TEXEL_RES; ty += stepTex) {
      for (let tx = 0; tx < TERRAIN_CHUNK_TEXEL_RES; tx += stepTex) {
        const wx = cx * TERRAIN_CHUNK_WORLD_PX + (tx + stepTex * 0.5) * pxToWorld;
        const wy = cy * TERRAIN_CHUNK_WORLD_PX + (ty + stepTex * 0.5) * pxToWorld;
        if (this.biomeSystem.isWater(wx, wy)) continue;
        const a0 = this.biomeSystem.elevationAt(wx, wy);
        if (a0 < 35) continue;
        const b0 = Math.floor(a0 / intervalM);
        const ax = this.biomeSystem.elevationAt(wx + stepTex * pxToWorld, wy);
        const ay = this.biomeSystem.elevationAt(wx, wy + stepTex * pxToWorld);
        if (Math.floor(ax / intervalM) !== b0 || Math.floor(ay / intervalM) !== b0) {
          const isMajor = b0 % 2 === 0;
          ctx.fillStyle = isMajor ? 'rgba(15, 23, 34, 0.34)' : 'rgba(20, 30, 42, 0.20)';
          ctx.fillRect(tx, ty, stepTex, stepTex);
        }
      }
    }
  }

  private paintDetail(
    ctx: CanvasRenderingContext2D,
    canopyCtx: CanvasRenderingContext2D | null,
    cx: number,
    cy: number,
    trunksOut: Array<{ x: number; y: number; r: number }>,
    rocksOut?: Array<{ x: number; y: number; r: number }>,
  ): number {
    this.ensureDetailSprites();
    const pxToWorld = TERRAIN_CHUNK_WORLD_PX / TERRAIN_CHUNK_TEXEL_RES;
    const chunkBaseX = cx * TERRAIN_CHUNK_WORLD_PX;
    const chunkBaseY = cy * TERRAIN_CHUNK_WORLD_PX;
    const isWaterFn = (wx: number, wy: number) => this.biomeSystem.isWater(wx, wy);
    let canopyCount = 0;
    const rand = (ix: number, iy: number, salt: number) => {
      let h = (ix + cx * 997) * 374761393 + (iy + cy * 991) * 668265263 + salt * 97 + this.biomeSystem.seed;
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

    for (let iy = 0; iy < TERRAIN_CHUNK_TEXEL_RES; iy += 18) {
      for (let ix = 0; ix < TERRAIN_CHUNK_TEXEL_RES; ix += 18) {
        const lx = ix + rand(ix, iy, 3) * 14;
        const ly = iy + rand(ix, iy, 5) * 14;
        const wx = chunkBaseX + lx * pxToWorld;
        const wy = chunkBaseY + ly * pxToWorld;
        const painted = this.paintedSurface.getPaintedMaterialAt(wx, wy, isWaterFn);
        if (painted !== null && TERRAIN_PAINT_MAP[painted].clearsTrees) continue;
        if (painted === null && this.biomeSystem.isWater(wx, wy)) continue;
        if (painted === null && this.biomeSystem.isBeach(wx, wy)) continue;
        const region = painted === null ? this.biomeSystem.regionAt(wx, wy) : 0;
        if (
          painted === null &&
          (region === 3 || region === 4 || region === 6 || region === 5 || region === 9 || region === 12)
        ) {
          continue;
        }

        const paintScatter = painted !== null ? getPaintedScatterRule(painted, rand(ix, iy, 47)) : null;

        if (
          (paintScatter && paintScatter.rockCactusChance > 0) ||
          (painted === null && (region === 14 || region === 15 || (region === 13 && rand(ix, iy, 41) < 0.65)))
        ) {
          const rockChance = paintScatter
            ? paintScatter.rockCactusChance
            : region === 15
              ? 0.14
              : region === 14
                ? 0.065
                : 0.085;
          if (rand(ix, iy, 11) > rockChance) continue;
          if (painted === null && wx > 73000 && wx < 75000 && wy > 43000 && wy < 45000) continue;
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

        if (painted === null && (region === 8 || region === 18 || (region === 20 && this.biomeSystem.elevationAt(wx, wy) >= 120))) {
          const rockChance = region === 18 ? 0.055 : region === 20 ? 0.065 : 0.14;
          if (rand(ix, iy, 11) > rockChance) continue;
          const r = 4 + rand(ix, iy, 13) * 5;
          const worldPad = r * 1.45 * pxToWorld;
          if (this.treeClearanceFn && !this.treeClearanceFn(wx, wy, worldPad)) continue;
          if (rocksOut !== undefined && isProceduralRockSolid(r)) rocksOut.push({ x: wx, y: wy, r });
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

        const isSnowTree = paintScatter
          ? paintScatter.treeStyle === 'snow_pine'
          : region === 11 || (region === 10 && rand(ix, iy, 47) > 0.38);
        const isOasisPalm = painted === null && region === 16;
        const isAlpineForest = paintScatter
          ? paintScatter.treeStyle === 'alpine_pine'
          : !isSnowTree && !isOasisPalm && (region === 7 || region === 10);

        const chance = paintScatter
          ? paintScatter.treeChance
          : region === 16
            ? 0.30
            : region === 17
              ? 0.22
              : region === 20
                ? 0.14
                : region === 19
                  ? 0.08
                  : region === 11
                    ? 0.22
                    : region === 10
                      ? 0.30
                      : region === 13
                        ? 0.04
                        : region === 7
                          ? 0.38
                          : region === 1
                            ? 0.5
                            : 0.03;
        if (rand(ix, iy, 11) > chance) continue;

        if (painted === null && region === 7 && wx > -2720 && wx < -1960 && wy > -920 && wy < -200) continue;
        if (painted === null && (region === 11 || region === 10) && wx > 73000 && wx < 75000 && wy > -44000 && wy < -42000) {
          continue;
        }
        if (painted === null && region === 16 && wx > 73000 && wx < 75000 && wy > 43000 && wy < 45000) continue;

        const r = isSnowTree
          ? 7.5 + rand(ix, iy, 13) * 5.5
          : isOasisPalm
            ? 8.5 + rand(ix, iy, 13) * 5
            : isAlpineForest
              ? 7 + rand(ix, iy, 13) * 5.5
              : 9 + rand(ix, iy, 13) * 7;
        const worldCanopyRadius = r * 1.28 * pxToWorld;

        if (this.treeClearanceFn && !this.treeClearanceFn(wx, wy, worldCanopyRadius)) continue;

        const rot = rand(ix, iy, 19) * Math.PI * 2;
        const targetCanopyCtx = canopyCtx ?? ctx;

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
          const img =
            this.deciduousTreeImgs[
              Math.floor(rand(ix, iy, 29) * this.deciduousTreeImgs.length) % this.deciduousTreeImgs.length
            ];
          const size = r * 2.5;
          stampProp(targetCanopyCtx, img, lx, ly, size, size, rot, 0.20);
        } else {
          targetCanopyCtx.fillStyle = isSnowTree
            ? '#d8ebf5'
            : isOasisPalm
              ? '#3f8a36'
              : isAlpineForest
                ? '#1d4229'
                : painted === 'forest' || region === 1
                  ? '#2e5424'
                  : '#2b4e22';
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

    for (let i = 0; i < 30; i++) {
      const ix = rand(i, cx * 7 + cy, 21) * TERRAIN_CHUNK_TEXEL_RES;
      const iy = rand(i, cx * 13 + cy * 3, 23) * TERRAIN_CHUNK_TEXEL_RES;
      const wx = chunkBaseX + ix * pxToWorld;
      const wy = chunkBaseY + iy * pxToWorld;
      const m = this.biomeSystem.coastMetric(wx, wy);
      if (m >= 40 || m < -80) continue;
      ctx.strokeStyle = 'rgba(180, 220, 255, 0.12)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(ix, iy);
      ctx.lineTo(ix + 10 + (i % 3) * 4, iy);
      ctx.stroke();
    }

    for (let i = 0; i < 14; i++) {
      const ix = rand(i, cy * 31, 31) * TERRAIN_CHUNK_TEXEL_RES;
      const iy = rand(i, cx * 17, 33) * TERRAIN_CHUNK_TEXEL_RES;
      const wx = chunkBaseX + ix * pxToWorld;
      const wy = chunkBaseY + iy * pxToWorld;
      if (
        this.biomeSystem.regionAt(wx, wy) !== 2 ||
        this.biomeSystem.isWater(wx, wy) ||
        this.paintedSurface.getPaintedMaterialAt(wx, wy, isWaterFn) !== null
      ) {
        continue;
      }
      ctx.strokeStyle = 'rgba(120, 110, 50, 0.35)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(ix, iy);
      ctx.lineTo(ix + 12, iy + 3);
      ctx.stroke();
    }
    return canopyCount;
  }

  public destroy(): void {
    this.tileMaskCanvas = null;
    this.tileMaskCtx = null;
    this.canopyScratchCanvas = null;
    this.canopyScratchCtx = null;
    this.hasAnyTilePattern = false;
    this.waterTilePattern = null;
    this.waterShallowTilePattern = null;
    this.grassTilePattern = null;
    this.meadowLushTilePattern = null;
    this.cityGardenTilePattern = null;
    this.forestTilePattern = null;
    this.forestAlpineTilePattern = null;
    this.forestFloorTilePattern = null;
    this.farmlandTilePattern = null;
    this.sandTilePattern = null;
    this.wetSandTilePattern = null;
    this.coastalCliffTilePattern = null;
    this.alpineRockTilePattern = null;
    this.alpineSummitTilePattern = null;
    this.padConcreteTilePattern = null;
    this.concretePortTilePattern = null;
    this.cobbleTilePattern = null;
    this.asphaltTilePattern = null;
    this.dirtTilePattern = null;
    this.tundraTilePattern = null;
    this.snowTilePattern = null;
    this.iceTilePattern = null;
    this.savannaTilePattern = null;
    this.desertDunesTilePattern = null;
    this.desertMesaTilePattern = null;
    this.deciduousTreeImgs = [];
    this.alpinePineImgs = [];
    this.snowPineImgs = [];
    this.desertRockCactusImg = null;
    this.desertOasisPalmsImg = null;
    this.rockOutcropImg = null;
  }
}
