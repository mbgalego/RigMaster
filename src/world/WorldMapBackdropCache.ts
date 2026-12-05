import { WORLD_GEOGRAPHY_CONFIG } from './WorldGeographyConfig';
import { TERRAIN_PAINT_MAP, isWaterPaintMaterial } from './WorldPaintedSurface';
import type { WorldTerrain } from './WorldTerrain';

const BOUNDS = WORLD_GEOGRAPHY_CONFIG.bounds;
const WORLD_MIN_X = BOUNDS.worldMinX;
const WORLD_MIN_Y = BOUNDS.worldMinY;
const WORLD_SPAN_W = BOUNDS.worldW - BOUNDS.worldMinX;
const WORLD_SPAN_H = BOUNDS.worldH - BOUNDS.worldMinY;

export const WORLD_MAP_BACKDROP_WIDTH = 640;

interface BackdropCacheEntry {
  cw: number;
  ch: number;
  stepX: number;
  stepY: number;
  baseCanvas: HTMLCanvasElement;
  baseCtx: CanvasRenderingContext2D;
  landMaskCanvas: HTMLCanvasElement;
  maskCtx: CanvasRenderingContext2D;
  outCanvas: HTMLCanvasElement | null;
  outCtx: CanvasRenderingContext2D | null;
  scratchCanvas: HTMLCanvasElement | null;
  scratchCtx: CanvasRenderingContext2D | null;
  dynamicMaskCanvas: HTMLCanvasElement | null;
  dynamicMaskCtx: CanvasRenderingContext2D | null;
  imgData: ImageData | null;
  maskImgData: ImageData | null;
  /** Temporary elevation buffer (`-1` means water/coastal cell < 130) used for 100 m contour bands, released once baked. */
  altGrid: Float32Array | null;
  nextRow: number;
  baseReady: boolean;
  cachedPaintSig: string | null;
  cachedDataUrl: string | null;
  idleHandle: number | null;
  idleMode: 'ric' | 'timeout' | null;
}

const backdropCache = new WeakMap<object, BackdropCacheEntry>();

function buildPaintSignature(terrain: WorldTerrain): string {
  const strokes = terrain.getPaintStrokes();
  if (strokes.length === 0) return '0';
  let sig = `${strokes.length}`;
  for (let i = 0; i < strokes.length; i++) {
    const s = strokes[i];
    const p0 = s.points[0];
    const pLast = s.points[s.points.length - 1];
    sig += `|${s.id}:${s.material}:${s.radius}:${s.clipWater ? 1 : 0}:${s.points.length}:${p0 ? p0.x : 0},${p0 ? p0.y : 0}:${pLast ? pLast.x : 0},${pLast ? pLast.y : 0}`;
  }
  return sig;
}

function encodeCanvasFast(canvas: HTMLCanvasElement): string {
  try {
    const webp = canvas.toDataURL('image/webp', 0.92);
    if (webp.startsWith('data:image/webp')) return webp;
  } catch {
    // Fall back to PNG below
  }
  return canvas.toDataURL('image/png');
}

function createEntry(terrain: WorldTerrain): BackdropCacheEntry | null {
  if (typeof document === 'undefined') return null;
  const cw = WORLD_MAP_BACKDROP_WIDTH;
  const ch = Math.round((WORLD_SPAN_H / WORLD_SPAN_W) * cw);

  const baseCanvas = document.createElement('canvas');
  baseCanvas.width = cw;
  baseCanvas.height = ch;
  const baseCtx = baseCanvas.getContext('2d');

  const landMaskCanvas = document.createElement('canvas');
  landMaskCanvas.width = cw;
  landMaskCanvas.height = ch;
  const maskCtx = landMaskCanvas.getContext('2d');

  if (!baseCtx || !maskCtx) return null;

  const imgData = baseCtx.createImageData(cw, ch);
  const maskImgData = maskCtx.createImageData(cw, ch);
  const altGrid = new Float32Array(cw * ch);
  altGrid.fill(-1);

  const entry: BackdropCacheEntry = {
    cw,
    ch,
    stepX: WORLD_SPAN_W / cw,
    stepY: WORLD_SPAN_H / ch,
    baseCanvas,
    baseCtx,
    landMaskCanvas,
    maskCtx,
    outCanvas: null,
    outCtx: null,
    scratchCanvas: null,
    scratchCtx: null,
    dynamicMaskCanvas: null,
    dynamicMaskCtx: null,
    imgData,
    maskImgData,
    altGrid,
    nextRow: 0,
    baseReady: false,
    cachedPaintSig: null,
    cachedDataUrl: null,
    idleHandle: null,
    idleMode: null,
  };
  backdropCache.set(terrain, entry);
  return entry;
}

