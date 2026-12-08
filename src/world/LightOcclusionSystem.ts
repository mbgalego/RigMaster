import Phaser from 'phaser';
import {
  WorldObjects,
  compoundParts,
  compoundPartWorldObject,
  getGasCanopyCore,
} from './WorldObjects';
import {
  ShadowQualityMode,
  OccluderCategory,
  Vec2,
  OccluderPolygon,
  SpatialOccluderGrid,
  extractWorldObjectOccluder,
  extractObbPolygon,
  extractRegularPolygon,
  buildSpatialOccluderGrid,
  querySpatialOccluderGrid,
  computeRadialVisibilityPolygon,
  computeConeShadowPolygons,
  PhaserConePowerParams,
  evalPhaserConePower,
  solveHeadlightShadowByte,
} from '../systems/LightOcclusionMath';
import { PREFERENCE_KEYS } from '../systems/SaveManager';

export const SHADOW_MODE_STORAGE_KEY = PREFERENCE_KEYS.shadowMode;

const HEADLIGHT_SHADOW_TEX_KEY = 'rigmaster_headlight_shadow_map';
const STATIC_ATLAS_TEX_KEY = 'rigmaster_occluded_lamp_atlas';
const SHADOW_TEX_SIZE_DESKTOP = 224;
const SHADOW_TEX_SIZE_MOBILE = 160;
const ATLAS_TILE_SIZE = 128;
const VIEW_MARGIN = 580;

export interface HeadlightEmitterSpec {
  x: number;
  y: number;
  /** World heading in radians (0 = +X, PI/2 = +Y; matches Phaser ConeLight direction). */
  heading: number;
  /** Inner cone half-angle in radians (full brightness core). */
  innerHalfAngle: number;
  /** Outer cone half-angle in radians (smooth fade to zero). */
  halfAngle: number;
  radius: number;
  /** Exact Phaser ConeLight z height in world px (110 low / 180 high). */
  z: number;
  color: number;
  /** Exact Phaser ConeLight intensity passed to setIntensity(). */
  shaderIntensity: number;
  /** 0..1 effective brightness factor (headlight damage / flicker). */
  intensity: number;
  isHighBeam: boolean;
}

export interface DynamicOccluderSpec {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  angle: number;
  category?: OccluderCategory;
}

export interface CircleOccluderSpec {
  id: string;
  x: number;
  y: number;
  r: number;
  category?: OccluderCategory;
}

export interface LightOcclusionStats {
  mode: ShadowQualityMode;
  staticOccluderCount: number;
  cachedOccludedEmitters: number;
  renderedOccludedEmitters: number;
  activeDynamicOccluders: number;
  lastHeadlightShadowPolys: number;
}

interface CachedOccludedEmitter {
  id: string;
  kind: 'lamp' | 'gas_canopy';
  x: number;
  y: number;
  radius: number;
  color: number;
  baseAlpha: number;
  poly: Vec2[];
}

interface ActiveLampSpriteBinding {
  img: Phaser.GameObjects.Image;
  baseAlpha: number;
}

interface CompiledHeadlightShaderParams extends PhaserConePowerParams {
  colR: number;
  colG: number;
  colB: number;
  mask: Uint8Array;
}

export function loadSavedShadowMode(): ShadowQualityMode {
  try {
    const raw = window.localStorage.getItem(SHADOW_MODE_STORAGE_KEY);
    if (raw === 'full' || raw === 'headlights' || raw === 'off') return raw;
  } catch {
    // ignore storage errors
  }
  return 'full';
}

export function saveShadowMode(mode: ShadowQualityMode): void {
  try {
    window.localStorage.setItem(SHADOW_MODE_STORAGE_KEY, mode);
  } catch {
    // ignore storage errors
  }
}

