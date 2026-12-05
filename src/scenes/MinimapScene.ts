import Phaser from 'phaser';
import { World } from '../world/World';
import { TERRAIN_PAINT_MAP, isWaterPaintMaterial } from '../world/WorldTerrain';
import { TrailerManager } from '../systems/TrailerManager';
import { TRUCK_CATALOG } from '../systems/TruckCatalog';
import { WeatherSystem } from '../systems/WeatherSystem';
import type { MainScene } from './MainScene';

/**
 * Dedicated HUD overlay scene for the local-radius GPS minimap.
 *
 * Unlike the Strategic World Map (which always covers the entire world with zoom/pan),
 * the Minimap displays a fixed bounded regional window (VIEW_SPAN_WORLD × VIEW_SPAN_WORLD)
 * centered on the player truck (or Editor camera), keeping roads, intersections, docks,
 * and vehicles readable regardless of future world expansion.
 *
 * Keeping the minimap in its own scene guarantees its camera zoom stays locked at 1.0,
 * so zooming in/out in Drive or Editor mode never resizes or shifts the minimap HUD.
 */
export class MinimapScene extends Phaser.Scene {
  public static readonly DISPLAY_SIZE = 150;
  public static readonly MOBILE_DISPLAY_SIZE = 116;
  public static readonly MARGIN_RIGHT = 10;
  public static readonly TOP = 58;
  /** World-space width/height covered by the minimap window (6.4 km × 6.4 km, radius 3.2 km). */
  public static readonly VIEW_SPAN_WORLD = 6400;
  private static readonly BASE_PX_PER_TILE = 3;
  private static readonly VIEW_TEX_SIZE = 220;

  public static getDisplaySize(viewportWidth: number): number {
    return viewportWidth < 640 ? MinimapScene.MOBILE_DISPLAY_SIZE : MinimapScene.DISPLAY_SIZE;
  }

  private minimapImage: Phaser.GameObjects.Image | null = null;
  private minimapOverlay: Phaser.GameObjects.Graphics | null = null;
  private lastVersion: number = -1;
  private lastViewCenterX: number = Number.NaN;
  private lastViewCenterY: number = Number.NaN;
  private lastOverlayDrawAt: number = -1000;
  private currentDispSize: number = MinimapScene.DISPLAY_SIZE;
  private staticBaseCache: {
    mmW: number;
    mmH: number;
    baseCanvas: HTMLCanvasElement;
    landMaskCanvas: HTMLCanvasElement;
    dynamicMaskCanvas: HTMLCanvasElement;
    paintScratchCanvas: HTMLCanvasElement;
  } | null = null;

  constructor() {
    super({ key: 'MinimapScene' });
  }

  public create() {
    this.cameras.main.setZoom(1);
    this.cameras.main.setScroll(0, 0);

    const maxSpan = Math.max(World.WORLD_SPAN_W, World.WORLD_SPAN_H);
    const effScale = Math.min(MinimapScene.BASE_PX_PER_TILE / 128, 2048 / maxSpan);
    const mmW = Math.max(256, Math.round(World.WORLD_SPAN_W * effScale));
    const mmH = Math.max(256, Math.round(World.WORLD_SPAN_H * effScale));

    if (this.textures.exists('minimap_base')) this.textures.remove('minimap_base');
    const baseTex = this.textures.createCanvas('minimap_base', mmW, mmH);
    if (!baseTex) return;

    if (this.textures.exists('minimap_view')) this.textures.remove('minimap_view');
    const viewTex = this.textures.createCanvas(
      'minimap_view',
      MinimapScene.VIEW_TEX_SIZE,
      MinimapScene.VIEW_TEX_SIZE,
    );
    if (!viewTex) return;

    const disp = MinimapScene.getDisplaySize(this.scale.width);
    this.minimapImage = this.add.image(0, 0, 'minimap_view')
      .setOrigin(0, 0)
      .setScrollFactor(0)
      .setDepth(120)
      .setAlpha(0.94)
      .setDisplaySize(disp, disp);

    this.minimapOverlay = this.add.graphics().setScrollFactor(0).setDepth(121);

    this.reposition();
    this.lastVersion = -1;
    this.lastViewCenterX = Number.NaN;
    this.lastViewCenterY = Number.NaN;

    const onScaleResize = () => this.reposition();
    this.scale.on('resize', onScaleResize);
    this.events.once('shutdown', () => {
      this.scale.off('resize', onScaleResize);
      this.minimapImage = null;
      this.minimapOverlay = null;
      if (this.textures.exists('minimap_base')) this.textures.remove('minimap_base');
      if (this.textures.exists('minimap_view')) this.textures.remove('minimap_view');
    });
  }

  private getLayoutMetrics(): { disp: number; marginRight: number; top: number } {
    const sx = this.scale.displayScale?.x > 0 ? this.scale.displayScale.x : 1;
    const sy = this.scale.displayScale?.y > 0 ? this.scale.displayScale.y : 1;
    const cssW = this.scale.displaySize?.width > 0 ? this.scale.displaySize.width : this.scale.width;
    const dispCss = MinimapScene.getDisplaySize(cssW);
    return {
      disp: Math.max(72, Math.round(dispCss * sx)),
      marginRight: Math.max(4, Math.round(MinimapScene.MARGIN_RIGHT * sx)),
      top: Math.max(24, Math.round(MinimapScene.TOP * sy)),
    };
  }