function cancelScheduledIdle(entry: BackdropCacheEntry): void {
  if (entry.idleHandle === null) return;
  if (entry.idleMode === 'ric' && typeof window !== 'undefined' && typeof window.cancelIdleCallback === 'function') {
    window.cancelIdleCallback(entry.idleHandle);
  } else if (typeof globalThis.clearTimeout === 'function') {
    globalThis.clearTimeout(entry.idleHandle);
  }
  entry.idleHandle = null;
  entry.idleMode = null;
}

function processRowRange(terrain: WorldTerrain, entry: BackdropCacheEntry, startRow: number, endRow: number): void {
  if (!entry.imgData || !entry.maskImgData || !entry.altGrid) return;
  const { cw, stepX, stepY } = entry;
  const buf = entry.imgData.data;
  const maskBuf = entry.maskImgData.data;
  const altGrid = entry.altGrid;
  const minX = WORLD_MIN_X;
  const minY = WORLD_MIN_Y;

  for (let py = startRow; py < endRow; py++) {
    const wy = minY + (py + 0.5) * stepY;
    const rowGridIdx = py * cw;
    for (let px = 0; px < cw; px++) {
      const wx = minX + (px + 0.5) * stepX;
      const m = terrain.coastMetric(wx, wy);
      let r = 11;
      let g = 25;
      let b = 39; // deep ocean
      if (m >= -90 && m < 40) {
        r = 16;
        g = 45;
        b = 68; // shallow coastal water
      } else if (m >= 40 && m < 130) {
        const shore = terrain.shoreKindAt(wx, wy);
        if (shore === 'snow') {
          r = 152;
          g = 180;
          b = 200;
        } else if (shore === 'desert') {
          r = 186;
          g = 144;
          b = 84;
        } else if (shore === 'rock') {
          r = 74;
          g = 84;
          b = 94;
        } else {
          r = 116;
          g = 102;
          b = 74;
        }
      } else if (m >= 130) {
        const alt = terrain.elevationAt(wx, wy, m);
        const region = terrain.regionAt(wx, wy, m, alt);
        altGrid[rowGridIdx + px] = alt;
        if (region === 18) {
          r = 134;
          g = 125;
          b = 110;
        } else if (region === 17) {
          r = 46;
          g = 68;
          b = 30;
        } else if (region === 16) {
          r = 46;
          g = 112;
          b = 52;
        } else if (region === 15) {
          r = 148;
          g = 78;
          b = 52;
        } else if (region === 14) {
          r = 182;
          g = 138;
          b = 78;
        } else if (region === 13) {
          r = 120;
          g = 104;
          b = 62;
        } else if (region === 12) {
          r = 118;
          g = 192;
          b = 228;
        } else if (region === 11) {
          r = 186;
          g = 212;
          b = 230;
        } else if (region === 10) {
          r = 82;
          g = 112;
          b = 108;
        } else if (region === 3 && wy >= 9950) {
          r = 38;
          g = 49;
          b = 64;
        } else if (alt >= 500) {
          r = 84;
          g = 98;
          b = 112;
        } else if (alt >= 280) {
          r = 53;
          g = 67;
          b = 79;
        } else if (alt >= 55) {
          r = 24;
          g = 54;
          b = 42;
        } else {
          r = 20;
          g = 42;
          b = 52;
        }
      }

      const idx = (rowGridIdx + px) * 4;
      buf[idx] = r;
      buf[idx + 1] = g;
      buf[idx + 2] = b;
      buf[idx + 3] = 255;

      maskBuf[idx] = 255;
      maskBuf[idx + 1] = 255;
      maskBuf[idx + 2] = 255;
      maskBuf[idx + 3] = m >= 40 ? 255 : 0;
    }
  }
}