/**
 * Photorealistic Hybrid 2D Raycast Light Occlusion & Shadow Renderer (Phase D11):
 *
 * 1. Player Headlights (Exact Phaser 4 `DefineLights.glsl` Inverse `MULTIPLY` Shadow-Map):
 *    - Phaser 4 WebGL `ConeLight` runs at FULL 100% intensity (zero milky additive polygons,
 *      zero concentric bands, 100% original crisp asphalt/building texture shading).
 *    - Back-face extruded raycast shadows for EVERY solid (including long walls, buildings, houses,
 *      containers, silos, rocks, log piles, trees, procedural forest trunks, lamp posts, traffic
 *      lights, gas pumps, wind turbines, AI traffic vehicles, loose trailers, and parked fleet trucks)
 *      are rasterized into anti-aliased shadow masks (`192×192`) and solved per RGB channel via the
 *      exact Phaser 4 `DefineLights.glsl` equation:
 *          outRGB = clamp((ambient + visibleLights) / min(1, ambient + allLights), 0, 1)
 *    - Multiplying the lit scene (`BlendModes.MULTIPLY`, depth `3.85` — below streetlamp pools `4.2`)
 *      completely erases headlight bleed behind walls back down to exact cool blue night ambient,
 *      produces natural dual-headlight half-shadow penumbras, and leaves unshadowed areas 100% untouched.
 *
 * 2. Static Streetlamps & Gas Canopies (Cached Smooth Gradient Sprite Atlas):
 *    - Occluded emitters are baked ONCE per map load (`objects.version`) into a single CanvasTexture
 *      atlas using the identical smooth radial gradient as `WorldLightPools` clipped to each 360°
 *      raycast visibility polygon (`1 draw call` WebGL, `0 ms/frame` steady state).
 */
export class LightOcclusionSystem {
  private scene: Phaser.Scene;
  private mode: ShadowQualityMode = 'full';

  // Headlight real-time MULTIPLY shadow-map resources (reusable buffers, adaptive desktop/mobile resolution)
  private shadowTexSize: number;
  private scratchCanvas: HTMLCanvasElement;
  private scratchCtx: CanvasRenderingContext2D | null;
  private maskBuffers: Uint8Array[];
  private outImageData: ImageData | null = null;
  private outUint32: Uint32Array | null = null;
  private headlightShadowTex: Phaser.Textures.CanvasTexture | null = null;
  private headlightShadowImg: Phaser.GameObjects.Image | null = null;

  // Reusable per-frame working buffers to avoid GC churn
  private candidatesBuf: OccluderPolygon[] = [];
  private activeEmittersBuf: HeadlightEmitterSpec[] = [];
  private perEmitterShadowsBuf: ReturnType<typeof computeConeShadowPolygons>[] = [];
  private compiledBuf: CompiledHeadlightShaderParams[] = [];

  // Headlight dirty-check cache (skips Canvas2D rasterization & pixel solve when unchanged)
  private lastHeadlightSignature = '';
  private lastHeadlightHadShadows = false;

  // Static occluded streetlamp/canopy sprite pool (backed by baked smooth-gradient atlas)
  private lampSpritePool: Phaser.GameObjects.Image[] = [];
  private activeLampBindings: ActiveLampSpriteBinding[] = [];
  private activeLampSpriteCount = 0;
  private hasStaticAtlas = false;

  private spatialGrid: SpatialOccluderGrid = buildSpatialOccluderGrid([]);
  private cachedEmitters: Map<string, CachedOccludedEmitter> = new Map();
  private occludedEmitterIds: Set<string> = new Set();
  private emptyIdSet: ReadonlySet<string> = new Set();

  private lastObjVersion = -1;
  private lastCamX = Number.NaN;
  private lastCamY = Number.NaN;
  private lastCamZoom = Number.NaN;
  private lastCamW = Number.NaN;
  private lastCamH = Number.NaN;
  private lastLampFactor = -1;
  private staticDirty = true;
  private wasHidden = true;

  // Diagnostics
  private renderedOccludedEmitters = 0;
  private activeDynamicOccluders = 0;
  private lastHeadlightShadowPolys = 0;

  constructor(scene: Phaser.Scene, initialMode?: ShadowQualityMode) {
    this.scene = scene;
    this.mode = initialMode ?? loadSavedShadowMode();

    const isNarrowViewport = typeof window !== 'undefined' && window.innerWidth > 0 && window.innerWidth < 768;
    const texSize = isNarrowViewport ? SHADOW_TEX_SIZE_MOBILE : SHADOW_TEX_SIZE_DESKTOP;
    this.shadowTexSize = texSize;
    this.maskBuffers = [
      new Uint8Array(texSize * texSize),
      new Uint8Array(texSize * texSize),
    ];

    this.scratchCanvas = document.createElement('canvas');
    this.scratchCanvas.width = texSize;
    this.scratchCanvas.height = texSize;
    this.scratchCtx = this.scratchCanvas.getContext('2d', { willReadFrequently: true });

    if (scene.textures.exists(HEADLIGHT_SHADOW_TEX_KEY)) {
      scene.textures.remove(HEADLIGHT_SHADOW_TEX_KEY);
    }
    this.headlightShadowTex = scene.textures.createCanvas(
      HEADLIGHT_SHADOW_TEX_KEY,
      texSize,
      texSize,
    );
    if (this.headlightShadowTex) {
      const ctx = this.headlightShadowTex.getContext();
      this.outImageData = ctx.createImageData(texSize, texSize);
      this.outUint32 = new Uint32Array(this.outImageData.data.buffer);
      this.outUint32.fill(0xffffffff);
      ctx.putImageData(this.outImageData, 0, 0);
      this.headlightShadowTex.refresh();
      this.headlightShadowImg = scene.add
        .image(0, 0, HEADLIGHT_SHADOW_TEX_KEY)
        .setDepth(3.85)
        .setBlendMode(Phaser.BlendModes.MULTIPLY)
        .setLighting(false)
        .setVisible(false);
    }
  }