  private reposition() {
    if (!this.minimapImage) return;
    const { disp, marginRight, top } = this.getLayoutMetrics();
    this.currentDispSize = disp;
    this.cameras.main.setZoom(1);
    this.cameras.main.setScroll(0, 0);
    this.minimapImage.setDisplaySize(disp, disp);
    this.minimapImage.setPosition(this.scale.width - disp - marginRight, top);
    this.lastOverlayDrawAt = -1000;
  }

  public getRect(): { x: number; y: number; width: number; height: number } {
    const { disp, marginRight, top } = this.getLayoutMetrics();
    return {
      x: this.scale.width - disp - marginRight,
      y: top,
      width: disp,
      height: disp,
    };
  }

  /** Returns the current world-space bounds rendered inside the bounded local minimap. */
  public getViewBounds(): { centerX: number; centerY: number; spanWorld: number } {
    return {
      centerX: Number.isFinite(this.lastViewCenterX) ? this.lastViewCenterX : 0,
      centerY: Number.isFinite(this.lastViewCenterY) ? this.lastViewCenterY : 0,
      spanWorld: MinimapScene.VIEW_SPAN_WORLD,
    };
  }

  public update(time: number) {
    const mainScene = this.scene.get('MainScene') as MainScene | undefined;
    if (!mainScene || !mainScene.world || !mainScene.truck || !this.minimapOverlay || !this.minimapImage) return;

    // Guarantee zoom stays locked at 1.0 on every frame
    if (this.cameras.main.zoom !== 1) this.cameras.main.setZoom(1);

    const visible = mainScene.isMinimapVisible();
    this.minimapImage.setVisible(visible);
    if (!visible) {
      this.minimapOverlay.clear();
      this.lastVersion = -1;
      return;
    }

    const baseRedrawn = this.lastVersion !== mainScene.world.version;
    if (baseRedrawn) {
      this.lastVersion = mainScene.world.version;
      this.redrawBase(mainScene);
    }

    // Center on player truck in Drive mode, or active camera midpoint in Editor mode
    const centerX = mainScene.isEditorMode
      ? mainScene.cameras.main.midPoint.x
      : mainScene.truck.body.position.x;
    const centerY = mainScene.isEditorMode
      ? mainScene.cameras.main.midPoint.y
      : mainScene.truck.body.position.y;

    const viewMoved =
      baseRedrawn ||
      !Number.isFinite(this.lastViewCenterX) ||
      Math.hypot(centerX - this.lastViewCenterX, centerY - this.lastViewCenterY) >= 28;
    if (viewMoved) {
      this.lastViewCenterX = centerX;
      this.lastViewCenterY = centerY;
      this.updateViewTexture(centerX, centerY);
    }

    // Throttle overlay vector redraws to ~20Hz unless minimap texture or world changed
    if (viewMoved || time - this.lastOverlayDrawAt >= 50) {
      this.lastOverlayDrawAt = time;
      this.drawOverlay(mainScene, time, centerX, centerY);
    }
  }

  private ensureStaticBaseCache(
    mainScene: MainScene,
    mmW: number,
    mmH: number,
  ): NonNullable<MinimapScene['staticBaseCache']> | null {
    if (this.staticBaseCache && this.staticBaseCache.mmW === mmW && this.staticBaseCache.mmH === mmH) {
      return this.staticBaseCache;
    }
    if (typeof document === 'undefined') return null;

    const baseCanvas = document.createElement('canvas');
    baseCanvas.width = mmW;
    baseCanvas.height = mmH;
    const baseCtx = baseCanvas.getContext('2d');

    const landMaskCanvas = document.createElement('canvas');
    landMaskCanvas.width = mmW;
    landMaskCanvas.height = mmH;
    const maskCtx = landMaskCanvas.getContext('2d');

    const paintScratchCanvas = document.createElement('canvas');
    paintScratchCanvas.width = mmW;
    paintScratchCanvas.height = mmH;

    const dynamicMaskCanvas = document.createElement('canvas');
    dynamicMaskCanvas.width = mmW;
    dynamicMaskCanvas.height = mmH;

    if (!baseCtx || !maskCtx) return null;

    const px = 2;
    const minX = World.WORLD_MIN_X;
    const minY = World.WORLD_MIN_Y;
    const scaleX = mmW / World.WORLD_SPAN_W;
    const scaleY = mmH / World.WORLD_SPAN_H;

    baseCtx.fillStyle = '#091f33';
    baseCtx.fillRect(0, 0, mmW, mmH);
    const terrain = mainScene.world.terrain;
    for (let my = 0; my < mmH; my += px) {
      for (let mx = 0; mx < mmW; mx += px) {
        const wx = minX + mx / scaleX;
        const wy = minY + my / scaleY;
        const m = terrain.coastMetric(wx, wy);
        if (m >= 40) {
          maskCtx.fillStyle = '#ffffff';
          maskCtx.fillRect(mx, my, px, px);
        }
        if (m < -60) continue;
        if (m < 40) {
          baseCtx.fillStyle = '#11344e';
        } else if (m < 130) {
          const shore = terrain.shoreKindAt(wx, wy);
          if (shore === 'snow') baseCtx.fillStyle = '#a8c2d4';
          else if (shore === 'desert') baseCtx.fillStyle = '#c89b58';
          else if (shore === 'rock') baseCtx.fillStyle = '#555e67';
          else baseCtx.fillStyle = '#8a744d';
        } else {
          const alt = terrain.elevationAt(wx, wy, m);
          const region = terrain.regionAt(wx, wy, m, alt);
          if (region === 18) baseCtx.fillStyle = '#8c8272';
          else if (region === 17) baseCtx.fillStyle = '#344620';
          else if (region === 16) baseCtx.fillStyle = '#3a7a38';
          else if (region === 15) baseCtx.fillStyle = '#a5583a';
          else if (region === 14) baseCtx.fillStyle = '#cc9c56';
          else if (region === 13) baseCtx.fillStyle = '#8b7947';
          else if (region === 12) baseCtx.fillStyle = '#7ec9ea';
          else if (region === 11) baseCtx.fillStyle = '#d3e5f2';
          else if (region === 10) baseCtx.fillStyle = '#627d76';
          else if (alt >= 460) baseCtx.fillStyle = '#8b99a8';
          else if (alt >= 260) baseCtx.fillStyle = '#556370';
          else if (alt >= 55) baseCtx.fillStyle = '#1c3b25';
          else baseCtx.fillStyle = '#22381f';
        }
        baseCtx.fillRect(mx, my, px, px);
      }
    }

    this.staticBaseCache = {
      mmW,
      mmH,
      baseCanvas,
      landMaskCanvas,
      dynamicMaskCanvas,
      paintScratchCanvas,
    };
    return this.staticBaseCache;
  }