function finalizeBaseCanvas(terrain: WorldTerrain, entry: BackdropCacheEntry): void {
  if (entry.baseReady) return;
  if (!entry.imgData || !entry.maskImgData || !entry.altGrid) return;

  const { cw, ch, stepX, stepY } = entry;
  const buf = entry.imgData.data;
  const altGrid = entry.altGrid;
  const minX = WORLD_MIN_X;
  const minY = WORLD_MIN_Y;

  // Apply 100 m topographic contour highlights using already-computed elevation neighbors
  for (let py = 0; py < ch; py++) {
    const rowOff = py * cw;
    const wy = minY + (py + 0.5) * stepY;
    for (let px = 0; px < cw; px++) {
      const cellIdx = rowOff + px;
      const alt = altGrid[cellIdx];
      if (alt < 60) continue;

      const band = Math.floor(alt / 100);
      let altR = px + 1 < cw ? altGrid[cellIdx + 1] : -1;
      if (altR < 0) altR = terrain.elevationAt(minX + (px + 1.5) * stepX, wy);

      let altD = py + 1 < ch ? altGrid[cellIdx + cw] : -1;
      if (altD < 0) altD = terrain.elevationAt(minX + (px + 0.5) * stepX, wy + stepY);

      if (Math.floor(altR / 100) !== band || Math.floor(altD / 100) !== band) {
        const idx = cellIdx * 4;
        buf[idx] = Math.min(255, buf[idx] + 24);
        buf[idx + 1] = Math.min(255, buf[idx + 1] + 28);
        buf[idx + 2] = Math.min(255, buf[idx + 2] + 32);
      }
    }
  }

  entry.baseCtx.putImageData(entry.imgData, 0, 0);
  entry.maskCtx.putImageData(entry.maskImgData, 0, 0);
  entry.imgData = null;
  entry.maskImgData = null;
  entry.altGrid = null;
  entry.baseReady = true;
}

function compositeAndEncodeUrl(terrain: WorldTerrain, entry: BackdropCacheEntry): string {
  const sig = buildPaintSignature(terrain);
  if (entry.cachedDataUrl && entry.cachedPaintSig === sig) {
    return entry.cachedDataUrl;
  }

  const paintStrokes = terrain.getPaintStrokes();
  if (paintStrokes.length === 0) {
    const url = encodeCanvasFast(entry.baseCanvas);
    entry.cachedPaintSig = sig;
    entry.cachedDataUrl = url;
    return url;
  }

  const { cw, ch } = entry;
  if (!entry.outCanvas || !entry.outCtx) {
    entry.outCanvas = document.createElement('canvas');
    entry.outCanvas.width = cw;
    entry.outCanvas.height = ch;
    entry.outCtx = entry.outCanvas.getContext('2d');
  }
  const ctx = entry.outCtx;
  const outCanvas = entry.outCanvas;
  if (!ctx || !outCanvas) {
    const url = encodeCanvasFast(entry.baseCanvas);
    entry.cachedPaintSig = sig;
    entry.cachedDataUrl = url;
    return url;
  }

  if (!entry.scratchCanvas || !entry.scratchCtx) {
    entry.scratchCanvas = document.createElement('canvas');
    entry.scratchCanvas.width = cw;
    entry.scratchCanvas.height = ch;
    entry.scratchCtx = entry.scratchCanvas.getContext('2d');
  }
  const sctx = entry.scratchCtx;
  const scratchCanvas = entry.scratchCanvas;

  if (!entry.dynamicMaskCanvas || !entry.dynamicMaskCtx) {
    entry.dynamicMaskCanvas = document.createElement('canvas');
    entry.dynamicMaskCanvas.width = cw;
    entry.dynamicMaskCanvas.height = ch;
    entry.dynamicMaskCtx = entry.dynamicMaskCanvas.getContext('2d');
  }
  const dmCanvas = entry.dynamicMaskCanvas;
  const dmCtx = entry.dynamicMaskCtx;
  if (dmCtx) {
    dmCtx.globalCompositeOperation = 'source-over';
    dmCtx.clearRect(0, 0, cw, ch);
    dmCtx.drawImage(entry.landMaskCanvas, 0, 0);
  }

  ctx.clearRect(0, 0, cw, ch);
  ctx.drawImage(entry.baseCanvas, 0, 0);

  const scaleX = cw / WORLD_SPAN_W;
  const scaleY = ch / WORLD_SPAN_H;
  const scale = Math.min(scaleX, scaleY);
  const minX = WORLD_MIN_X;
  const minY = WORLD_MIN_Y;

  const drawStroke = (
    target: CanvasRenderingContext2D,
    s: (typeof paintStrokes)[number],
    overrideColor?: string,
  ) => {
    if (s.points.length === 0) return;
    const color = overrideColor ?? (TERRAIN_PAINT_MAP[s.material]?.minimapColor ?? '#64748b');
    const r = Math.max(0.8, s.radius * scale);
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
      for (let i = 0; i < s.points.length; i++) {
        const mx = (s.points[i].x - minX) * scaleX;
        const my = (s.points[i].y - minY) * scaleY;
        if (i === 0) target.moveTo(mx, my);
        else target.lineTo(mx, my);
      }
      target.stroke();
    }
    target.restore();
  };

  for (const s of paintStrokes) {
    const isWaterBrush = isWaterPaintMaterial(s.material);
    const clipShore = s.clipWater && !isWaterBrush;
    if (clipShore && sctx && scratchCanvas) {
      sctx.clearRect(0, 0, cw, ch);
      sctx.globalCompositeOperation = 'source-over';
      drawStroke(sctx, s);
      sctx.globalCompositeOperation = 'destination-in';
      sctx.drawImage(dmCtx ? dmCanvas : entry.landMaskCanvas, 0, 0);
      sctx.globalCompositeOperation = 'source-over';
      ctx.drawImage(scratchCanvas, 0, 0);
    } else {
      drawStroke(ctx, s);
      if (dmCtx) {
        dmCtx.globalCompositeOperation = isWaterBrush ? 'destination-out' : 'source-over';
        drawStroke(dmCtx, s, '#ffffff');
      }
    }
  }

  const url = encodeCanvasFast(outCanvas);
  entry.cachedPaintSig = sig;
  entry.cachedDataUrl = url;
  return url;
}