  public getMode(): ShadowQualityMode {
    return this.mode;
  }

  public setMode(mode: ShadowQualityMode): void {
    if (this.mode === mode) return;
    this.mode = mode;
    saveShadowMode(mode);
    this.staticDirty = true;
    this.lastHeadlightSignature = '';
    if (mode === 'off') {
      this.hideAll();
    } else if (mode === 'headlights') {
      this.hideStaticLamps();
    }
  }

  public getOccludedEmitterIds(): ReadonlySet<string> {
    if (this.mode !== 'full' || !this.hasStaticAtlas) return this.emptyIdSet;
    return this.occludedEmitterIds;
  }

  private hideStaticLamps(): void {
    for (let i = 0; i < this.activeLampSpriteCount; i++) {
      this.lampSpritePool[i].setVisible(false);
    }
    this.activeLampSpriteCount = 0;
    this.activeLampBindings = [];
    this.renderedOccludedEmitters = 0;
    this.lastLampFactor = -1;
  }

  public hideAll(): void {
    this.lastHeadlightSignature = '';
    this.lastHeadlightHadShadows = false;
    if (this.wasHidden) {
      this.headlightShadowImg?.setVisible(false);
      return;
    }
    this.wasHidden = true;
    this.hideStaticLamps();
    this.headlightShadowImg?.setVisible(false);
    this.activeDynamicOccluders = 0;
    this.lastHeadlightShadowPolys = 0;
  }

  private acquireLampSprite(index: number): Phaser.GameObjects.Image {
    if (index < this.lampSpritePool.length) {
      return this.lampSpritePool[index];
    }
    const img = this.scene.add
      .image(0, 0, STATIC_ATLAS_TEX_KEY)
      .setDepth(4.2)
      .setBlendMode(Phaser.BlendModes.ADD)
      .setLighting(false)
      .setVisible(false);
    this.lampSpritePool.push(img);
    return img;
  }

  /**
   * Builds the static spatial occluder grid AND bakes ONE smooth radial-gradient sprite atlas
   * for all occluded streetlamps & gas canopies. Runs once per map load / editor mutation.
   */
  public ensureStaticCache(objects: WorldObjects): void {
    if (objects.version === this.lastObjVersion) return;
    this.lastObjVersion = objects.version;

    const polys: OccluderPolygon[] = [];
    for (let i = 0; i < objects.objects.length; i++) {
      const o = objects.objects[i];
      if (o.type === 'compound') {
        const parts = compoundParts(o);
        for (let pi = 0; pi < parts.length; pi++) {
          const partObj = compoundPartWorldObject(o, pi);
          if (!partObj) continue;
          const poly = extractWorldObjectOccluder(partObj);
          if (poly) polys.push(poly);
        }
      } else {
        const poly = extractWorldObjectOccluder(o);
        if (poly) polys.push(poly);
      }
    }

    this.spatialGrid = buildSpatialOccluderGrid(polys, 320);

    this.cachedEmitters.clear();
    this.occludedEmitterIds.clear();

    const emitterCandidates: Array<ReturnType<typeof compoundPartWorldObject>> = [];
    for (let i = 0; i < objects.objects.length; i++) {
      const o = objects.objects[i];
      if (o.type === 'compound') {
        const parts = compoundParts(o);
        for (let pi = 0; pi < parts.length; pi++) {
          const partObj = compoundPartWorldObject(o, pi);
          if (partObj && (partObj.type === 'lamp' || partObj.type === 'gas_canopy')) {
            emitterCandidates.push(partObj);
          }
        }
      } else if (o.type === 'lamp' || o.type === 'gas_canopy') {
        emitterCandidates.push(o);
      }
    }

    for (let i = 0; i < emitterCandidates.length; i++) {
      const o = emitterCandidates[i];
      if (!o) continue;
      if (o.type === 'lamp') {
        const prof = WorldObjects.getLampLightProfile(o);
        const bulb = prof.occluderPos;
        const radius = prof.poolRadius;
        const nearby = querySpatialOccluderGrid(
          this.spatialGrid,
          bulb.x - radius,
          bulb.y - radius,
          bulb.x + radius,
          bulb.y + radius,
        );
        if (nearby.length === 0) continue;
        const vis = computeRadialVisibilityPolygon(bulb.x, bulb.y, radius, nearby, {
          baseSamples: prof.variant === 'floodlight' ? 64 : 48,
          ignoreId: o.id,
          excludePolesWithinPx: 42,
        });
        if (!vis || vis.length < 3) continue;
        this.cachedEmitters.set(o.id, {
          id: o.id,
          kind: 'lamp',
          x: bulb.x,
          y: bulb.y,
          radius,
          color: prof.poolColor,
          baseAlpha: prof.baseAlpha,
          poly: vis,
        });
        this.occludedEmitterIds.add(o.id);
      } else if (o.type === 'gas_canopy') {
        const core = getGasCanopyCore(o);
        const radius = core.style === 'secondary' ? 210 : 315;
        const nearby = querySpatialOccluderGrid(
          this.spatialGrid,
          core.cx - radius,
          core.cy - radius,
          core.cx + radius,
          core.cy + radius,
        );
        if (nearby.length === 0) continue;
        const vis = computeRadialVisibilityPolygon(core.cx, core.cy, radius, nearby, {
          baseSamples: 48,
          ignoreId: o.id,
          excludeLowPropsWithinPx: 115,
          excludePolesWithinPx: 65,
        });
        if (!vis || vis.length < 3) continue;
        this.cachedEmitters.set(o.id, {
          id: o.id,
          kind: 'gas_canopy',
          x: core.cx,
          y: core.cy,
          radius,
          color: 0xfff0cc,
          baseAlpha: 0.52,
          poly: vis,
        });
        this.occludedEmitterIds.add(o.id);
      }
    }

    this.bakeStaticLampAtlas();
    this.staticDirty = true;
    this.lastHeadlightSignature = '';
  }