  private redrawBase(mainScene: MainScene) {
    const texture = this.textures.get('minimap_base') as Phaser.Textures.CanvasTexture | null;
    if (!texture) return;
    const ctx = texture.getContext();
    const px = 2;
    const mmW = texture.width;
    const mmH = texture.height;
    const minX = World.WORLD_MIN_X;
    const minY = World.WORLD_MIN_Y;
    const scaleX = mmW / World.WORLD_SPAN_W;
    const scaleY = mmH / World.WORLD_SPAN_H;
    const scale = Math.min(scaleX, scaleY);

    const terrain = mainScene.world.terrain;
    const staticCache = this.ensureStaticBaseCache(mainScene, mmW, mmH);
    if (staticCache) {
      ctx.drawImage(staticCache.baseCanvas, 0, 0);
    } else {
      ctx.fillStyle = '#091f33';
      ctx.fillRect(0, 0, mmW, mmH);
    }

    const paintStrokes = terrain.getPaintStrokes();
    if (paintStrokes.length > 0) {
      const sctx = staticCache?.paintScratchCanvas.getContext('2d') ?? null;
      const dmCtx = staticCache?.dynamicMaskCanvas.getContext('2d') ?? null;
      if (dmCtx && staticCache) {
        dmCtx.globalCompositeOperation = 'source-over';
        dmCtx.clearRect(0, 0, mmW, mmH);
        dmCtx.drawImage(staticCache.landMaskCanvas, 0, 0);
      }
      const drawStroke = (
        target: CanvasRenderingContext2D,
        s: (typeof paintStrokes)[number],
        overrideColor?: string,
      ) => {
        if (s.points.length === 0) return;
        const color = overrideColor ?? (TERRAIN_PAINT_MAP[s.material]?.minimapColor ?? '#64748b');
        const r = Math.max(1.2, s.radius * scale);
        target.save();
        target.lineCap = 'round';
        target.lineJoin = 'round';
        target.fillStyle = color;
        target.strokeStyle = color;
        if (s.points.length === 1) {
          target.beginPath();
          target.arc((s.points[0].x - minX) * scaleX, (s.points[0].y - minY) * scaleY, r, 0, Math.PI * 2);
          target.fill();
        } else {
          target.lineWidth = r * 2;
          target.beginPath();
          s.points.forEach((p, i) => {
            const mx = (p.x - minX) * scaleX;
            const my = (p.y - minY) * scaleY;
            if (i === 0) target.moveTo(mx, my);
            else target.lineTo(mx, my);
          });
          target.stroke();
        }
        target.restore();
      };

      for (const s of paintStrokes) {
        const isWaterBrush = isWaterPaintMaterial(s.material);
        const clipShore = s.clipWater && !isWaterBrush;
        if (clipShore && sctx && staticCache) {
          sctx.clearRect(0, 0, mmW, mmH);
          sctx.globalCompositeOperation = 'source-over';
          drawStroke(sctx, s);
          sctx.globalCompositeOperation = 'destination-in';
          sctx.drawImage(dmCtx ? staticCache.dynamicMaskCanvas : staticCache.landMaskCanvas, 0, 0);
          sctx.globalCompositeOperation = 'source-over';
          ctx.drawImage(staticCache.paintScratchCanvas, 0, 0);
        } else {
          drawStroke(ctx, s);
          if (dmCtx) {
            dmCtx.globalCompositeOperation = isWaterBrush ? 'destination-out' : 'source-over';
            drawStroke(dmCtx, s, '#ffffff');
          }
        }
      }
    }

    const roadColors: Record<string, string> = {
      asphalt: '#64748b',
      cobble: '#7c8598',
      dirt: '#9a7140',
      snow: '#94a3b8',
      ice: '#38bdf8',
      desert_sand: '#d97706',
    };
    const sortedRoads = [...mainScene.roadNetwork.roads].sort((a, b) => (a.layer ?? 0) - (b.layer ?? 0));
    for (const road of sortedRoads) {
      const roadW = Math.max(1.8, road.points.reduce((m, p) => Math.max(m, p.w), 0) * scale);
      const isBridge = (road.layer ?? 0) > 0;
      const isHighway = (road.lanesPerDir ?? 1) >= 2;
      const tracePath = () => {
        ctx.beginPath();
        road.points.forEach((p, i) => {
          const mx = (p.x - minX) * scaleX;
          const my = (p.y - minY) * scaleY;
          if (i === 0) ctx.moveTo(mx, my); else ctx.lineTo(mx, my);
        });
        if (road.closed) ctx.closePath();
      };
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      if (isBridge) {
        ctx.strokeStyle = '#0f172a';
        ctx.lineWidth = roadW + 2.4;
        tracePath();
        ctx.stroke();
      } else if (isHighway) {
        ctx.strokeStyle = '#0f172a';
        ctx.lineWidth = roadW + 1.8;
        tracePath();
        ctx.stroke();
      }
      ctx.strokeStyle = isBridge
        ? '#f59e0b'
        : isHighway && road.surface === 'asphalt'
          ? '#94a3b8'
          : (roadColors[road.surface] || roadColors.asphalt);
      ctx.lineWidth = roadW;
      tracePath();
      ctx.stroke();
      if (isHighway && !road.oneWay && roadW >= 3) {
        ctx.strokeStyle = '#fbbf24';
        ctx.lineWidth = 0.85;
        tracePath();
        ctx.stroke();
      }
    }

    for (const o of mainScene.world.objects.objects) {
      let color: string | null = null;
      let sz = px;
      if (o.type === 'dock' || o.type === 'exam_dock') { color = '#eab308'; sz = px + 1; }
      else if (o.type === 'parking_pad') color = '#94a3b8';
      else if (o.type === 'building' && o.variant === 'driving_school') { color = '#facc15'; sz = px + 3; }
      else if (o.type === 'building' && o.variant?.startsWith('hub_hq_')) { color = '#f8fafc'; sz = px + 3; }
      else if (o.type === 'building' && o.variant?.startsWith('dealership_')) { color = '#38bdf8'; sz = px + 4; }
      else if (o.type === 'building' || o.type === 'silo') color = '#475569';
      else if (o.type === 'gas_pump') { color = '#34d058'; sz = px + 1; }
      else if (o.type === 'wind_turbine') { color = '#e0f2fe'; sz = px + 2; }
      else if (o.type === 'hub_sign') {
        color = typeof o.params?.color === 'string' ? o.params.color : '#38bdf8';
        sz = px + 3;
      }
      if (!color) continue;
      ctx.fillStyle = color;
      ctx.fillRect((o.x - minX) * scaleX - sz / 2, (o.y - minY) * scaleY - sz / 2, sz, sz);
    }
    texture.refresh();
  }

