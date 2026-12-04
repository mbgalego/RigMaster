/**
 * Pure 2D grid & coastline-dither math for 16 px pixelated terrain painting.
 * Zero Phaser / DOM dependencies — shared 1:1 between chunk baking (`WorldTerrain`),
 * live editor brush previews (`EditorScene`), and Node unit tests.
 */

export const TERRAIN_PAINT_CELL_WORLD_PX = 16;

export interface PaintPoint2D {
  x: number;
  y: number;
}

export interface SnappedPaintCell {
  cellX: number;
  cellY: number;
  originX: number;
  originY: number;
  centerX: number;
  centerY: number;
}

export interface PaintStrokeBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export interface PixelatedBrushPreview {
  cells: Array<{ x: number; y: number }>;
  perimeter: Array<{ x1: number; y1: number; x2: number; y2: number }>;
}

export function snapWorldToPaintCell(wx: number, wy: number): SnappedPaintCell {
  const cellX = Math.floor(wx / TERRAIN_PAINT_CELL_WORLD_PX);
  const cellY = Math.floor(wy / TERRAIN_PAINT_CELL_WORLD_PX);
  const originX = cellX * TERRAIN_PAINT_CELL_WORLD_PX;
  const originY = cellY * TERRAIN_PAINT_CELL_WORLD_PX;
  return {
    cellX,
    cellY,
    originX,
    originY,
    centerX: originX + TERRAIN_PAINT_CELL_WORLD_PX * 0.5,
    centerY: originY + TERRAIN_PAINT_CELL_WORLD_PX * 0.5,
  };
}

export function pointToSegmentDistSq2D(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): number {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq <= 0) {
    const ex = px - ax;
    const ey = py - ay;
    return ex * ex + ey * ey;
  }
  let t = ((px - ax) * dx + (py - ay) * dy) / lenSq;
  if (t < 0) t = 0;
  else if (t > 1) t = 1;
  const cx = ax + t * dx;
  const cy = ay + t * dy;
  const ex = px - cx;
  const ey = py - cy;
  return ex * ex + ey * ey;
}

export function pointToPolylineDistSq2D(
  px: number,
  py: number,
  points: ReadonlyArray<PaintPoint2D>,
): number {
  const n = points.length;
  if (n === 0) return Infinity;
  if (n === 1) {
    const dx = px - points[0].x;
    const dy = py - points[0].y;
    return dx * dx + dy * dy;
  }
  let best = Infinity;
  for (let i = 0; i < n - 1; i++) {
    const d2 = pointToSegmentDistSq2D(
      px,
      py,
      points[i].x,
      points[i].y,
      points[i + 1].x,
      points[i + 1].y,
    );
    if (d2 < best) best = d2;
  }
  return best;
}