  private bakeStaticLampAtlas(): void {
    this.hideStaticLamps();
    if (this.scene.textures.exists(STATIC_ATLAS_TEX_KEY)) {
      this.scene.textures.remove(STATIC_ATLAS_TEX_KEY);
    }

    const items = Array.from(this.cachedEmitters.values());
    if (items.length === 0) {
      this.hasStaticAtlas = false;
      return;
    }

    const cols = Math.max(1, Math.ceil(Math.sqrt(items.length)));
    const rows = Math.max(1, Math.ceil(items.length / cols));
    const atlasW = cols * ATLAS_TILE_SIZE;
    const atlasH = rows * ATLAS_TILE_SIZE;

    const atlasTex = this.scene.textures.createCanvas(STATIC_ATLAS_TEX_KEY, atlasW, atlasH);
    if (!atlasTex) {
      this.hasStaticAtlas = false;
      return;
    }

    const ctx = atlasTex.getContext();
    ctx.clearRect(0, 0, atlasW, atlasH);

    const tileCanvas = document.createElement('canvas');
    tileCanvas.width = ATLAS_TILE_SIZE;
    tileCanvas.height = ATLAS_TILE_SIZE;
    const tctx = tileCanvas.getContext('2d');
    const half = ATLAS_TILE_SIZE / 2;

    for (let i = 0; i < items.length; i++) {
      const em = items[i];
      const tx = (i % cols) * ATLAS_TILE_SIZE;
      const ty = Math.floor(i / cols) * ATLAS_TILE_SIZE;

      if (tctx) {
        tctx.clearRect(0, 0, ATLAS_TILE_SIZE, ATLAS_TILE_SIZE);
        tctx.save();
        tctx.beginPath();
        const scale = (half - 1) / em.radius;
        const poly = em.poly;
        for (let pi = 0; pi < poly.length; pi++) {
          const px = half + (poly[pi].x - em.x) * scale;
          const py = half + (poly[pi].y - em.y) * scale;
          if (pi === 0) tctx.moveTo(px, py);
          else tctx.lineTo(px, py);
        }
        tctx.closePath();
        tctx.fillStyle = '#ffffff';
        tctx.shadowColor = '#ffffff';
        tctx.shadowBlur = 1.4;
        tctx.fill();
        tctx.shadowBlur = 0;

        tctx.globalCompositeOperation = 'source-in';
        const grad = tctx.createRadialGradient(half, half, 0, half, half, half);
        grad.addColorStop(0.0, 'rgba(255, 255, 255, 1.0)');
        grad.addColorStop(0.16, 'rgba(255, 253, 245, 0.78)');
        grad.addColorStop(0.38, 'rgba(255, 248, 232, 0.42)');
        grad.addColorStop(0.64, 'rgba(255, 242, 215, 0.14)');
        grad.addColorStop(0.86, 'rgba(255, 238, 205, 0.025)');
        grad.addColorStop(1.0, 'rgba(255, 235, 200, 0.0)');
        tctx.fillStyle = grad;
        tctx.fillRect(0, 0, ATLAS_TILE_SIZE, ATLAS_TILE_SIZE);
        tctx.restore();

        ctx.drawImage(tileCanvas, tx, ty);
      }

      atlasTex.add(em.id, 0, tx, ty, ATLAS_TILE_SIZE, ATLAS_TILE_SIZE);
    }

    atlasTex.refresh();
    this.hasStaticAtlas = true;

    for (let i = 0; i < this.lampSpritePool.length; i++) {
      this.lampSpritePool[i].setTexture(STATIC_ATLAS_TEX_KEY).setVisible(false);
    }
  }