  /** Blits the local VIEW_SPAN_WORLD × VIEW_SPAN_WORLD slice from minimap_base onto minimap_view. */
  private updateViewTexture(centerX: number, centerY: number) {
    const baseTex = this.textures.get('minimap_base') as Phaser.Textures.CanvasTexture | null;
    const viewTex = this.textures.get('minimap_view') as Phaser.Textures.CanvasTexture | null;
    if (!baseTex || !viewTex) return;

    const vSize = viewTex.width;
    const ctx = viewTex.getContext();
    ctx.fillStyle = '#091f33';
    ctx.fillRect(0, 0, vSize, vSize);

    const span = MinimapScene.VIEW_SPAN_WORLD;
    const half = span / 2;
    const viewMinX = centerX - half;
    const viewMinY = centerY - half;

    const scaleX = baseTex.width / World.WORLD_SPAN_W;
    const scaleY = baseTex.height / World.WORLD_SPAN_H;

    // Source rectangle in minimap_base pixel space (may extend past 0..baseTex.width near ocean margins)
    const rawSx = (viewMinX - World.WORLD_MIN_X) * scaleX;
    const rawSy = (viewMinY - World.WORLD_MIN_Y) * scaleY;
    const rawSw = span * scaleX;
    const rawSh = span * scaleY;

    const sx = Math.max(0, rawSx);
    const sy = Math.max(0, rawSy);
    const sx2 = Math.min(baseTex.width, rawSx + rawSw);
    const sy2 = Math.min(baseTex.height, rawSy + rawSh);
    const sw = sx2 - sx;
    const sh = sy2 - sy;

    if (sw > 0 && sh > 0) {
      const dx = ((sx - rawSx) / rawSw) * vSize;
      const dy = ((sy - rawSy) / rawSh) * vSize;
      const dw = (sw / rawSw) * vSize;
      const dh = (sh / rawSh) * vSize;
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(baseTex.getSourceImage() as HTMLCanvasElement, sx, sy, sw, sh, dx, dy, dw, dh);
    }

    viewTex.refresh();
  }