/**
 * Progressively pre-bakes the Strategic World Map terrain backdrop across idle slices
 * right after boot so opening the Strategic Map is instantaneous without stuttering gameplay.
 */
export function prewarmWorldMapBackdrop(terrain: WorldTerrain | null | undefined): void {
  if (!terrain || typeof document === 'undefined') return;
  let entry = backdropCache.get(terrain);
  if (!entry) {
    const created = createEntry(terrain);
    if (!created) return;
    entry = created;
  }
  if (entry.baseReady && entry.cachedDataUrl) return;
  if (entry.idleHandle !== null) return;

  const scheduleNext = () => {
    if (!entry) return;
    const runSlice = (deadline?: { timeRemaining: () => number }) => {
      if (!entry) return;
      entry.idleHandle = null;
      entry.idleMode = null;

      if (!entry.baseReady) {
        const budgetMs = deadline ? Math.min(8, Math.max(3, deadline.timeRemaining() - 1)) : 5;
        const startTime = typeof performance !== 'undefined' ? performance.now() : Date.now();
        while (entry.nextRow < entry.ch) {
          const endRow = Math.min(entry.ch, entry.nextRow + 4);
          processRowRange(terrain, entry, entry.nextRow, endRow);
          entry.nextRow = endRow;
          const elapsed = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - startTime;
          if (elapsed >= budgetMs) break;
        }
        if (entry.nextRow >= entry.ch) {
          finalizeBaseCanvas(terrain, entry);
          // Yield once before compositing/encoding so idle time stays non-blocking
          scheduleNext();
          return;
        }
        scheduleNext();
        return;
      }

      if (!entry.cachedDataUrl) {
        compositeAndEncodeUrl(terrain, entry);
      }
    };

    if (typeof window !== 'undefined' && typeof window.requestIdleCallback === 'function') {
      entry.idleMode = 'ric';
      entry.idleHandle = window.requestIdleCallback((deadline) => runSlice(deadline), { timeout: 120 });
    } else {
      entry.idleMode = 'timeout';
      entry.idleHandle = globalThis.setTimeout(() => runSlice(), 16) as unknown as number;
    }
  };

  scheduleNext();
}

/** Cancels any pending background pre-warm for `terrain`. */
export function cancelWorldMapBackdropPrewarm(terrain: WorldTerrain | null | undefined): void {
  if (!terrain) return;
  const entry = backdropCache.get(terrain);
  if (entry) cancelScheduledIdle(entry);
}