  /** Lazily builds the static lamp occlusion atlas when idle (only needed at dusk/night in full shadow mode). */
  public prewarmStaticCache(objects: WorldObjects): void {
    if (this.mode !== 'full' || this.hasStaticAtlas) return;
    this.ensureStaticCache(objects);
  }

  public updateStaticLamps(
    objects: WorldObjects,
    view: Phaser.Geom.Rectangle,
    camZoom: number,
    lampFactor: number,
    isEditorMode: boolean,
  ): void {
    if (isEditorMode || camZoom < 0.12 || this.mode !== 'full' || lampFactor <= 0.025) {
      if (this.activeLampSpriteCount > 0) this.hideStaticLamps();
      return;
    }

    this.ensureStaticCache(objects);
    if (!this.hasStaticAtlas) {
      if (this.activeLampSpriteCount > 0) this.hideStaticLamps();
      return;
    }

    this.wasHidden = false;
    const lf = Phaser.Math.Clamp(lampFactor, 0, 1);
    const midX = view.x + view.width * 0.5;
    const midY = view.y + view.height * 0.5;

    const needsLayout =
      this.staticDirty ||
      Number.isNaN(this.lastCamX) ||
      Math.abs(midX - this.lastCamX) > 120 ||
      Math.abs(midY - this.lastCamY) > 120 ||
      Math.abs(camZoom - this.lastCamZoom) > 0.01 ||
      Math.abs(view.width - this.lastCamW) > 64 ||
      Math.abs(view.height - this.lastCamH) > 64;

    if (needsLayout) {
      this.staticDirty = false;
      this.lastCamX = midX;
      this.lastCamY = midY;
      this.lastCamZoom = camZoom;
      this.lastCamW = view.width;
      this.lastCamH = view.height;
      this.lastLampFactor = lf;

      const minX = view.x - VIEW_MARGIN;
      const maxX = view.x + view.width + VIEW_MARGIN;
      const minY = view.y - VIEW_MARGIN;
      const maxY = view.y + view.height + VIEW_MARGIN;

      let idx = 0;
      const bindings: ActiveLampSpriteBinding[] = [];

      for (const em of this.cachedEmitters.values()) {
        if (em.x < minX || em.x > maxX || em.y < minY || em.y > maxY) continue;
        const img = this.acquireLampSprite(idx++);
        img
          .setTexture(STATIC_ATLAS_TEX_KEY, em.id)
          .setPosition(em.x, em.y)
          .setDisplaySize(em.radius * 2, em.radius * 2)
          .setTint(em.color)
          .setAlpha(em.baseAlpha * lf)
          .setVisible(true);
        bindings.push({ img, baseAlpha: em.baseAlpha });
      }

      for (let i = idx; i < this.activeLampSpriteCount; i++) {
        this.lampSpritePool[i].setVisible(false);
      }
      this.activeLampSpriteCount = idx;
      this.activeLampBindings = bindings;
      this.renderedOccludedEmitters = idx;
      return;
    }

    if (Math.abs(lf - this.lastLampFactor) > 0.004) {
      this.lastLampFactor = lf;
      for (let i = 0; i < this.activeLampBindings.length; i++) {
        const b = this.activeLampBindings[i];
        b.img.setAlpha(b.baseAlpha * lf);
      }
    }
  }