  /** Draws a crisp edge-clamped directional chevron when an important target lies outside the minimap window. */
  private drawEdgeArrow(
    g: Phaser.GameObjects.Graphics,
    imgX: number,
    imgY: number,
    size: number,
    targetMapX: number,
    targetMapY: number,
    color: number,
    alpha: number,
  ) {
    const cx = imgX + size / 2;
    const cy = imgY + size / 2;
    const dx = targetMapX - cx;
    const dy = targetMapY - cy;
    const ang = Math.atan2(dy, dx);
    const pad = 7;
    const half = size / 2 - pad;

    // Intersect ray from center with inner square boundary
    const tx = Math.abs(dx) > 1e-4 ? half / Math.abs(dx) : Infinity;
    const ty = Math.abs(dy) > 1e-4 ? half / Math.abs(dy) : Infinity;
    const t = Math.min(tx, ty);
    const ex = cx + dx * t;
    const ey = cy + dy * t;

    const tip = 5.5;
    const wing = 4.5;
    const p1x = ex + Math.cos(ang) * tip;
    const p1y = ey + Math.sin(ang) * tip;
    const p2x = ex + Math.cos(ang + 2.4) * wing;
    const p2y = ey + Math.sin(ang + 2.4) * wing;
    const p3x = ex + Math.cos(ang - 2.4) * wing;
    const p3y = ey + Math.sin(ang - 2.4) * wing;

    g.fillStyle(color, alpha);
    g.lineStyle(1, 0x020617, 0.9);
    g.fillTriangle(p1x, p1y, p2x, p2y, p3x, p3y);
    g.strokeTriangle(p1x, p1y, p2x, p2y, p3x, p3y);
  }

  /** Liang-Barsky 2D segment clipper against an axis-aligned rectangle. */
  private clipSegmentToRect(
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    minX: number,
    minY: number,
    maxX: number,
    maxY: number,
  ): { ax: number; ay: number; bx: number; by: number } | null {
    const dx = x2 - x1;
    const dy = y2 - y1;
    let t0 = 0;
    let t1 = 1;
    const p = [-dx, dx, -dy, dy];
    const q = [x1 - minX, maxX - x1, y1 - minY, maxY - y1];
    for (let i = 0; i < 4; i++) {
      if (Math.abs(p[i]) < 1e-6) {
        if (q[i] < 0) return null;
      } else {
        const t = q[i] / p[i];
        if (p[i] < 0) {
          if (t > t1) return null;
          if (t > t0) t0 = t;
        } else {
          if (t < t0) return null;
          if (t < t1) t1 = t;
        }
      }
    }
    return {
      ax: x1 + t0 * dx,
      ay: y1 + t0 * dy,
      bx: x1 + t1 * dx,
      by: y1 + t1 * dy,
    };
  }