/** Returns true when the cached backdrop URL for `terrain` is already ready for instant display. */
export function isWorldMapBackdropReady(terrain: WorldTerrain | null | undefined): boolean {
  if (!terrain) return false;
  const entry = backdropCache.get(terrain);
  return Boolean(entry?.baseReady && entry?.cachedDataUrl && entry.cachedPaintSig === buildPaintSignature(terrain));
}

/**
 * Returns the terrain backdrop URL immediately if the static base canvas is already baked
 * (compositing only painted strokes if needed, ~5 ms), or `null` if still pre-warming.
 */
export function getWorldMapBackdropIfReady(terrain: WorldTerrain | null | undefined): string | null {
  if (!terrain || typeof document === 'undefined') return null;
  const entry = backdropCache.get(terrain);
  if (!entry || !entry.baseReady) return null;
  return compositeAndEncodeUrl(terrain, entry);
}

/**
 * Completes any remaining backdrop rows asynchronously in ~18 ms animation-frame slices
 * while the modal is open, keeping the UI 100% responsive even if opened immediately after boot.
 */
export function ensureWorldMapBackdropAsync(
  terrain: WorldTerrain | null | undefined,
  onReady: (url: string) => void,
): () => void {
  if (!terrain || typeof document === 'undefined') return () => {};
  let entry = backdropCache.get(terrain);
  if (!entry) {
    const created = createEntry(terrain);
    if (!created) return () => {};
    entry = created;
  }

  if (entry.baseReady) {
    onReady(compositeAndEncodeUrl(terrain, entry));
    return () => {};
  }

  // Pause low-priority idle loop and finish faster via rAF slices while user is actively viewing the map
  cancelScheduledIdle(entry);

  let cancelled = false;
  let rafId: number | null = null;
  let timerId: number | null = null;

  const step = () => {
    rafId = null;
    timerId = null;
    if (cancelled || !entry) return;

    if (!entry.baseReady) {
      const startTime = typeof performance !== 'undefined' ? performance.now() : Date.now();
      while (entry.nextRow < entry.ch) {
        const endRow = Math.min(entry.ch, entry.nextRow + 8);
        processRowRange(terrain, entry, entry.nextRow, endRow);
        entry.nextRow = endRow;
        const elapsed = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - startTime;
        if (elapsed >= 18) break;
      }
      if (entry.nextRow >= entry.ch) {
        finalizeBaseCanvas(terrain, entry);
      }
    }

    if (entry.baseReady) {
      const url = compositeAndEncodeUrl(terrain, entry);
      if (!cancelled) onReady(url);
      return;
    }

    if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
      rafId = window.requestAnimationFrame(step);
    } else {
      timerId = globalThis.setTimeout(step, 0) as unknown as number;
    }
  };

  if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
    rafId = window.requestAnimationFrame(step);
  } else {
    timerId = globalThis.setTimeout(step, 0) as unknown as number;
  }

  return () => {
    cancelled = true;
    if (rafId !== null && typeof window !== 'undefined' && typeof window.cancelAnimationFrame === 'function') {
      window.cancelAnimationFrame(rafId);
    }
    if (timerId !== null && typeof globalThis.clearTimeout === 'function') {
      globalThis.clearTimeout(timerId);
    }
    // Resume idle pre-warming if modal was closed before completion
    if (entry && !entry.baseReady) {
      prewarmWorldMapBackdrop(terrain);
    }
  };
}

/**
 * Returns the cached terrain backdrop URL for the Strategic Map, synchronously completing any
 * remaining rows only if background pre-warming has not finished yet.
 */
export function getWorldMapBackdropUrl(terrain: WorldTerrain | null | undefined): string | null {
  if (!terrain || typeof document === 'undefined') return null;
  let entry = backdropCache.get(terrain);
  if (!entry) {
    const created = createEntry(terrain);
    if (!created) return null;
    entry = created;
  }
  cancelScheduledIdle(entry);

  if (!entry.baseReady) {
    if (entry.nextRow < entry.ch) {
      processRowRange(terrain, entry, entry.nextRow, entry.ch);
      entry.nextRow = entry.ch;
    }
    finalizeBaseCanvas(terrain, entry);
  }

  return compositeAndEncodeUrl(terrain, entry);
}