  /**
   * Computes & uploads the physically exact per-channel RGB `MULTIPLY` shadow map matching
   * Phaser 4's `DefineLights.glsl` shader so zero headlight light bleeds behind any solid wall,
   * building, car, trailer, tree, or pole.
   */
  public updateHeadlights(
    objects: WorldObjects,
    emitters: HeadlightEmitterSpec[],
    dynamicObbSpecs: DynamicOccluderSpec[],
    circleSpecs: CircleOccluderSpec[],
    ambientRgb: { r: number; g: number; b: number },
    isEditorMode: boolean,
    vehicleLayer = 0,
  ): void {
    if (
      this.mode === 'off' ||
      isEditorMode ||
      emitters.length === 0 ||
      !this.headlightShadowTex ||
      !this.headlightShadowImg ||
      !this.scratchCtx ||
      !this.outImageData ||
      !this.outUint32
    ) {
      this.headlightShadowImg?.setVisible(false);
      this.activeDynamicOccluders = 0;
      this.lastHeadlightShadowPolys = 0;
      this.lastHeadlightSignature = '';
      this.lastHeadlightHadShadows = false;
      return;
    }

    this.ensureStaticCache(objects);
    this.wasHidden = false;

    // Depth 3.85 sits right above static terrain/roads/buildings (3 / 3.5) and BELOW traffic LEDs (4)
    // and streetlamp pools (4.2), so streetlamps behind walls still illuminate shadowed ground naturally!
    const shadowDepth = vehicleLayer === 1 ? 16.30 : 3.85;
    if (this.headlightShadowImg.depth !== shadowDepth) {
      this.headlightShadowImg.setDepth(shadowDepth);
    }

    // Tight world-space AABB around the forward headlight cones (~2× higher shadow resolution)
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    const expand = (px: number, py: number) => {
      if (px < minX) minX = px;
      if (py < minY) minY = py;
      if (px > maxX) maxX = px;
      if (py > maxY) maxY = py;
    };

    let sig = `${this.lastObjVersion}|${vehicleLayer}|${this.mode}|${ambientRgb.r >> 2},${ambientRgb.g >> 2},${ambientRgb.b >> 2}`;
    for (let i = 0; i < emitters.length && i < 2; i++) {
      const e = emitters[i];
      expand(e.x, e.y);
      for (let step = -2; step <= 2; step++) {
        const ang = e.heading + (step * 0.5) * e.halfAngle;
        expand(e.x + Math.cos(ang) * e.radius, e.y + Math.sin(ang) * e.radius);
      }
      sig += `;E${Math.round(e.x)},${Math.round(e.y)},${Math.round(e.heading * 100)},${Math.round(e.radius)},${Math.round(e.shaderIntensity * 40)},${e.color}`;
    }

    const pad = 20;
    minX -= pad;
    minY -= pad;
    maxX += pad;
    maxY += pad;

    const boxSize = Math.max(64, Math.max(maxX - minX, maxY - minY));
    const boxMidX = (minX + maxX) * 0.5;
    const boxMidY = (minY + maxY) * 0.5;
    const boxLeft = boxMidX - boxSize * 0.5;
    const boxTop = boxMidY - boxSize * 0.5;
    const boxRight = boxLeft + boxSize;
    const boxBottom = boxTop + boxSize;

    // Include only in-box dynamic occluders in the dirty-check signature so distant moving traffic
    // does not invalidate a stationary truck's shadow map.
    let dynInBoxCount = 0;
    for (let i = 0; i < dynamicObbSpecs.length; i++) {
      const d = dynamicObbSpecs[i];
      const dPad = Math.max(d.w, d.h) * 0.6;
      if (d.x + dPad < boxLeft || d.x - dPad > boxRight || d.y + dPad < boxTop || d.y - dPad > boxBottom) {
        continue;
      }
      dynInBoxCount++;
      sig += `;D${d.id},${Math.round(d.x * 0.5)},${Math.round(d.y * 0.5)},${Math.round(d.angle * 20)}`;
    }
    let circInBoxCount = 0;
    for (let i = 0; i < circleSpecs.length; i++) {
      const c = circleSpecs[i];
      if (c.x + c.r < boxLeft || c.x - c.r > boxRight || c.y + c.r < boxTop || c.y - c.r > boxBottom) {
        continue;
      }
      circInBoxCount++;
      sig += `;C${c.id}`;
    }

    // Dirty-check fast path: skip raycast, Canvas2D rasterization, getImageData & pixel solve when unchanged
    if (sig === this.lastHeadlightSignature) {
      if (this.headlightShadowImg.visible !== this.lastHeadlightHadShadows) {
        this.headlightShadowImg.setVisible(this.lastHeadlightHadShadows);
      }
      return;
    }
    this.lastHeadlightSignature = sig;

    // 1. Gather all static solids (layer 0) + dynamic vehicles/trailers + procedural forest tree trunks
    const candidates = this.candidatesBuf;
    candidates.length = 0;
    if (vehicleLayer === 0) {
      const staticHits = querySpatialOccluderGrid(this.spatialGrid, boxLeft, boxTop, boxRight, boxBottom);
      for (let i = 0; i < staticHits.length; i++) {
        candidates.push(staticHits[i]);
      }
    }

    let dynCount = 0;
    if (dynInBoxCount > 0) {
      for (let i = 0; i < dynamicObbSpecs.length; i++) {
        const d = dynamicObbSpecs[i];
        const dPad = Math.max(d.w, d.h) * 0.6;
        if (d.x + dPad < boxLeft || d.x - dPad > boxRight || d.y + dPad < boxTop || d.y - dPad > boxBottom) {
          continue;
        }
        candidates.push(extractObbPolygon(d.id, d.x, d.y, d.w, d.h, d.angle, 0.5, d.category ?? 'vehicle'));
        dynCount++;
      }
    }

    if (circInBoxCount > 0) {
      for (let i = 0; i < circleSpecs.length; i++) {
        const c = circleSpecs[i];
        if (c.x + c.r < boxLeft || c.x - c.r > boxRight || c.y + c.r < boxTop || c.y - c.r > boxBottom) {
          continue;
        }
        candidates.push(extractRegularPolygon(c.id, c.x, c.y, c.r, 6, 0, c.category ?? 'tree'));
        dynCount++;
      }
    }
    this.activeDynamicOccluders = dynCount;

    if (candidates.length === 0) {
      this.headlightShadowImg.setVisible(false);
      this.lastHeadlightShadowPolys = 0;
      this.lastHeadlightHadShadows = false;
      return;
    }

    // 2. Compute back-face shadow polygons per active headlight
    const activeEmitters = this.activeEmittersBuf;
    const perEmitterShadows = this.perEmitterShadowsBuf;
    activeEmitters.length = 0;
    perEmitterShadows.length = 0;
    let totalShadowPolys = 0;

    for (let i = 0; i < emitters.length && activeEmitters.length < 2; i++) {
      const e = emitters[i];
      if (e.intensity <= 0.01 || e.radius <= 1 || e.shaderIntensity <= 0.01) continue;
      // Add a tiny +0.03 rad polygon margin so shadow geometry never clips short of the cone feather;
      // evalPhaserConePower still uses exact e.halfAngle so outside the true cone the multiplier is 1.0.
      const sh = computeConeShadowPolygons(e.x, e.y, e.heading, e.halfAngle + 0.03, e.radius, candidates);
      activeEmitters.push(e);
      perEmitterShadows.push(sh);
      totalShadowPolys += sh.length;
    }
    this.lastHeadlightShadowPolys = totalShadowPolys;

    // Fast path: zero obstacles inside headlight cones => 100% untouched native WebGL ConeLight!
    if (totalShadowPolys === 0) {
      this.headlightShadowImg.setVisible(false);
      this.lastHeadlightHadShadows = false;
      return;
    }

    // 3. Rasterize anti-aliased shadow mask per headlight into reusable 1-byte mask buffers
    const texSize = this.shadowTexSize;
    const sctx = this.scratchCtx;
    const scale = texSize / boxSize;
    const invScale = boxSize / texSize;
    const compiled = this.compiledBuf;
    compiled.length = 0;

    for (let i = 0; i < activeEmitters.length; i++) {
      const e = activeEmitters[i];
      const shadows = perEmitterShadows[i];
      const mask = this.maskBuffers[i];

      if (shadows.length === 0) {
        mask.fill(0);
      } else {
        sctx.clearRect(0, 0, texSize, texSize);
        sctx.fillStyle = '#ffffff';
        sctx.shadowColor = '#ffffff';
        sctx.shadowBlur = 0.85;
        sctx.beginPath();
        for (let si = 0; si < shadows.length; si++) {
          const pts = shadows[si].points;
          for (let pi = 0; pi < pts.length; pi++) {
            const cx = (pts[pi].x - boxLeft) * scale;
            const cy = (pts[pi].y - boxTop) * scale;
            if (pi === 0) sctx.moveTo(cx, cy);
            else sctx.lineTo(cx, cy);
          }
          sctx.closePath();
        }
        sctx.fill('nonzero');
        sctx.shadowBlur = 0;

        const raw = sctx.getImageData(0, 0, texSize, texSize).data;
        for (let p = 0, q = 3; p < mask.length; p++, q += 4) {
          mask[p] = raw[q];
        }
      }

      const cosOuter = Math.cos(e.halfAngle);
      const cosInner = Math.cos(e.innerHalfAngle);
      const cosSpan = Math.max(1e-4, cosInner - cosOuter);
      compiled.push({
        x: e.x,
        y: e.y,
        dirX: Math.cos(e.heading),
        dirY: Math.sin(e.heading),
        cosOuter,
        invCosSpan: 1 / cosSpan,
        invRadiusSq: 1 / (e.radius * e.radius),
        z: e.z,
        zSq: e.z * e.z,
        shaderIntensity: e.shaderIntensity,
        colR: ((e.color >> 16) & 0xff) / 255,
        colG: ((e.color >> 8) & 0xff) / 255,
        colB: (e.color & 0xff) / 255,
        mask,
      });
    }

    // 4. Exact per-channel RGB shadow solve matching Phaser 4 DefineLights.glsl:
    //    out = (ambient + visibleLights) / min(1.0, ambient + unoccludedLights)
    const ambR = Math.max(0.01, ambientRgb.r / 255);
    const ambG = Math.max(0.01, ambientRgb.g / 255);
    const ambB = Math.max(0.01, ambientRgb.b / 255);

    const out32 = this.outUint32;
    const outBytes = this.outImageData.data;
    const c0 = compiled[0];
    const c1 = compiled.length > 1 ? compiled[1] : null;
    const m0 = c0.mask;
    const m1 = c1 ? c1.mask : null;

    let pIdx = 0;
    for (let py = 0; py < texSize; py++) {
      const wy = boxTop + (py + 0.5) * invScale;
      for (let px = 0; px < texSize; px++, pIdx++) {
        const b0 = m0[pIdx];
        const b1 = m1 ? m1[pIdx] : 0;
        if ((b0 | b1) === 0) {
          out32[pIdx] = 0xffffffff;
          continue;
        }

        const wx = boxLeft + (px + 0.5) * invScale;
        const p0 = evalPhaserConePower(wx, wy, c0);
        const p1 = c1 ? evalPhaserConePower(wx, wy, c1) : 0;

        if (p0 <= 0.001 && p1 <= 0.001) {
          out32[pIdx] = 0xffffffff;
          continue;
        }

        const f0 = 1 - b0 * (1 / 255);
        const f1 = 1 - b1 * (1 / 255);

        const addR = p0 * c0.colR + (c1 ? p1 * c1.colR : 0);
        const addG = p0 * c0.colG + (c1 ? p1 * c1.colG : 0);
        const addB = p0 * c0.colB + (c1 ? p1 * c1.colB : 0);

        const visAddR = p0 * f0 * c0.colR + (c1 ? p1 * f1 * c1.colR : 0);
        const visAddG = p0 * f0 * c0.colG + (c1 ? p1 * f1 * c1.colG : 0);
        const visAddB = p0 * f0 * c0.colB + (c1 ? p1 * f1 * c1.colB : 0);

        const off = pIdx << 2;
        outBytes[off] = solveHeadlightShadowByte(ambR, addR, visAddR);
        outBytes[off + 1] = solveHeadlightShadowByte(ambG, addG, visAddG);
        outBytes[off + 2] = solveHeadlightShadowByte(ambB, addB, visAddB);
        outBytes[off + 3] = 255;
      }
    }

    const shadowCtx = this.headlightShadowTex.getContext();
    shadowCtx.putImageData(this.outImageData, 0, 0);
    this.headlightShadowTex.refresh();
    this.headlightShadowImg
      .setPosition(boxMidX, boxMidY)
      .setDisplaySize(boxSize, boxSize)
      .setVisible(true);
    this.lastHeadlightHadShadows = true;
  }

  public getStats(): LightOcclusionStats {
    return {
      mode: this.mode,
      staticOccluderCount: this.spatialGrid.all.length,
      cachedOccludedEmitters: this.cachedEmitters.size,
      renderedOccludedEmitters: this.renderedOccludedEmitters,
      activeDynamicOccluders: this.activeDynamicOccluders,
      lastHeadlightShadowPolys: this.lastHeadlightShadowPolys,
    };
  }

  public destroy(): void {
    for (const img of this.lampSpritePool) img.destroy();
    this.lampSpritePool = [];
    this.activeLampBindings = [];
    this.headlightShadowImg?.destroy();
    this.headlightShadowImg = null;
    if (this.scene.textures.exists(HEADLIGHT_SHADOW_TEX_KEY)) {
      this.scene.textures.remove(HEADLIGHT_SHADOW_TEX_KEY);
    }
    if (this.scene.textures.exists(STATIC_ATLAS_TEX_KEY)) {
      this.scene.textures.remove(STATIC_ATLAS_TEX_KEY);
    }
    this.headlightShadowTex = null;
    this.outImageData = null;
    this.outUint32 = null;
    this.cachedEmitters.clear();
    this.occludedEmitterIds.clear();
  }
}