  private drawOverlay(mainScene: MainScene, time: number, centerX: number, centerY: number) {
    const g = this.minimapOverlay;
    const img = this.minimapImage;
    if (!g || !img) return;
    g.clear();

    const span = MinimapScene.VIEW_SPAN_WORLD;
    const viewMinX = centerX - span / 2;
    const viewMinY = centerY - span / 2;
    const w = this.currentDispSize;
    const h = w;

    const toMapX = (wx: number) => img.x + ((wx - viewMinX) / span) * w;
    const toMapY = (wy: number) => img.y + ((wy - viewMinY) / span) * h;
    const isInside = (mx: number, my: number, margin: number = 2) =>
      mx >= img.x + margin && mx <= img.x + w - margin && my >= img.y + margin && my <= img.y + h - margin;

    // Cyan border glow
    g.lineStyle(2, 0x22d3ee, 0.9);
    g.strokeRect(img.x - 1, img.y - 1, w + 2, h + 2);

    // Regional storm / rain / fog radar overlay clipped cleanly inside the local 6.4 km window
    const weatherSys = WeatherSystem.getInstance();
    const forcedMod = mainScene.garageSystem.getActiveModifier();
    if (forcedMod === 'storm' || forcedMod === 'rain' || forcedMod === 'fog') {
      const washColor =
        forcedMod === 'storm' ? 0x6366f1 : forcedMod === 'rain' ? 0x38bdf8 : 0xe2e8f0;
      g.fillStyle(washColor, forcedMod === 'storm' ? 0.26 : forcedMod === 'rain' ? 0.22 : 0.18);
      g.fillRect(img.x + 1, img.y + 1, w - 2, h - 2);
      if (forcedMod === 'storm') {
        const bx = img.x + w - 11;
        const by = img.y + 11;
        g.lineStyle(1.8, 0xfacc15, 0.95);
        g.beginPath();
        g.moveTo(bx + 2, by - 5);
        g.lineTo(bx - 2, by);
        g.lineTo(bx + 1, by);
        g.lineTo(bx - 2, by + 5);
        g.strokePath();
      }
    } else if (weatherSys.isDynamicEnabled()) {
      const cells = weatherSys.getCells();
      for (const cell of cells) {
        if (cell.kind === 'clouds') continue; // keep minimap crisp; clouds are on Strategic Map
        const env = weatherSys.getCellEnvelope(cell);
        if (env <= 0.05) continue;
        const rx = (cell.radiusX / span) * w;
        const ry = (cell.radiusY / span) * h;
        const cx = toMapX(cell.x);
        const cy = toMapY(cell.y);
        const maxR = Math.max(rx, ry);
        if (cx + maxR < img.x || cx - maxR > img.x + w || cy + maxR < img.y || cy - maxR > img.y + h) {
          continue;
        }
        // Sample clipped ellipse points clamped to the minimap frame
        const isStorm = cell.kind === 'storm';
        const color = isStorm ? 0x818cf8 : cell.kind === 'rain' ? 0x38bdf8 : 0xe2e8f0;
        const fillAlpha = (isStorm ? 0.42 : cell.kind === 'rain' ? 0.36 : 0.30) * env * cell.intensity;
        const strokeAlpha = (isStorm ? 0.88 : cell.kind === 'rain' ? 0.78 : 0.66) * env * cell.intensity;
        const steps = 22;
        const cosA = Math.cos(cell.angle);
        const sinA = Math.sin(cell.angle);
        g.fillStyle(color, fillAlpha);
        g.lineStyle(isStorm ? 1.7 : 1.4, isStorm ? 0xa5b4fc : color, strokeAlpha);
        g.beginPath();
        for (let i = 0; i <= steps; i++) {
          const theta = (i / steps) * Math.PI * 2;
          const lx = Math.cos(theta) * rx;
          const ly = Math.sin(theta) * ry;
          const px = Phaser.Math.Clamp(
            cx + lx * cosA - ly * sinA,
            img.x + 1,
            img.x + w - 1,
          );
          const py = Phaser.Math.Clamp(
            cy + lx * sinA + ly * cosA,
            img.y + 1,
            img.y + h - 1,
          );
          if (i === 0) g.moveTo(px, py);
          else g.lineTo(px, py);
        }
        g.closePath();
        g.fillPath();
        g.strokePath();

        // Crisp yellow lightning bolt glyph inside storm cells on radar
        if (isStorm && isInside(cx, cy, 7)) {
          g.lineStyle(1.8, 0xfacc15, Math.min(1, env * 1.1));
          g.beginPath();
          g.moveTo(cx + 2, cy - 5);
          g.lineTo(cx - 2, cy);
          g.lineTo(cx + 1.5, cy);
          g.lineTo(cx - 2, cy + 5.5);
          g.strokePath();
        }
      }
    }

    // Camera viewport rectangle (clamped cleanly inside the minimap frame)
    const cam = mainScene.cameras.main;
    const viewW = cam.width / cam.zoom;
    const viewH = cam.height / cam.zoom;
    const camMinX = cam.scrollX + cam.width / 2 - viewW / 2;
    const camMinY = cam.scrollY + cam.height / 2 - viewH / 2;
    const rx1 = Phaser.Math.Clamp(toMapX(camMinX), img.x + 1, img.x + w - 1);
    const ry1 = Phaser.Math.Clamp(toMapY(camMinY), img.y + 1, img.y + h - 1);
    const rx2 = Phaser.Math.Clamp(toMapX(camMinX + viewW), img.x + 1, img.x + w - 1);
    const ry2 = Phaser.Math.Clamp(toMapY(camMinY + viewH), img.y + 1, img.y + h - 1);
    if (rx2 - rx1 > 2 && ry2 - ry1 > 2) {
      g.lineStyle(1.3, 0xfacc15, 0.8);
      g.strokeRect(rx1, ry1, rx2 - rx1, ry2 - ry1);
    }

    // Active GPS road-following route polyline (clipped cleanly to the local minimap bounds)
    const gpsSnap = mainScene.getGpsRouteSnapshot?.();
    if (gpsSnap?.active && gpsSnap.path.length >= 2) {
      const routeColor = gpsSnap.destination?.colorHex ?? 0x22d3ee;
      const clipMinX = img.x + 2;
      const clipMinY = img.y + 2;
      const clipMaxX = img.x + w - 2;
      const clipMaxY = img.y + h - 2;

      const clippedSegs: Array<{ ax: number; ay: number; bx: number; by: number }> = [];
      for (let i = 0; i < gpsSnap.path.length - 1; i++) {
        const a = gpsSnap.path[i];
        const b = gpsSnap.path[i + 1];
        const c = this.clipSegmentToRect(
          toMapX(a.x),
          toMapY(a.y),
          toMapX(b.x),
          toMapY(b.y),
          clipMinX,
          clipMinY,
          clipMaxX,
          clipMaxY,
        );
        if (c) clippedSegs.push(c);
      }

      if (clippedSegs.length > 0) {
        // Dark casing for crisp contrast on bright terrain & roads
        g.lineStyle(4.4, 0x020617, 0.82);
        for (const s of clippedSegs) {
          g.beginPath();
          g.moveTo(s.ax, s.ay);
          g.lineTo(s.bx, s.by);
          g.strokePath();
        }
        // Bright GPS path core
        g.lineStyle(2.4, routeColor, 0.96);
        for (const s of clippedSegs) {
          g.beginPath();
          g.moveTo(s.ax, s.ay);
          g.lineTo(s.bx, s.by);
          g.strokePath();
        }
      }
    }

    // Exam target marker (emerald/amber pulsing beacon or edge-clamped directional arrow)
    const examNav = mainScene.getActiveExamNavTarget();
    if (examNav) {
      const pulse = 0.55 + Math.sin(time * 0.006) * 0.35;
      if (examNav.phase === 'recouple') {
        // Subtle secondary emerald ring on exam dock when inside local radar
        const dx = toMapX(examNav.dockPos.x);
        const dy = toMapY(examNav.dockPos.y);
        if (isInside(dx, dy, 4)) {
          g.lineStyle(1.3, 0x10b981, 0.5);
          g.strokeCircle(dx, dy, 4.5);
        }
      }
      const ex = toMapX(examNav.x);
      const ey = toMapY(examNav.y);
      if (isInside(ex, ey, 6)) {
        g.lineStyle(2.2, examNav.colorHex, pulse);
        g.strokeCircle(ex, ey, 6.5);
        g.fillStyle(examNav.colorHex, 0.95);
        g.fillCircle(ex, ey, 3);
      } else {
        this.drawEdgeArrow(g, img.x, img.y, w, ex, ey, examNav.colorHex, Math.min(1, pulse + 0.15));
      }
    }

    // Parked / loose trailers inside local radar window
    for (const t of TrailerManager.getInstance(mainScene).loose) {
      const lx = toMapX(t.body.position.x);
      const ly = toMapY(t.body.position.y);
      if (!isInside(lx, ly, 3)) continue;
      g.fillStyle(0xe2e8f0, 0.95);
      g.fillRect(lx - 1.8, ly - 1.8, 3.6, 3.6);
    }

    // Active AI traffic vehicles inside local radar window (with flashing beacons for urgent emergency units)
    const trafficDots = mainScene.getMinimapTrafficVehicles?.() ?? [];
    const emFlash = Math.floor(time / 160) % 2 === 0;
    for (const tv of trafficDots) {
      const tx = toMapX(tv.x);
      const ty = toMapY(tv.y);
      if (!isInside(tx, ty, 3)) continue;
      if (tv.emergencyActive) {
        const emCol = emFlash ? 0x38bdf8 : 0xef4444;
        g.lineStyle(1.4, emCol, 0.9);
        g.strokeCircle(tx, ty, 4.2);
        g.fillStyle(emCol, 1);
        g.fillCircle(tx, ty, 2.3);
      } else if (tv.kind === 'police') {
        g.fillStyle(0x60a5fa, 0.9);
        g.fillCircle(tx, ty, 1.9);
      } else if (tv.kind === 'ambulance') {
        g.fillStyle(0xf87171, 0.9);
        g.fillCircle(tx, ty, 1.9);
      } else if (tv.kind === 'truck_rigid') {
        g.fillStyle(0xfde68a, 0.85);
        g.fillRect(tx - 1.6, ty - 1.6, 3.2, 3.2);
      } else {
        g.fillStyle(0xcbd5e1, 0.72);
        g.fillCircle(tx, ty, 1.5);
      }
    }

    // Unlocked parked fleet trucks inside local radar window
    const parkedFleet = mainScene.reputationSystem?.getParkedTrucks() ?? [];
    for (const ft of parkedFleet) {
      const fx = toMapX(ft.x);
      const fy = toMapY(ft.y);
      if (!isInside(fx, fy, 4)) continue;
      const hubColor = mainScene.garageSystem.getHub(ft.locationHub)?.neonColorHex ?? 0x38bdf8;
      const spec = TRUCK_CATALOG[ft.type];
      g.fillStyle(hubColor, 1);
      g.lineStyle(1, 0x0f172a, 0.95);
      if (spec.axleConfig === '4x2') {
        g.fillCircle(fx, fy, 3.4);
        g.strokeCircle(fx, fy, 3.4);
      } else if (spec.axleConfig === '6x4') {
        g.fillRect(fx - 3.4, fy - 3.4, 6.8, 6.8);
        g.strokeRect(fx - 3.4, fy - 3.4, 6.8, 6.8);
      } else {
        g.beginPath();
        g.moveTo(fx, fy - 4.4);
        g.lineTo(fx + 4.4, fy);
        g.lineTo(fx, fy + 4.4);
        g.lineTo(fx - 4.4, fy);
        g.closePath();
        g.fillPath();
        g.strokePath();
      }
    }

    // Driving School beacon inside local radar window
    for (const school of mainScene.world.drivingSchoolZones) {
      const sx = toMapX(school.x);
      const sy = toMapY(school.y);
      if (!isInside(sx, sy, 5)) continue;
      g.fillStyle(0xfacc15, 0.95);
      g.lineStyle(1.4, 0x0284c7, 1);
      g.fillCircle(sx, sy, 4.2);
      g.strokeCircle(sx, sy, 4.2);
    }

    // HUB Mission Dispatch HQ beacons inside local radar window
    for (const hq of mainScene.world.hubDispatchZones) {
      const hx = toMapX(hq.x);
      const hy = toMapY(hq.y);
      if (!isInside(hx, hy, 5)) continue;
      g.fillStyle(hq.hubColorHex, 0.95);
      g.lineStyle(1.4, 0x0f172a, 1);
      g.fillRoundedRect(hx - 4, hy - 4, 8, 8, 2);
      g.strokeRoundedRect(hx - 4, hy - 4, 8, 8, 2);
    }

    // Truck Dealership ("Stand") diamond beacons inside local radar window
    for (const stand of mainScene.world.dealershipZones) {
      const sx = toMapX(stand.x);
      const sy = toMapY(stand.y);
      if (!isInside(sx, sy, 6)) continue;
      g.fillStyle(stand.accentHex, 0.96);
      g.lineStyle(1.4, 0xf8fafc, 0.95);
      g.beginPath();
      g.moveTo(sx, sy - 5.2);
      g.lineTo(sx + 5.2, sy);
      g.lineTo(sx, sy + 5.2);
      g.lineTo(sx - 5.2, sy);
      g.closePath();
      g.fillPath();
      g.strokePath();
    }

    // Active mission objective marker (suppressed while an exam is active so only exam GPS shows)
    const nav = examNav ? null : mainScene.getActiveMissionNavTarget();
    if (nav) {
      const pulse = 0.55 + Math.sin(time * 0.006) * 0.35;
      if (nav.phase === 'pickup') {
        // Subtle secondary ring showing final delivery dock (when inside local radar)
        const dx = toMapX(nav.deliveryPos.x);
        const dy = toMapY(nav.deliveryPos.y);
        if (isInside(dx, dy, 4)) {
          g.lineStyle(1.3, 0x10b981, 0.5);
          g.strokeCircle(dx, dy, 4.5);
        }

        // Primary pulsing amber beacon or edge arrow toward pickup trailer
        const px = toMapX(nav.x);
        const py = toMapY(nav.y);
        if (isInside(px, py, 6)) {
          g.lineStyle(2.2, 0xf59e0b, pulse);
          g.strokeCircle(px, py, 6.5);
          g.fillStyle(0xf59e0b, 0.95);
          g.fillCircle(px, py, 3);
        } else {
          this.drawEdgeArrow(g, img.x, img.y, w, px, py, 0xf59e0b, Math.min(1, pulse + 0.15));
        }
      } else {
        // Primary pulsing emerald beacon or edge arrow toward delivery dock
        const mx = toMapX(nav.x);
        const my = toMapY(nav.y);
        if (isInside(mx, my, 6)) {
          g.lineStyle(2.2, 0x10b981, pulse);
          g.strokeCircle(mx, my, 6.5);
          g.fillStyle(0x10b981, 0.95);
          g.fillCircle(mx, my, 3);
        } else {
          this.drawEdgeArrow(g, img.x, img.y, w, mx, my, 0x10b981, Math.min(1, pulse + 0.15));
        }
      }
    }

    // Manual / POI GPS destination pin or edge arrow on Minimap
    if (gpsSnap?.active && gpsSnap.destination && !gpsSnap.isAutoMission) {
      const pulse = 0.6 + Math.sin(time * 0.0065) * 0.35;
      const col = gpsSnap.destination.colorHex ?? 0x22d3ee;
      const gx = toMapX(gpsSnap.destination.x);
      const gy = toMapY(gpsSnap.destination.y);
      if (isInside(gx, gy, 6)) {
        g.lineStyle(2.2, col, pulse);
        g.strokeCircle(gx, gy, 6.2);
        g.fillStyle(col, 0.96);
        g.fillCircle(gx, gy, 2.8);
      } else {
        this.drawEdgeArrow(g, img.x, img.y, w, gx, gy, col, Math.min(1, pulse + 0.15));
      }
    }

    // Truck arrow marker (centered in Drive mode, or drawn when inside frame in Editor mode)
    const tx = toMapX(mainScene.truck.body.position.x);
    const ty = toMapY(mainScene.truck.body.position.y);
    if (isInside(tx, ty, 4)) {
      // Truck angle = 0 faces North (0, -1), whereas cos/sin = 0 points East (+1, 0)
      const ang = mainScene.truck.body.angle - Math.PI / 2;
      const size = 7.5;
      const p1 = { x: tx + Math.cos(ang) * size, y: ty + Math.sin(ang) * size };
      const p2 = { x: tx + Math.cos(ang + 2.5) * size * 0.75, y: ty + Math.sin(ang + 2.5) * size * 0.75 };
      const p3 = { x: tx + Math.cos(ang - 2.5) * size * 0.75, y: ty + Math.sin(ang - 2.5) * size * 0.75 };
      g.fillStyle(0xfb923c, 1);
      g.lineStyle(1, 0x020617, 0.85);
      g.fillTriangle(p1.x, p1.y, p2.x, p2.y, p3.x, p3.y);
      g.strokeTriangle(p1.x, p1.y, p2.x, p2.y, p3.x, p3.y);
    }
  }
}