/** Deterministic [0..1] integer cell hash — identical across chunk boundaries. */
function hashPaintCell(ix: number, iy: number): number {
  let h = (Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + 1442695041) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

/** Smooth 2D value noise over cell coordinates for organic coastline bays/headlands. */
function smoothCellNoise(x: number, y: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const a = hashPaintCell(ix, iy);
  const b = hashPaintCell(ix + 1, iy);
  const c = hashPaintCell(ix, iy + 1);
  const d = hashPaintCell(ix + 1, iy + 1);
  const ab = a + (b - a) * sx;
  const cd = c + (d - c) * sx;
  return ab + (cd - ab) * sy;
}

function getRimBandMargins(radius: number): { innerRadius: number; outerRadius: number } {
  const rimPad = Math.min(26, Math.max(8, radius * 0.25));
  const innerRadius = Math.max(TERRAIN_PAINT_CELL_WORLD_PX * 0.5, radius - rimPad * 0.4);
  const outerRadius = radius + rimPad;
  return { innerRadius, outerRadius };
}

export function computePaintStrokeBounds(
  points: ReadonlyArray<PaintPoint2D>,
  radius: number,
): PaintStrokeBounds {
  if (points.length === 0) {
    return { minX: 0, minY: 0, maxX: 0, maxY: 0 };
  }
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  const { outerRadius } = getRimBandMargins(radius);
  const pad = outerRadius + TERRAIN_PAINT_CELL_WORLD_PX;
  return {
    minX: minX - pad,
    minY: minY - pad,
    maxX: maxX + pad,
    maxY: maxY + pad,
  };
}

export function isPixelatedPaintCellFilled(
  cellX: number,
  cellY: number,
  points: ReadonlyArray<PaintPoint2D>,
  radius: number,
): boolean {
  if (points.length === 0) return false;
  const centerX = (cellX + 0.5) * TERRAIN_PAINT_CELL_WORLD_PX;
  const centerY = (cellY + 0.5) * TERRAIN_PAINT_CELL_WORLD_PX;
  const distSq = pointToPolylineDistSq2D(centerX, centerY, points);

  const { innerRadius, outerRadius } = getRimBandMargins(radius);
  if (distSq <= innerRadius * innerRadius) return true;
  if (distSq > outerRadius * outerRadius) return false;

  const dist = Math.sqrt(distSq);
  const span = Math.max(1, outerRadius - innerRadius);
  const t = (dist - innerRadius) / span; // 0 at inner rim, 1 at outer rim

  // Blend low-frequency coastal wiggle + per-cell dither for organic 16 px coastlines
  const macro = smoothCellNoise(cellX * 0.24, cellY * 0.24);
  const dither = hashPaintCell(cellX, cellY);
  const threshold = macro * 0.65 + dither * 0.35;
  return threshold > t;
}

export function buildPixelatedBrushPreview(
  wx: number,
  wy: number,
  radius: number,
): PixelatedBrushPreview {
  const pts: PaintPoint2D[] = [{ x: wx, y: wy }];
  const bounds = computePaintStrokeBounds(pts, radius);
  const c0x = Math.floor(bounds.minX / TERRAIN_PAINT_CELL_WORLD_PX);
  const c1x = Math.floor(bounds.maxX / TERRAIN_PAINT_CELL_WORLD_PX);
  const c0y = Math.floor(bounds.minY / TERRAIN_PAINT_CELL_WORLD_PX);
  const c1y = Math.floor(bounds.maxY / TERRAIN_PAINT_CELL_WORLD_PX);

  const w = Math.max(0, c1x - c0x + 1);
  const h = Math.max(0, c1y - c0y + 1);
  const grid = new Uint8Array(w * h);
  const cells: Array<{ x: number; y: number }> = [];

  for (let gy = 0; gy < h; gy++) {
    const cy = c0y + gy;
    const row = gy * w;
    for (let gx = 0; gx < w; gx++) {
      const cx = c0x + gx;
      if (isPixelatedPaintCellFilled(cx, cy, pts, radius)) {
        grid[row + gx] = 1;
        cells.push({
          x: cx * TERRAIN_PAINT_CELL_WORLD_PX,
          y: cy * TERRAIN_PAINT_CELL_WORLD_PX,
        });
      }
    }
  }

  const perimeter: Array<{ x1: number; y1: number; x2: number; y2: number }> = [];
  const step = TERRAIN_PAINT_CELL_WORLD_PX;

  // Horizontal edges (top & bottom of filled cells), merged per row
  for (let gy = 0; gy < h; gy++) {
    const yTop = (c0y + gy) * step;
    const yBot = yTop + step;
    const row = gy * w;

    let topStart = -1;
    let botStart = -1;
    for (let gx = 0; gx <= w; gx++) {
      const filled = gx < w && grid[row + gx] === 1;
      const topExposed = filled && (gy === 0 || grid[(gy - 1) * w + gx] === 0);
      const botExposed = filled && (gy === h - 1 || grid[(gy + 1) * w + gx] === 0);

      if (topExposed && topStart < 0) topStart = gx;
      else if (!topExposed && topStart >= 0) {
        perimeter.push({
          x1: (c0x + topStart) * step,
          y1: yTop,
          x2: (c0x + gx) * step,
          y2: yTop,
        });
        topStart = -1;
      }

      if (botExposed && botStart < 0) botStart = gx;
      else if (!botExposed && botStart >= 0) {
        perimeter.push({
          x1: (c0x + botStart) * step,
          y1: yBot,
          x2: (c0x + gx) * step,
          y2: yBot,
        });
        botStart = -1;
      }
    }
  }

  // Vertical edges (left & right of filled cells), merged per column
  for (let gx = 0; gx < w; gx++) {
    const xLeft = (c0x + gx) * step;
    const xRight = xLeft + step;

    let leftStart = -1;
    let rightStart = -1;
    for (let gy = 0; gy <= h; gy++) {
      const filled = gy < h && grid[gy * w + gx] === 1;
      const leftExposed = filled && (gx === 0 || grid[gy * w + (gx - 1)] === 0);
      const rightExposed = filled && (gx === w - 1 || grid[gy * w + (gx + 1)] === 0);

      if (leftExposed && leftStart < 0) leftStart = gy;
      else if (!leftExposed && leftStart >= 0) {
        perimeter.push({
          x1: xLeft,
          y1: (c0y + leftStart) * step,
          x2: xLeft,
          y2: (c0y + gy) * step,
        });
        leftStart = -1;
      }

      if (rightExposed && rightStart < 0) rightStart = gy;
      else if (!rightExposed && rightStart >= 0) {
        perimeter.push({
          x1: xRight,
          y1: (c0y + rightStart) * step,
          x2: xRight,
          y2: (c0y + gy) * step,
        });
        rightStart = -1;
      }
    }
  }

  return { cells, perimeter };
}

/**
 * Caches the latest 16 px pixelated brush footprint by snapped `(cellX, cellY, radius)`.
 * Stationary cursors reuse the cached cells/perimeter with zero recomputation.
 */
export class PixelatedBrushPreviewCache {
  private lastCellX = NaN;
  private lastCellY = NaN;
  private lastRadius = NaN;
  private cached: PixelatedBrushPreview | null = null;

  public get(
    wx: number,
    wy: number,
    radius: number,
    builder: (x: number, y: number, r: number) => PixelatedBrushPreview = buildPixelatedBrushPreview,
  ): PixelatedBrushPreview {
    const snapped = snapWorldToPaintCell(wx, wy);
    const roundedRadius = Math.round(radius);
    if (
      this.cached &&
      this.lastCellX === snapped.cellX &&
      this.lastCellY === snapped.cellY &&
      this.lastRadius === roundedRadius
    ) {
      return this.cached;
    }
    this.lastCellX = snapped.cellX;
    this.lastCellY = snapped.cellY;
    this.lastRadius = roundedRadius;
    this.cached = builder(snapped.centerX, snapped.centerY, roundedRadius);
    return this.cached;
  }

  public invalidate(): void {
    this.cached = null;
    this.lastCellX = NaN;
    this.lastCellY = NaN;
    this.lastRadius = NaN;
  }
}

